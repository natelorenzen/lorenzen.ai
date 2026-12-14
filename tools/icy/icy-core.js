/*
 * Incremental Creative Yield (ICY) — core math.
 *
 * Pure functions with no DOM access, so the framework can be reused on its
 * own (browser ES module or Node). Every function keeps full precision and
 * returns null when a value is undefined for the inputs given (for example a
 * zero benchmark), instead of throwing or returning Infinity/NaN. Rounding
 * happens only in the format* helpers.
 *
 * Variables:
 *   S  creative media spend          B  benchmark cost per purchase
 *   C  creative cost per purchase    P  actual purchases
 *   K  creative production cost      M  contribution margin per purchase
 *   D  days active
 *
 * Developed by Nate Lorenzen as an extension of the Structured Novelty
 * Search framework. https://lorenzen.ai/tools/icy/
 */

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/* ------------------------------------------------------------------ */
/* Input parsing                                                       */
/* ------------------------------------------------------------------ */

/**
 * Parse a user-entered value. Accepts numbers or strings such as
 * "$250,000", " 1,234.5 ". Returns null for blank input and NaN for
 * anything that is not a plain number.
 */
export function parseInput(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  const s = String(raw).trim().replace(/[−–]/g, '-').replace(/[\s,$]/g, '');
  if (s === '') return null;
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
  return Number(s);
}

/* ------------------------------------------------------------------ */
/* Framework equations                                                 */
/* ------------------------------------------------------------------ */

/** Expected Purchases = S / B */
export function expectedPurchases(S, B) {
  if (!isNum(S) || S < 0 || !isNum(B) || B <= 0) return null;
  return S / B;
}

/** Actual Purchases = S / C (zero spend yields zero purchases). */
export function purchasesFromCpp(S, C) {
  if (!isNum(S) || S < 0) return null;
  if (S === 0) return 0;
  if (!isNum(C) || C <= 0) return null;
  return S / C;
}

/** C = S / P, the cost per purchase implied by a purchase count. */
export function cppFromPurchases(S, P) {
  if (!isNum(S) || S < 0 || !isNum(P) || P <= 0) return null;
  return S / P;
}

/** ICY = P − E */
export function incrementalCreativeYield(P, E) {
  if (!isNum(P) || !isNum(E)) return null;
  return P - E;
}

/** Relative Yield = (P / E) − 1, as a fraction. */
export function relativeYield(P, E) {
  if (!isNum(P) || !isNum(E) || E <= 0) return null;
  return P / E - 1;
}

/** CPP Improvement = 1 − (C / B), as a fraction. */
export function cppImprovement(C, B) {
  if (!isNum(C) || C < 0 || !isNum(B) || B <= 0) return null;
  return 1 - C / B;
}

/** Benchmark-Equivalent Media Savings = (P × B) − S */
export function mediaSavings(P, B, S) {
  if (!isNum(P) || P < 0 || !isNum(B) || B <= 0 || !isNum(S) || S < 0) return null;
  return P * B - S;
}

/** Net Creative Value = (ICY × M) − K. Requires a margin. */
export function netCreativeValue(icy, M, K = 0) {
  if (!isNum(icy) || !isNum(M) || M < 0) return null;
  const k = K === null || K === undefined ? 0 : K;
  if (!isNum(k) || k < 0) return null;
  return icy * M - k;
}

/** ICY Velocity = ICY / D. Requires days active > 0. */
export function icyVelocity(icy, D) {
  if (!isNum(icy) || !isNum(D) || D <= 0) return null;
  return icy / D;
}

/** Creative Production Return = ((ICY × M) − K) / K. Requires M and K > 0. */
export function productionReturn(icy, M, K) {
  if (!isNum(icy) || !isNum(M) || M < 0 || !isNum(K) || K <= 0) return null;
  return (icy * M - K) / K;
}

/** ICY at a given spend, holding cost per purchase constant. */
export function yieldAtSpend(S, B, C) {
  const E = expectedPurchases(S, B);
  const P = purchasesFromCpp(S, C);
  return incrementalCreativeYield(P, E);
}

/**
 * Points on the constant-efficiency yield curve from $0 to maxSpend.
 * Not a forecast: real efficiency usually changes as spend scales.
 */
export function yieldCurve(B, C, maxSpend, points = 50) {
  if (!isNum(maxSpend) || maxSpend <= 0 || !isNum(B) || B <= 0 || !isNum(C) || C <= 0) return [];
  const n = Math.max(2, Math.floor(points));
  const out = [];
  for (let i = 0; i < n; i++) {
    const spend = (maxSpend * i) / (n - 1);
    out.push({ spend, icy: yieldAtSpend(spend, B, C) });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Full calculation with validation                                    */
/* ------------------------------------------------------------------ */

function normalize(v) {
  return typeof v === 'number' || v === null || v === undefined ? (v === undefined ? null : v) : parseInput(v);
}

/**
 * Run the whole framework for one creative.
 *
 * @param {object} input
 *   spend, benchmarkCpp, creativeCpp, purchases, productionCost, margin, days
 *   (numbers, numeric strings, or null) and inputMode: 'cpp' | 'purchases'.
 * @returns {object} every metric (null when undefined) plus `errors`
 *   ({field, message}) and `notes` (plain-language caveats).
 */
export function calculate(input = {}) {
  const mode = input.inputMode === 'purchases' ? 'purchases' : 'cpp';
  const raw = {
    spend: normalize(input.spend),
    benchmarkCpp: normalize(input.benchmarkCpp),
    creativeCpp: normalize(input.creativeCpp),
    purchases: normalize(input.purchases),
    productionCost: normalize(input.productionCost),
    margin: normalize(input.margin),
    days: normalize(input.days),
  };
  const errors = [];
  const notes = [];
  const err = (field, message) => errors.push({ field, message });

  // Required: spend
  let S = raw.spend;
  if (S === null) { err('spend', 'Enter the creative’s media spend.'); S = null; }
  else if (Number.isNaN(S)) { err('spend', 'Enter a number.'); S = null; }
  else if (S < 0) { err('spend', 'Spend can’t be negative.'); S = null; }

  // Required: benchmark
  let B = raw.benchmarkCpp;
  if (B === null) { err('benchmarkCpp', 'Enter a benchmark cost per purchase.'); B = null; }
  else if (Number.isNaN(B)) { err('benchmarkCpp', 'Enter a number.'); B = null; }
  else if (B <= 0) { err('benchmarkCpp', 'The benchmark must be greater than $0.'); B = null; }

  // Required: cost per purchase OR purchases
  let C = null;
  let P = null;
  if (mode === 'cpp') {
    C = raw.creativeCpp;
    if (C === null) { err('creativeCpp', 'Enter the creative’s cost per purchase.'); C = null; }
    else if (Number.isNaN(C)) { err('creativeCpp', 'Enter a number.'); C = null; }
    else if (C <= 0) { err('creativeCpp', 'Cost per purchase must be greater than $0.'); C = null; }
    if (S !== null) P = purchasesFromCpp(S, C);
  } else {
    P = raw.purchases;
    if (P === null) { err('purchases', 'Enter the creative’s purchases.'); P = null; }
    else if (Number.isNaN(P)) { err('purchases', 'Enter a number.'); P = null; }
    else if (P < 0) { err('purchases', 'Purchases can’t be negative.'); P = null; }
    if (S !== null && P !== null) {
      C = cppFromPurchases(S, P);
      if (P === 0 && S > 0) notes.push('No purchases were recorded, so cost per purchase is undefined.');
      if (P > 0 && S === 0) notes.push('Purchases with zero spend imply a $0 cost per purchase.');
    }
  }

  // Optional: production cost (defaults to 0)
  let K = raw.productionCost;
  if (K === null) K = 0;
  else if (Number.isNaN(K)) { err('productionCost', 'Enter a number or leave blank.'); K = 0; }
  else if (K < 0) { err('productionCost', 'Production cost can’t be negative.'); K = 0; }

  // Optional: margin
  let M = raw.margin;
  if (M !== null && Number.isNaN(M)) { err('margin', 'Enter a number or leave blank.'); M = null; }
  else if (M !== null && M < 0) { err('margin', 'Margin can’t be negative.'); M = null; }

  // Optional: days
  let D = raw.days;
  if (D !== null && Number.isNaN(D)) { err('days', 'Enter a number or leave blank.'); D = null; }
  else if (D !== null && D <= 0) { err('days', 'Days active must be greater than 0.'); D = null; }

  const E = expectedPurchases(S, B);
  const icy = incrementalCreativeYield(P, E);
  if (S === 0 && B !== null) notes.push('With zero spend there are no expected purchases, so relative yield is undefined.');

  const result = {
    inputMode: mode,
    spend: S,
    benchmarkCpp: B,
    creativeCpp: C,
    purchases: P,
    productionCost: K,
    margin: M,
    days: D,
    expectedPurchases: E,
    actualPurchases: P,
    icy,
    relativeYield: relativeYield(P, E),
    cppImprovement: C === null ? null : cppImprovement(C, B),
    mediaSavings: mediaSavings(P, B, S),
    netCreativeValue: M === null ? null : netCreativeValue(icy, M, K),
    velocity: icyVelocity(icy, D),
    productionReturn: M === null ? null : productionReturn(icy, M, K),
    errors,
    notes,
  };
  result.valid = icy !== null;
  result.direction = icy === null ? null : icy > 0 ? 'positive' : icy < 0 ? 'negative' : 'neutral';
  return result;
}

/**
 * Compare two creatives against one shared benchmark.
 * @param {object} a  creative inputs (spend, creativeCpp or purchases, …)
 * @param {object} b  creative inputs
 * @param {object} shared  { benchmarkCpp, margin, inputMode }
 */
export function compareCreatives(a, b, shared = {}) {
  const base = { benchmarkCpp: shared.benchmarkCpp, margin: shared.margin ?? null, inputMode: shared.inputMode };
  const ra = calculate({ ...base, ...a, inputMode: shared.inputMode ?? a.inputMode });
  const rb = calculate({ ...base, ...b, inputMode: shared.inputMode ?? b.inputMode });
  const out = { a: ra, b: rb, valid: ra.valid && rb.valid };

  // Efficiency: lower cost per purchase wins.
  const ca = ra.creativeCpp, cb = rb.creativeCpp;
  out.efficiencyLeader = isNum(ca) && isNum(cb) ? (ca < cb ? 'a' : cb < ca ? 'b' : 'tie') : null;

  // Contribution: higher ICY wins.
  if (out.valid) {
    out.yieldLeader = ra.icy > rb.icy ? 'a' : rb.icy > ra.icy ? 'b' : 'tie';
    out.yieldDifference = Math.abs(ra.icy - rb.icy);
    const hi = Math.max(ra.icy, rb.icy), lo = Math.min(ra.icy, rb.icy);
    out.yieldRatio = lo > 0 ? hi / lo : null;
    out.valueDifference = isNum(ra.margin) ? out.yieldDifference * ra.margin : null;
  } else {
    out.yieldLeader = null;
    out.yieldDifference = null;
    out.yieldRatio = null;
    out.valueDifference = null;
  }
  out.efficiencyMatchesContribution =
    out.efficiencyLeader && out.yieldLeader && out.efficiencyLeader !== 'tie' && out.yieldLeader !== 'tie'
      ? out.efficiencyLeader === out.yieldLeader
      : null;
  return out;
}

/* ------------------------------------------------------------------ */
/* Display formatting (rounding happens only here)                     */
/* ------------------------------------------------------------------ */

const MINUS = '−';
const nf = (min, max) => new Intl.NumberFormat('en-US', { minimumFractionDigits: min, maximumFractionDigits: max });

/** Round for display; avoids "-0". */
function roundTo(x, d) {
  const f = 10 ** d;
  const r = Math.round(Math.abs(x) * f) / f;
  return r === 0 ? 0 : Math.sign(x) * r;
}

/**
 * Format a count. Default: whole numbers, or one decimal under 10.
 * Pass decimals to force a fixed precision.
 */
export function formatNumber(x, decimals) {
  if (!isNum(x)) return '—';
  const d = decimals ?? (Math.abs(x) < 10 && roundTo(x, 1) % 1 !== 0 ? 1 : 0);
  const r = roundTo(x, d);
  const body = nf(d, d).format(Math.abs(r));
  return r < 0 ? MINUS + body : body;
}

/** Count with an explicit + or − sign. */
export function formatSignedNumber(x, decimals) {
  if (!isNum(x)) return '—';
  const s = formatNumber(x, decimals);
  if (s.startsWith(MINUS)) return s;
  return s.replace(/[0.,]/g, '') === '' ? s : '+' + s;
}

/** Currency: whole dollars at $100+ or for whole amounts, otherwise cents. */
export function formatMoney(x, { signed = false } = {}) {
  if (!isNum(x)) return '—';
  const whole = Math.abs(x) >= 100 || roundTo(x, 2) % 1 === 0;
  const d = whole ? 0 : 2;
  const r = roundTo(x, d);
  const body = '$' + nf(d, d).format(Math.abs(r));
  if (r < 0) return MINUS + body;
  return signed && r > 0 ? '+' + body : body;
}

/** Compact currency for axis ticks: $0, $50K, $1.5M. */
export function formatMoneyCompact(x) {
  if (!isNum(x)) return '—';
  const a = Math.abs(x);
  const sign = x < 0 ? MINUS : '';
  if (a >= 1e9) return sign + '$' + nf(0, 1).format(a / 1e9) + 'B';
  if (a >= 1e6) return sign + '$' + nf(0, 1).format(a / 1e6) + 'M';
  if (a >= 1e3) return sign + '$' + nf(0, 1).format(a / 1e3) + 'K';
  return sign + '$' + nf(0, 0).format(a);
}

/** Compact count for axis ticks: 0, 2.5K, 1.2M. */
export function formatNumberCompact(x) {
  if (!isNum(x)) return '—';
  const a = Math.abs(x);
  const sign = x < 0 ? MINUS : '';
  if (a >= 1e6) return sign + nf(0, 1).format(a / 1e6) + 'M';
  if (a >= 1e3) return sign + nf(0, 1).format(a / 1e3) + 'K';
  return sign + nf(0, 1).format(roundTo(a, 1));
}

/** Fraction → percent with up to one decimal: 0.4 → "40%", 0.6667 → "66.7%". */
export function formatPercent(frac, { signed = false, decimals = 1 } = {}) {
  if (!isNum(frac)) return '—';
  const r = roundTo(frac * 100, decimals);
  const body = nf(0, decimals).format(Math.abs(r)) + '%';
  if (r < 0) return MINUS + body;
  return signed && r > 0 ? '+' + body : body;
}

/** Multiple with two decimals: 25.6667 → "25.67×". */
export function formatMultiple(x) {
  if (!isNum(x)) return '—';
  const r = roundTo(x, 2);
  const body = nf(2, 2).format(Math.abs(r)) + '×';
  return r < 0 ? MINUS + body : body;
}

/* ------------------------------------------------------------------ */
/* Deterministic written analysis                                      */
/* ------------------------------------------------------------------ */

const plural = (n, one, many) => (roundTo(Math.abs(n), 0) === 1 ? one : many);

/** Plain-language analysis of one creative. Returns an array of paragraphs. */
export function describeResult(r) {
  if (!r || !r.valid) return ['Enter spend, a benchmark and the creative’s cost per purchase (or purchases) to see the analysis.'];
  if (r.spend === 0) return ['With zero spend there is nothing to measure yet: expected and actual purchases are both zero.'];

  const S = formatMoney(r.spend);
  const B = formatMoney(r.benchmarkCpp);
  const out = [];

  if (r.direction === 'positive') {
    let p = `At ${S} in media spend, this creative generated an estimated ${formatNumber(r.icy)} more ${plural(r.icy, 'purchase', 'purchases')} than expected at your ${B} cost per purchase benchmark.`;
    if (r.cppImprovement !== null) {
      p += ` Its ${formatPercent(r.cppImprovement)} improvement in purchase efficiency produced approximately ${formatMoney(r.mediaSavings)} in benchmark-equivalent media savings.`;
    } else {
      p += ` Reaching the same volume at the benchmark would have required approximately ${formatMoney(r.mediaSavings)} more media spend.`;
    }
    out.push(p);
  } else if (r.direction === 'negative') {
    out.push('This creative generated fewer purchases than expected at your benchmark cost per purchase. Its negative Incremental Creative Yield quantifies the magnitude of that performance deficit.');
    let p = `At ${S} in media spend, it produced an estimated ${formatNumber(r.actualPurchases)} ${plural(r.actualPurchases, 'purchase', 'purchases')} against ${formatNumber(r.expectedPurchases)} expected at your ${B} benchmark, a shortfall of ${formatNumber(Math.abs(r.icy))}.`;
    p += ` The same volume at benchmark efficiency would have cost ${formatMoney(Math.abs(r.mediaSavings))} less.`;
    out.push(p);
  } else {
    out.push(`At ${S} in media spend, this creative performed exactly at your ${B} cost per purchase benchmark. Its Incremental Creative Yield is zero.`);
  }

  if (r.netCreativeValue !== null && r.direction !== 'neutral') {
    const gross = r.icy * r.margin;
    let p = `At ${formatMoney(r.margin)} of contribution margin per purchase, that yield is worth about ${formatMoney(gross)}`;
    if (r.productionCost > 0) {
      p += `, or ${formatMoney(r.netCreativeValue)} after ${formatMoney(r.productionCost)} in production cost`;
      if (r.productionReturn !== null) p += ` (a ${formatMultiple(r.productionReturn)} return on production)`;
    }
    out.push(p + ', compared with running the same spend at the benchmark.');
  }

  if (r.velocity !== null && r.direction !== 'neutral') {
    out.push(`Over ${formatNumber(r.days)} ${plural(r.days, 'day', 'days')} active, that is ${formatSignedNumber(r.velocity, 1)} benchmark-relative purchases per day.`);
  }
  return out;
}

/** Plain-language analysis of a two-creative comparison. */
export function describeComparison(cmp, names = { a: 'Creative A', b: 'Creative B' }) {
  if (!cmp || !cmp.valid) return ['Enter spend and cost per purchase (or purchases) for both creatives to compare them.'];
  const { a, b } = cmp;
  const out = [];
  const name = (k) => names[k];
  const other = (k) => (k === 'a' ? 'b' : 'a');

  if (cmp.efficiencyLeader === 'tie') {
    out.push(`Both creatives have the same cost per purchase (${formatMoney(a.creativeCpp)}), so neither is more efficient.`);
  } else if (cmp.efficiencyLeader) {
    const w = cmp.efficiencyLeader, l = other(w);
    const wc = cmp[w].creativeCpp, lc = cmp[l].creativeCpp;
    out.push(`${name(w)} has superior purchase efficiency: ${formatMoney(wc)} per purchase versus ${formatMoney(lc)}, ${formatPercent(1 - wc / lc)} lower.`);
  } else {
    out.push('Purchase efficiency can’t be compared because at least one creative has no purchases.');
  }

  if (cmp.yieldLeader === 'tie') {
    out.push(`Both creatives produced the same Incremental Creative Yield (${formatSignedNumber(a.icy)} purchases).`);
  } else {
    const w = cmp.yieldLeader, l = other(w);
    let p = `${name(w)} has greater absolute yield: ${formatSignedNumber(cmp[w].icy)} benchmark-relative purchases versus ${formatSignedNumber(cmp[l].icy)}, a difference of ${formatNumber(cmp.yieldDifference)}.`;
    if (cmp.yieldRatio !== null) p += ` That is about ${formatNumber(cmp.yieldRatio, 1)} times as much yield.`;
    if (cmp.valueDifference !== null) p += ` At ${formatMoney(a.margin)} of margin per purchase, the gap is worth about ${formatMoney(cmp.valueDifference)}.`;
    out.push(p);
  }

  if (cmp.efficiencyMatchesContribution === false) {
    const e = cmp.efficiencyLeader, y = cmp.yieldLeader;
    out.push(`Higher efficiency did not translate into higher contribution. ${name(e)} converts each dollar better, but ${name(y)} beat the benchmark across ${formatMoney(cmp[y].spend)} of spend versus ${formatMoney(cmp[e].spend)}, so it moved more purchases.`);
  } else if (cmp.efficiencyMatchesContribution === true) {
    out.push(`Here higher efficiency did translate into higher contribution: ${name(cmp.yieldLeader)} leads on both measures.`);
  }
  return out;
}

/** Plain-text summary for the clipboard. */
export function resultsToText(r, cmp = null) {
  const lines = ['Incremental Creative Yield (ICY)', ''];
  if (r && r.valid) {
    lines.push(
      `Creative spend: ${formatMoney(r.spend)}`,
      `Benchmark cost per purchase: ${formatMoney(r.benchmarkCpp)}`,
      `Creative cost per purchase: ${formatMoney(r.creativeCpp)}`,
      `Production cost: ${formatMoney(r.productionCost)}`,
      '',
      `Incremental Creative Yield: ${formatSignedNumber(r.icy)} purchases`,
      `Expected purchases: ${formatNumber(r.expectedPurchases)}`,
      `Estimated actual purchases: ${formatNumber(r.actualPurchases)}`,
      `Relative yield: ${formatPercent(r.relativeYield, { signed: true })}`,
      `Cost per purchase improvement: ${formatPercent(r.cppImprovement)}`,
      `Benchmark-equivalent media savings: ${formatMoney(r.mediaSavings)}`,
    );
    if (r.netCreativeValue !== null) lines.push(`Net creative value: ${formatMoney(r.netCreativeValue)} (margin ${formatMoney(r.margin)} per purchase)`);
    if (r.velocity !== null) lines.push(`ICY velocity: ${formatSignedNumber(r.velocity, 1)} purchases per day (${formatNumber(r.days)} days)`);
    if (r.productionReturn !== null) lines.push(`Creative production return: ${formatMultiple(r.productionReturn)} (${formatPercent(r.productionReturn)})`);
    lines.push('', ...describeResult(r));
  } else {
    lines.push(...describeResult(r));
  }
  if (cmp) {
    lines.push('', 'Comparison (shared benchmark ' + formatMoney(cmp.a.benchmarkCpp) + ')');
    const row = (label, f) => `${label}: A ${f(cmp.a)} | B ${f(cmp.b)}`;
    lines.push(
      row('Spend', (x) => formatMoney(x.spend)),
      row('Cost per purchase', (x) => formatMoney(x.creativeCpp)),
      row('Expected purchases', (x) => formatNumber(x.expectedPurchases)),
      row('Estimated actual purchases', (x) => formatNumber(x.actualPurchases)),
      row('ICY', (x) => formatSignedNumber(x.icy)),
      '',
      ...describeComparison(cmp),
    );
  }
  lines.push('', 'Calculated with the ICY calculator: https://lorenzen.ai/tools/icy/');
  return lines.join('\n');
}
