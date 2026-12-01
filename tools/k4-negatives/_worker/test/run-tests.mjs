// Local tests for the K4 Negatives worker. No dependencies: Node 22+ (node:sqlite).
//   node tools/k4-negatives/_worker/test/run-tests.mjs

import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { K4, clueCheck, normalizePlaintext, hamming } from "../src/k4.js";

function makeD1() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const fix = (args) => args.map((a) => (a instanceof ArrayBuffer ? new Uint8Array(a) : a));
  class Stmt {
    constructor(sql, args = []) { this.sql = sql; this.args = args; }
    bind(...args) { return new Stmt(this.sql, fix(args)); }
    first() { return Promise.resolve(db.prepare(this.sql).get(...this.args) ?? null); }
    all() { return Promise.resolve({ results: db.prepare(this.sql).all(...this.args) }); }
    run() { const r = db.prepare(this.sql).run(...this.args); return Promise.resolve({ meta: { changes: Number(r.changes) } }); }
    _exec() { const r = db.prepare(this.sql).run(...this.args); return { results: [], meta: { changes: Number(r.changes) } }; }
  }
  return {
    raw: db,
    prepare: (sql) => new Stmt(sql),
    batch: async (stmts) => {
      db.exec("BEGIN");
      try { const out = stmts.map((s) => s._exec()); db.exec("COMMIT"); return out; }
      catch (e) { db.exec("ROLLBACK"); throw e; }
    },
  };
}

const env = { DB: makeD1(), IP_SALT: "test", ADMIN_TOKEN: "admintoken" };
const SAMPLE = "FROMCAIROTHESIGNALWASEASTNORTHEASTWHERETHECITIESSTANDSTILLONTHEBERLINCLOCKANDONLYTHETIMEMOVESAWAY";

let n = 0;
const jpeg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new TextEncoder().encode("shot" + n++)])], { type: "image/jpeg" });

async function req(method, path, { body, form, ip = "10.0.0.1", headers = {} } = {}) {
  const init = { method, headers: { "cf-connecting-ip": ip, ...headers } };
  if (form) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(form)) fd.append(k, v);
    init.body = fd;
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers["content-type"] = "application/json";
  }
  const res = await worker.fetch(new Request("https://api.test" + path, init), env);
  const type = res.headers.get("content-type") || "";
  return { status: res.status, type, body: type.includes("json") ? await res.json() : await res.text() };
}

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log("  ✓", name); }
  catch (e) { console.error("  ✗", name, "\n   ", e.message); process.exitCode = 1; }
}

console.log("K4 Negatives worker");

await test("ciphertext is 97 letters and the clues sit under their published ciphertext", () => {
  assert.equal(K4.length, 97);
  assert.equal(K4.slice(21, 34), "FLRVQQPRNGKSS");
  assert.equal(K4.slice(63, 74), "NYPVTTMZFPK");
});

await test("sample screenshot plaintext is 97 letters and fits both clues", () => {
  assert.equal(SAMPLE.length, 97);
  assert.ok(clueCheck(SAMPLE).every((c) => c.ok));
  assert.equal(normalizePlaintext("F R O M\nc a i r o!"), "FROMCAIRO");
  assert.equal(hamming("ABC", "ABD"), 1);
});

let firstId;
await test("submit stores a negative with its screenshot", async () => {
  const r = await req("POST", "/submit", { form: { plaintext: SAMPLE.split("").join(" "), method: "Grok bot and Astra", attempt_date: "2026-10-10", ocr_match: "1", shot: jpeg() } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.plaintext, SAMPLE);
  assert.equal(r.body.already_listed, false);
  firstId = r.body.id;
});

await test("same plaintext from another screenshot adds a screenshot, not a new negative", async () => {
  const r = await req("POST", "/submit", { form: { plaintext: SAMPLE, shot: jpeg() }, ip: "10.0.0.2" });
  assert.equal(r.status, 200);
  assert.equal(r.body.already_listed, true);
  const s = await req("GET", "/stats");
  assert.deepEqual([s.body.negatives, s.body.screenshots, s.body.clue_fit], [1, 2, 1]);
});

await test("the same screenshot file is rejected", async () => {
  const blob = jpeg();
  assert.equal((await req("POST", "/submit", { form: { plaintext: "A".repeat(97), shot: blob } })).status, 200);
  const r = await req("POST", "/submit", { form: { plaintext: "B".repeat(97), shot: blob } });
  assert.equal(r.status, 409);
});

await test("rejects missing screenshots, non-images, short text and bad dates", async () => {
  assert.equal((await req("POST", "/submit", { form: { plaintext: SAMPLE } })).body.error, "screenshot_required");
  const gif = new Blob([new TextEncoder().encode("GIF89a....")]);
  assert.equal((await req("POST", "/submit", { form: { plaintext: SAMPLE, shot: gif } })).body.error, "screenshot_not_image");
  assert.equal((await req("POST", "/submit", { form: { plaintext: "abc", shot: jpeg() } })).body.error, "plaintext_too_short");
  const r = await req("POST", "/submit", { form: { plaintext: "C".repeat(97), attempt_date: "<b>", method: "<script>x", shot: jpeg() } });
  assert.equal(r.status, 200);
  const row = env.DB.raw.prepare("SELECT attempt_date, method FROM submissions WHERE id = ?").get(r.body.id);
  assert.equal(row.attempt_date, null);
  assert.ok(!row.method.includes("<"));
});

await test("published list: txt, csv and json all contain every negative", async () => {
  const t = await req("GET", "/negatives.txt");
  const lines = t.body.trim().split("\n");
  assert.equal(lines.length, 3);
  assert.ok(lines.includes(SAMPLE));
  const c = await req("GET", "/negatives.csv");
  assert.ok(c.body.startsWith("plaintext,length,first_seen,confirmations\n"));
  assert.ok(c.body.includes(`${SAMPLE},97,`));
  const j = await req("GET", "/negatives.json");
  assert.equal(j.body.count, 3);
});

await test("list searches by substring and carries screenshots", async () => {
  const r = await req("GET", "/list?q=cairo");
  assert.equal(r.body.total, 1);
  assert.equal(r.body.items[0].screenshots.length, 2);
  assert.equal(r.body.items[0].screenshots[0].method, "Grok bot and Astra");
  assert.equal((await req("GET", "/list?sort=tries")).body.items[0].plaintext, SAMPLE);
});

await test("check reports exact matches and nearest neighbours", async () => {
  const r = await req("GET", "/check?text=" + SAMPLE.toLowerCase());
  assert.equal(r.body.ruled_out, true);
  const near = SAMPLE.slice(0, 96) + "X";
  const r2 = await req("GET", "/check?text=" + near);
  assert.equal(r2.body.ruled_out, false);
  assert.equal(r2.body.nearest[0].distance, 1);
});

await test("screenshot is served back", async () => {
  const res = await worker.fetch(new Request("https://api.test/shot/" + firstId), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/jpeg");
  assert.equal(new Uint8Array(await res.arrayBuffer())[0], 0xff);
});

await test("three flags from different people hide a screenshot; repeat flags do nothing", async () => {
  await req("POST", "/flag", { body: { id: firstId }, ip: "9.9.9.1" });
  await req("POST", "/flag", { body: { id: firstId }, ip: "9.9.9.1" });
  await req("POST", "/flag", { body: { id: firstId }, ip: "9.9.9.2" });
  assert.equal((await req("GET", "/stats")).body.screenshots, 4);
  await req("POST", "/flag", { body: { id: firstId }, ip: "9.9.9.3" });
  assert.equal((await req("GET", "/stats")).body.screenshots, 3);
  assert.equal((await worker.fetch(new Request("https://api.test/shot/" + firstId), env)).status, 404);
});

await test("a negative whose screenshots are all hidden drops off the published list", async () => {
  const other = env.DB.raw.prepare("SELECT id FROM submissions WHERE plaintext = ? AND hidden = 0").get(SAMPLE).id;
  assert.equal((await req("POST", "/admin/hide", { body: { id: other }, headers: { "x-admin-token": "nope" } })).status, 403);
  assert.equal((await req("POST", "/admin/hide", { body: { id: other }, headers: { "x-admin-token": "admintoken" } })).status, 200);
  assert.ok(!(await req("GET", "/negatives.txt")).body.includes(SAMPLE));
  await req("POST", "/admin/hide", { body: { id: other, hidden: false }, headers: { "x-admin-token": "admintoken" } });
  assert.ok((await req("GET", "/negatives.txt")).body.includes(SAMPLE));
});

await test("admin/add loads the owner's emailed rejections without screenshots, once", async () => {
  const entries = JSON.parse(readFileSync(new URL("../seed/owner-email-2026-11-30.json", import.meta.url), "utf8"));
  assert.equal((await req("POST", "/admin/add", { body: { entries } })).status, 403);
  const before = (await req("GET", "/stats")).body;
  const r = await req("POST", "/admin/add", { body: { entries }, headers: { "x-admin-token": "admintoken" } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.added, 10);
  const after = (await req("GET", "/stats")).body;
  assert.equal(after.negatives, before.negatives + 9, "the Cairo answer was already listed");
  assert.equal(after.screenshots, before.screenshots);
  assert.equal(after.confirmations, before.confirmations + 10);
  const again = await req("POST", "/admin/add", { body: { entries }, headers: { "x-admin-token": "admintoken" } });
  assert.equal(again.body.added, 0);
  const item = (await req("GET", "/list?q=CHECKPOINTCHARLIE")).body.items[0];
  assert.equal(item.screenshots[0].source, "owner_email");
  assert.equal(item.screenshots[0].has_shot, false);
  assert.equal((await worker.fetch(new Request("https://api.test/shot/" + item.screenshots[0].id), env)).status, 404);
  assert.ok((await req("GET", "/negatives.txt")).body.includes("ITISBURIEDOUTTHEREDUEEASTNORTHEAST"));
});

await test("submit is rate limited per IP", async () => {
  let last;
  for (let i = 0; i < 21; i++) last = await req("POST", "/submit", { form: { plaintext: "D".repeat(90) + i, shot: jpeg() }, ip: "7.7.7.7" });
  assert.equal(last.status, 429);
});

console.log(`\n${passed} passed${process.exitCode ? ", some FAILED" : ""}`);
