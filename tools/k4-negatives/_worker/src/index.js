// K4 Negatives API: Cloudflare Worker + D1.
//
// A crowdsourced list of Kryptos K4 plaintexts that Paradigm's K4 checker
// has rejected. Every entry is backed by at least one confirmation: a public
// screenshot, or a rejection email the site owner received and added by hand.
//
// POST /submit           multipart: plaintext, method?, attempt_date?, handle?, ocr_match?, shot (image)
// GET  /list             ?q=&sort=recent|tries&limit=&offset=   -> unique negatives with their screenshots
// GET  /negatives.txt    every confirmed negative, one per line (for search code)
// GET  /negatives.csv    plaintext,length,first_seen,confirmations
// GET  /negatives.json   [{plaintext, length, first_seen, confirmations}]
// GET  /check            ?text=   -> {ruled_out, nearest:[{plaintext, distance}]}
// GET  /shot/<id>        the screenshot image
// POST /flag             {id}    -> one flag per IP; 3 flags hides a submission
// POST /admin/hide       {id, hidden}  with header x-admin-token
// POST /admin/add        {entries:[{plaintext, method?, attempt_date?}]}  with header x-admin-token
//                        Adds the owner's own rejections from the checker's emails (no screenshot).
// GET  /stats

import { clueCheck, hamming, normalizePlaintext } from "./k4.js";

const MAX_SHOT_BYTES = 700 * 1024;
const MAX_LETTERS = 200;
const FLAGS_TO_HIDE = 3;
const SUB_ID = /^s_[a-z0-9]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const LIMITS = { submit: [20, 3600], flag: [30, 3600], check: [240, 3600] };

const now = () => Math.floor(Date.now() / 1000);

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, x-admin-token",
};

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS, "cache-control": "no-store", ...extra },
  });
}
const text = (body, type, extra = {}) =>
  new Response(body, { headers: { "content-type": `${type}; charset=utf-8`, ...CORS, "cache-control": "public, max-age=60", ...extra } });
const preflight = () => new Response(null, { status: 204, headers: { ...CORS, "access-control-max-age": "86400" } });

class HttpError extends Error {
  constructor(status, code, detail) {
    super(code);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

async function sha256Hex(data) {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const buf = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomId() {
  const a = "abcdefghijklmnopqrstuvwxyz0123456789";
  return "s_" + [...crypto.getRandomValues(new Uint8Array(12))].map((b) => a[b % a.length]).join("");
}


const cleanShort = (raw, max) =>
  String(raw ?? "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max) || null;



function sniffImage(bytes) {
  const b = new Uint8Array(bytes.slice(0, 12));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

async function clientKey(request, env) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  return sha256Hex(`${env.IP_SALT || "k4-dev-salt"}:${ip}`);
}

async function rateLimit(env, kind, ipHash) {
  const [max, windowSec] = LIMITS[kind];
  const t = now();
  const windowStart = t - (t % windowSec);
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (bucket, count, expires_at) VALUES (?1, 1, ?2)
     ON CONFLICT(bucket) DO UPDATE SET count = count + 1 RETURNING count`
  ).bind(`${kind}:${ipHash}:${windowStart}`, windowStart + windowSec).first();
  if (Math.random() < 0.02) await env.DB.prepare(`DELETE FROM rate_limits WHERE expires_at < ?1`).bind(t).run();
  if (row && row.count > max) throw new HttpError(429, "rate_limited", `Try again in ${windowStart + windowSec - t}s.`);
}

async function readJson(request, maxBytes = 4096) {
  const t = await request.text();
  if (t.length > maxBytes) throw new HttpError(413, "body_too_large");
  try {
    const body = JSON.parse(t || "{}");
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new HttpError(400, "invalid_json");
  }
}

// Keep a candidate's screenshot count in step with its visible submissions.
async function recount(env, plaintext) {
  await env.DB.prepare(
    `UPDATE candidates SET submissions = (SELECT COUNT(*) FROM submissions WHERE plaintext = ?1 AND hidden = 0) WHERE plaintext = ?1`
  ).bind(plaintext).run();
}

// ---------------------------------------------------------------- handlers

async function submit(request, env) {
  const len = Number(request.headers.get("content-length") || 0);
  if (len > MAX_SHOT_BYTES + 16384) throw new HttpError(413, "body_too_large");
  let form;
  try {
    form = await request.formData();
  } catch {
    throw new HttpError(400, "expected_multipart");
  }

  const plaintext = normalizePlaintext(form.get("plaintext"));
  if (plaintext.length < 10) throw new HttpError(400, "plaintext_too_short", "Enter the full submission (A to Z only).");
  if (plaintext.length > MAX_LETTERS) throw new HttpError(400, "plaintext_too_long");

  const shot = form.get("shot");
  if (!shot || typeof shot === "string") throw new HttpError(400, "screenshot_required");
  const bytes = await shot.arrayBuffer();
  if (bytes.byteLength > MAX_SHOT_BYTES) throw new HttpError(413, "screenshot_too_large");
  const type = sniffImage(bytes);
  if (!type) throw new HttpError(400, "screenshot_not_image");

  let attempt = cleanShort(form.get("attempt_date"), 10);
  if (attempt && !DATE.test(attempt)) attempt = null;
  const method = cleanShort(form.get("method"), 80);
  const handle = cleanShort(form.get("handle"), 24);
  const ocr = form.get("ocr_match") === "1" ? 1 : 0;

  const ipHash = await clientKey(request, env);
  await rateLimit(env, "submit", ipHash);

  const shotHash = await sha256Hex(bytes);
  const dupe = await env.DB.prepare(`SELECT id, plaintext FROM submissions WHERE shot_hash = ?1`).bind(shotHash).first();
  if (dupe) throw new HttpError(409, "duplicate_screenshot", "This exact screenshot is already on the list.");

  const existing = await env.DB.prepare(`SELECT submissions FROM candidates WHERE plaintext = ?1`).bind(plaintext).first();
  const id = randomId();
  const t = now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO candidates (plaintext, length, first_seen, last_seen, submissions) VALUES (?1, ?2, ?3, ?3, 0)
       ON CONFLICT(plaintext) DO UPDATE SET last_seen = ?3`
    ).bind(plaintext, plaintext.length, t),
    env.DB.prepare(
      `INSERT INTO submissions (id, plaintext, method, attempt_date, handle, ocr_match, shot_hash, shot_type, shot, created_at, ip_hash)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`
    ).bind(id, plaintext, method, attempt, handle, ocr, shotHash, type, bytes, t, ipHash),
  ]);
  await recount(env, plaintext);

  return json({
    ok: true,
    id,
    plaintext,
    already_listed: !!existing,
    clues: clueCheck(plaintext),
  });
}

async function list(url, env) {
  const q = normalizePlaintext(url.searchParams.get("q"));
  const sort = url.searchParams.get("sort") === "tries" ? "c.submissions DESC, c.first_seen DESC" : "c.last_seen DESC";
  const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") || "50", 10) || 50, 1), 200);
  const offset = Math.max(parseInt(url.searchParams.get("offset") || "0", 10) || 0, 0);
  const where = q ? `c.submissions > 0 AND instr(c.plaintext, ?1) > 0` : `c.submissions > 0 AND ?1 = ''`;

  const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM candidates c WHERE ${where}`).bind(q).first();
  const { results: rows } = await env.DB.prepare(
    `SELECT c.plaintext, c.length, c.first_seen, c.last_seen, c.submissions FROM candidates c
     WHERE ${where} ORDER BY ${sort} LIMIT ?2 OFFSET ?3`
  ).bind(q, limit, offset).all();

  let shots = [];
  if (rows.length) {
    const marks = rows.map((_, i) => `?${i + 1}`).join(",");
    ({ results: shots } = await env.DB.prepare(
      `SELECT id, plaintext, method, attempt_date, handle, ocr_match, source, shot IS NOT NULL AS has_shot, flags, created_at FROM submissions
       WHERE hidden = 0 AND plaintext IN (${marks}) ORDER BY created_at, rowid`
    ).bind(...rows.map((r) => r.plaintext)).all());
  }
  const byPlain = {};
  for (const s of shots) (byPlain[s.plaintext] ||= []).push({ ...s, plaintext: undefined, ocr_match: !!s.ocr_match, has_shot: !!s.has_shot });

  return json({
    total: total?.n ?? 0,
    offset,
    limit,
    items: rows.map((r) => ({ ...r, clues: clueCheck(r.plaintext), screenshots: byPlain[r.plaintext] || [] })),
  });
}

async function allNegatives(env) {
  const { results } = await env.DB.prepare(
    `SELECT plaintext, length, first_seen, submissions FROM candidates WHERE submissions > 0 ORDER BY first_seen, plaintext`
  ).all();
  return results;
}

async function exportList(env, format) {
  const rows = await allNegatives(env);
  const iso = (t) => new Date(t * 1000).toISOString();
  if (format === "txt") return text(rows.map((r) => r.plaintext).join("\n") + (rows.length ? "\n" : ""), "text/plain");
  if (format === "csv") {
    const body = ["plaintext,length,first_seen,confirmations", ...rows.map((r) => `${r.plaintext},${r.length},${iso(r.first_seen)},${r.submissions}`)].join("\n") + "\n";
    return text(body, "text/csv", { "content-disposition": 'inline; filename="k4-negatives.csv"' });
  }
  return text(
    JSON.stringify({
      about: "Kryptos K4 plaintexts that Paradigm's K4 checker rejected, crowdsourced at https://lorenzen.ai/tools/k4-negatives/. Each is backed by a public screenshot or by a rejection email the site owner received. Unofficial.",
      count: rows.length,
      negatives: rows.map((r) => ({ plaintext: r.plaintext, length: r.length, first_seen: iso(r.first_seen), confirmations: r.submissions })),
    }),
    "application/json"
  );
}

async function check(request, url, env) {
  const plain = normalizePlaintext(url.searchParams.get("text"));
  if (!plain) throw new HttpError(400, "text_required");
  await rateLimit(env, "check", await clientKey(request, env));
  const rows = await allNegatives(env);
  const ruledOut = rows.some((r) => r.plaintext === plain);
  const nearest = rows
    .map((r) => ({ plaintext: r.plaintext, distance: hamming(plain, r.plaintext) }))
    .filter((r) => r.distance !== null && r.distance > 0)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 5);
  return json({ plaintext: plain, ruled_out: ruledOut, clues: clueCheck(plain), nearest });
}

async function shot(id, env) {
  if (!SUB_ID.test(id)) throw new HttpError(404, "not_found");
  const row = await env.DB.prepare(`SELECT shot, shot_type FROM submissions WHERE id = ?1 AND hidden = 0 AND shot IS NOT NULL`).bind(id).first();
  if (!row) throw new HttpError(404, "not_found");
  const body = row.shot instanceof ArrayBuffer ? row.shot : new Uint8Array(row.shot);
  return new Response(body, { headers: { "content-type": row.shot_type, ...CORS, "cache-control": "public, max-age=3600" } });
}

async function flag(request, env) {
  const { id } = await readJson(request);
  if (!SUB_ID.test(String(id))) throw new HttpError(400, "bad_id");
  const ipHash = await clientKey(request, env);
  await rateLimit(env, "flag", ipHash);
  const sub = await env.DB.prepare(`SELECT plaintext FROM submissions WHERE id = ?1 AND hidden = 0`).bind(id).first();
  if (!sub) throw new HttpError(404, "not_found");
  const r = await env.DB.prepare(`INSERT OR IGNORE INTO flags (submission_id, ip_hash, created_at) VALUES (?1, ?2, ?3)`).bind(id, ipHash, now()).run();
  if (r.meta.changes) {
    await env.DB.prepare(`UPDATE submissions SET flags = flags + 1, hidden = CASE WHEN flags + 1 >= ?2 THEN 1 ELSE hidden END WHERE id = ?1`)
      .bind(id, FLAGS_TO_HIDE).run();
    await recount(env, sub.plaintext);
  }
  return json({ ok: true });
}

function requireAdmin(request, env) {
  const token = request.headers.get("x-admin-token") || "";
  if (!env.ADMIN_TOKEN || token !== env.ADMIN_TOKEN) throw new HttpError(403, "forbidden");
}

async function adminHide(request, env) {
  requireAdmin(request, env);
  const { id, hidden } = await readJson(request);
  const sub = await env.DB.prepare(`SELECT plaintext FROM submissions WHERE id = ?1`).bind(String(id)).first();
  if (!sub) throw new HttpError(404, "not_found");
  await env.DB.prepare(`UPDATE submissions SET hidden = ?2 WHERE id = ?1`).bind(String(id), hidden === false ? 0 : 1).run();
  await recount(env, sub.plaintext);
  return json({ ok: true });
}

// The owner's own rejections, copied from the checker's emails. Skips any
// answer that already has an owner_email confirmation, so re-running is safe.
async function adminAdd(request, env) {
  requireAdmin(request, env);
  const { entries } = await readJson(request, 65536);
  if (!Array.isArray(entries) || !entries.length || entries.length > 200) throw new HttpError(400, "entries_required");
  const added = [], skipped = [];
  for (const e of entries) {
    const plaintext = normalizePlaintext(e?.plaintext);
    if (plaintext.length < 10 || plaintext.length > MAX_LETTERS) { skipped.push({ plaintext, reason: "bad_length" }); continue; }
    const have = await env.DB.prepare(`SELECT 1 FROM submissions WHERE plaintext = ?1 AND source = 'owner_email'`).bind(plaintext).first();
    if (have) { skipped.push({ plaintext, reason: "already_added" }); continue; }
    let attempt = cleanShort(e.attempt_date, 10);
    if (attempt && !DATE.test(attempt)) attempt = null;
    const t = now();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO candidates (plaintext, length, first_seen, last_seen, submissions) VALUES (?1, ?2, ?3, ?3, 0)
         ON CONFLICT(plaintext) DO UPDATE SET last_seen = ?3`
      ).bind(plaintext, plaintext.length, t),
      env.DB.prepare(
        `INSERT INTO submissions (id, plaintext, method, attempt_date, handle, source, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 'owner_email', ?6)`
      ).bind(randomId(), plaintext, cleanShort(e.method, 80), attempt, cleanShort(e.handle, 24), t),
    ]);
    await recount(env, plaintext);
    added.push(plaintext);
  }
  return json({ ok: true, added: added.length, skipped });
}

async function stats(env) {
  const c = await env.DB.prepare(
    `SELECT COUNT(*) AS negatives,
            SUM(CASE WHEN length = 97 THEN 1 ELSE 0 END) AS full_length,
            SUM(CASE WHEN substr(plaintext, 22, 13) = 'EASTNORTHEAST' AND substr(plaintext, 64, 11) = 'BERLINCLOCK' THEN 1 ELSE 0 END) AS clue_fit,
            MAX(last_seen) AS updated
     FROM candidates WHERE submissions > 0`
  ).first();
  const s = await env.DB.prepare(`SELECT SUM(CASE WHEN shot IS NOT NULL THEN 1 ELSE 0 END) AS screenshots, COUNT(*) AS confirmations FROM submissions WHERE hidden = 0`).first();
  return json({
    negatives: c?.negatives ?? 0,
    full_length: c?.full_length ?? 0,
    clue_fit: c?.clue_fit ?? 0,
    screenshots: s?.screenshots ?? 0,
    confirmations: s?.confirmations ?? 0,
    updated: c?.updated ?? null,
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    try {
      if (request.method === "OPTIONS") return preflight();
      if (request.method === "POST") {
        if (path === "/submit") return await submit(request, env);
        if (path === "/flag") return await flag(request, env);
        if (path === "/admin/hide") return await adminHide(request, env);
        if (path === "/admin/add") return await adminAdd(request, env);
      }
      if (request.method === "GET") {
        if (path === "/list") return await list(url, env);
        if (path === "/negatives.txt") return await exportList(env, "txt");
        if (path === "/negatives.csv") return await exportList(env, "csv");
        if (path === "/negatives.json") return await exportList(env, "json");
        if (path === "/check") return await check(request, url, env);
        if (path === "/stats") return await stats(env);
        if (path.startsWith("/shot/")) return await shot(path.slice(6), env);
        if (path === "/") return json({ name: "k4-negatives-api", site: "https://lorenzen.ai/tools/k4-negatives/" });
      }
      return json({ error: "not_found" }, 404);
    } catch (e) {
      if (e instanceof HttpError) return json(e.detail ? { error: e.code, detail: e.detail } : { error: e.code }, e.status);
      console.error(e);
      return json({ error: "server_error" }, 500);
    }
  },
};
