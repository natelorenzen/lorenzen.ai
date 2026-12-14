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
 *   K  creative production cost       S  total media spend
 *   B  benchmark cost per purchase    C  actual cost per purchase
 *   P  actual purchases               M  contribution margin per purchase
 *   A  advertisements produced        W  winning advertisements
 *   D  days active
 *
 * Developed by Nate Lorenzen as an extension of Structured Novelty Search.
 * https://lorenzen.ai/tools/icy/
 */

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/* ------------------------------------------------------------------ */
/* Input parsing                                                       */
/* ------------------------------------------------------------------ */

/**
 * Parse a user-entered value. Accepts numbers or strings such as
 * "$250,000", " 1,234.5 ", "40%". Returns null for blank input and NaN for
 * anything that is not a plain number.
 */
export function parseInput(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  const s = String(raw).trim().replace(/[−–]/g, '-').replace(/[\s,$%]/g, '');
  if (s === '') return null;
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
  return Number(s);
}

/* ------------------------------------------------------------------ */
/* Creative performance                                                */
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

/** ICY = P − (S / B) */
export function incrementalCreativeYield(P, E) {
  if (!isNum(P) || !isNum(E)) return null;
  return P - E;
}

/** Relative Creative Yield = (P / (S / B)) − 1, as a fraction. */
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

/** ICY at a given spend, holding cost per purchase constant. */
export function yieldAtSpend(S, B, C) {
  return incrementalCreativeYield(purchasesFromCpp(S, C), expectedPurchases(S, B));
}

/** Hit Rate = W / A. Contextual only. */
export function hitRate(W, A) {
  if (!isNum(W) || !isNum(A) || A <= 0 || W < 0 || W > A) return null;
  return W / A;
}

/* ------------------------------------------------------------------ */
/* Economic return                                                     */
/* ------------------------------------------------------------------ */

/** M = AOV × margin %. Percent is given as a number from 0 to 100. */
export function marginFromPercent(aov, pct) {
  if (!isNum(aov) || aov < 0 || !isNum(pct) || pct < 0 || pct > 100) return null;
  return (aov * pct) / 100;
}

/** Additional Contribution Margin = ICY × M */
export function additionalContribution(icy, M) {
  if (!isNum(icy) || !isNum(M) || M < 0) return null;
  return icy * M;
}

/** Net Creative Value = (ICY × M) − K */
export function netCreativeValue(icy, M, K) {
  const add = additionalContribution(icy, M);
  if (add === null || !isNum(K) || K < 0) return null;
  return add - K;
}

/** Creative Investment ROI = ((ICY × M) − K) / K, as a fraction. Needs K > 0. */
export function investmentROI(icy, M, K) {
  const net = netCreativeValue(icy, M, K);
  if (net === null || !(K > 0)) return null;
  return net / K;
}

/** Gross Investment Multiple = (ICY × M) / K. Needs K > 0. */
export function grossMultiple(icy, M, K) {
  const add = additionalContribution(icy, M);
  if (add === null || !isNum(K) || K <= 0) return null;
  return add / K;
}

/** Fully Loaded CPP = (S + K) / P */
export function fullyLoadedCpp(S, K, P) {
  if (!isNum(S) || S < 0 || !isNum(K) || K < 0 || !isNum(P) || P <= 0) return null;
  return (S + K) / P;
}

/* ------------------------------------------------------------------ */
/* Break-even                                                          */
/* ------------------------------------------------------------------ */

/** Break-Even ICY = K / M: additional purchases required to recover K. */
export function breakEvenIcy(K, M) {
  if (!isNum(K) || K < 0 || !isNum(M) || M <= 0) return null;
  return K / M;
}

/** Break-Even CPP = S / ((S / B) + (K / M)) */
export function breakEvenCpp(S, B, K, M) {
  const need = breakEvenIcy(K, M);
  if (need === null || !isNum(S) || S <= 0 || !isNum(B) || B <= 0) return null;
  return S / (S / B + need);
}

/**
 * Break-Even Media Spend = K / (M × ((1 / C) − (1 / B))).
 * Only defined when M > 0 and the creative beats the benchmark (C < B).
 */
export function breakEvenSpend(K, M, C, B) {
  if (!isNum(K) || K < 0 || !isNum(M) || M <= 0 || !isNum(C) || C <= 0 || !isNum(B) || B <= 0 || C >= B) return null;
  return K / (M * (1 / C - 1 / B));
}

/** Maximum Break-Even Production Budget = ICY × M. Not a recommendation. */
export function maxBreakEvenBudget(icy, M) {
  return additionalContribution(icy, M);
}

/** Daily Additional Contribution = (ICY × M) / D */
export function dailyContribution(icy, M, D) {
  const add = additionalContribution(icy, M);
  if (add === null || !isNum(D) || D <= 0) return null;
  return add / D;
}

/** Estimated Payback Days = K / daily additional contribution. */
export function paybackDays(K, daily) {
  if (!isNum(K) || K < 0 || !isNum(daily) || daily <= 0) return null;
  return K / daily;
}

/** Net Creative Value at Spend = Spend × ((1 / C) − (1 / B)) × M − K */
export function netValueAtSpend(spend, C, B, M, K) {
  if (!isNum(spend) || spend < 0 || !isNum(C) || C <= 0 || !isNum(B) || B <= 0 || !isNum(M) || M < 0 || !isNum(K) || K < 0) return null;
  return spend * (1 / C - 1 / B) * M - K;
}

/** Creative investment ROI at a given spend and CPP (constant efficiency). */
export function roiAtSpend(spend, C, B, M, K) {
  const net = netValueAtSpend(spend, C, B, M, K);
  if (net === null || !(K > 0)) return null;
  return net / K;
}

/** Points on the constant-efficiency payback line from $0 to maxSpend. */
export function paybackCurve({ C, B, M, K, maxSpend, points = 50 }) {
  if (!isNum(maxSpend) || maxSpend <= 0 || netValueAtSpend(0, C, B, M, K) === null) return [];
  const n = Math.max(2, Math.floor(points));
  return Array.from({ length: n }, (_, i) => {
    const spend = (maxSpend * i) / (n - 1);
    return { spend, netValue: netValueAtSpend(spend, C, B, M, K) };
  });
}

/**
 * ROI grid across media spend (columns) and cost per purchase (rows).
 * Rows run from the lowest CPP to the highest.
 */
export function roiGrid({ spends, cpps, B, M, K }) {
  if (!Array.isArray(spends) || !Array.isArray(cpps)) return [];
  return cpps.map((C) => spends.map((S) => ({ spend: S, cpp: C, roi: roiAtSpend(S, C, B, M, K) })));
}

/* ------------------------------------------------------------------ */
/* Full calculation with validation                                    */
/* ------------------------------------------------------------------ */

function normalize(v) {
  if (v === undefined) return null;
  return typeof v === 'number' || v === null ? v : parseInput(v);
}

/**
 * Run the whole framework for one creative investment.
 *
 * @param {object} input
 *   productionCost, adsProduced, winners, spend, benchmarkCpp, creativeCpp,
 *   purchases, aov, marginPercent, marginPerPurchase, days (numbers,
 *   numeric strings or null); inputMode 'cpp' | 'purchases';
 *   marginMode 'dollars' | 'percent'; projectName; novelty.
 * @returns {object} every metric (null when unavailable) plus `errors`
 *   ({field, message}) and `notes`.
 */
export function calculate(input = {}) {
  const mode = input.inputMode === 'purchases' ? 'purchases' : 'cpp';
  const marginMode = input.marginMode === 'percent' ? 'percent' : 'dollars';
  const v = {};
  for (const k of ['productionCost', 'adsProduced', 'winners', 'spend', 'benchmarkCpp', 'creativeCpp', 'purchases', 'aov', 'marginPercent', 'marginPerPurchase', 'days']) {
    v[k] = normalize(input[k]);
  }
  const errors = [];
  const notes = [];
  const err = (field, message) => errors.push({ field, message });

  /** Validate a value: returns the number or null, recording any error. */
  const check = (field, value, { required = false, min = 0, minExclusive = false, max = Infinity, label = 'This value', blank }) => {
    if (value === null) { if (required) err(field, blank); return null; }
    if (Number.isNaN(value)) { err(field, required ? 'Enter a number.' : 'Enter a number or leave blank.'); return null; }
    if (minExclusive ? value <= min : value < min) {
      err(field, minExclusive ? `${label} must be greater than ${min === 0 ? 'zero' : min}.` : `${label} can’t be negative.`);
      return null;
    }
    if (value > max) { err(field, `${label} can’t be more than ${max}.`); return null; }
    return value;
  };

  const S = check('spend', v.spend, { required: true, label: 'Spend', blank: 'Enter the media spend across the new creatives.' });
  const B = check('benchmarkCpp', v.benchmarkCpp, { required: true, minExclusive: true, label: 'The benchmark', blank: 'Enter your benchmark cost per purchase.' });
  const K = check('productionCost', v.productionCost, { label: 'Production cost' });
  const A = check('adsProduced', v.adsProduced, { label: 'Ads produced' });
  let W = check('winners', v.winners, { label: 'Winning ads' });
  if (W !== null && A !== null && W > A) { err('winners', 'Winning ads can’t exceed ads produced.'); W = null; }
  const D = check('days', v.days, { minExclusive: true, label: 'Days active' });
  const aov = check('aov', v.aov, { label: 'Average order value' });

  let M = null;
  if (marginMode === 'percent') {
    const pct = check('marginPercent', v.marginPercent, { max: 100, label: 'Margin' });
    if (pct !== null) {
      if (aov === null) err('aov', 'Add average order value to convert the margin percentage.');
      else M = marginFromPercent(aov, pct);
    }
  } else {
    M = check('marginPerPurchase', v.marginPerPurchase, { label: 'Margin' });
  }

  let C = null;
  let P = null;
  if (mode === 'cpp') {
    C = check('creativeCpp', v.creativeCpp, { required: true, minExclusive: true, label: 'Cost per purchase', blank: 'Enter the new creatives’ cost per purchase.' });
    if (S !== null) P = purchasesFromCpp(S, C);
  } else {
    P = check('purchases', v.purchases, { required: true, label: 'Purchases', blank: 'Enter the new creatives’ purchases.' });
    if (S !== null && P !== null) {
      C = cppFromPurchases(S, P);
      if (P === 0 && S > 0) notes.push('No purchases were recorded, so cost per purchase is undefined.');
    }
  }

  const E = expectedPurchases(S, B);
  const icy = incrementalCreativeYield(P, E);
  const daily = dailyContribution(icy, M, D);

  const r = {
    projectName: typeof input.projectName === 'string' ? input.projectName.trim() : '',
    novelty: ['N1', 'N2', 'N3'].includes(input.novelty) ? input.novelty : null,
    inputMode: mode,
    marginMode,
    purchasesEstimated: mode === 'cpp',
    productionCost: K,
    adsProduced: A,
    winners: W,
    spend: S,
    benchmarkCpp: B,
    creativeCpp: C,
    purchases: P,
    aov,
    margin: M,
    days: D,
    // Creative performance
    expectedPurchases: E,
    actualPurchases: P,
    icy,
    relativeYield: relativeYield(P, E),
    cppImprovement: C === null ? null : cppImprovement(C, B),
    mediaSavings: mediaSavings(P, B, S),
    hitRate: hitRate(W, A),
    // Economic return
    additionalContribution: additionalContribution(icy, M),
    netCreativeValue: netCreativeValue(icy, M, K),
    roi: investmentROI(icy, M, K),
    grossMultiple: grossMultiple(icy, M, K),
    fullyLoadedCpp: fullyLoadedCpp(S, K, P),
    // Break-even
    breakEvenIcy: breakEvenIcy(K, M),
    breakEvenCpp: breakEvenCpp(S, B, K, M),
    breakEvenSpend: breakEvenSpend(K, M, C, B),
    maxBreakEvenBudget: maxBreakEvenBudget(icy, M),
    dailyContribution: daily,
    paybackDays: paybackDays(K, daily),
    errors,
    notes,
  };
  r.valid = icy !== null;
  r.hasMargin = M !== null;
  r.hasCost = K !== null;
  r.direction = icy === null ? null : icy > 0 ? 'positive' : icy < 0 ? 'negative' : 'neutral';
  r.breakEvenCppImprovement = r.breakEvenCpp === null || B === null ? null : 1 - r.breakEvenCpp / B;
  r.canRecoverThroughEfficiency = M !== null && M > 0 && C !== null && B !== null ? C < B : null;
  return r;
}

/**
 * Hypothetical scenario: what would a proposed investment need?
 * @param {object} s  productionCost, spend, benchmarkCpp, expectedCpp, marginPerPurchase
 */
export function simulateInvestment(s = {}) {
  const r = calculate({
    productionCost: s.productionCost,
    spend: s.spend,
    benchmarkCpp: s.benchmarkCpp,
    creativeCpp: s.expectedCpp,
    marginPerPurchase: s.marginPerPurchase,
    inputMode: 'cpp',
    marginMode: 'dollars',
  });
  return {
    ...r,
    hypothetical: true,
    requiredCpp: r.breakEvenCpp,
    requiredImprovement: r.breakEvenCppImprovement,
    requiredIcy: r.breakEvenIcy,
  };
}

/**
 * Compare up to three creative investments against a shared benchmark and margin.
 * @param {object[]} items  per-investment inputs (name, productionCost, adsProduced, winners, spend, creativeCpp | purchases, novelty)
 * @param {object} shared  { benchmarkCpp, marginPerPurchase, inputMode }
 */
export function compareInvestments(items, shared = {}) {
  const results = items.slice(0, 3).map((it, i) =>
    ({
      name: (it.name && String(it.name).trim()) || `Shoot ${String.fromCharCode(65 + i)}`,
      ...calculate({ ...it, benchmarkCpp: shared.benchmarkCpp, marginPerPurchase: shared.marginPerPurchase, marginMode: 'dollars', inputMode: shared.inputMode }),
    }));
  const pick = (key, dir = 1) => {
    const vals = results.map((r, i) => [r[key], i]).filter(([v]) => isNum(v));
    if (vals.length < 2) return null;
    vals.sort((a, b) => dir * (b[0] - a[0]));
    if (vals[0][0] === vals[1][0]) return null; // tie: no single leader
    return vals[0][1];
  };
  const out = {
    items: results,
    valid: results.length >= 2 && results.every((r) => r.valid),
    highestHitRate: pick('hitRate'),
    lowestHitRate: pick('hitRate', -1),
    highestIcy: pick('icy'),
    highestNetValue: pick('netCreativeValue'),
    highestRoi: pick('roi'),
    lowestRoi: pick('roi', -1),
  };
  out.hitRateParadox = out.highestHitRate !== null && out.highestRoi !== null && out.highestHitRate !== out.highestRoi;
  out.highestHitRateHasLowestReturn = out.hitRateParadox && out.highestHitRate === out.lowestRoi;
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

/** Count: whole numbers, or one decimal under 10. Pass decimals to fix precision. */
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
  if (a >= 1e6) return sign + '$' + nf(0, 2).format(a / 1e6) + 'M';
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

/** Fraction → percent with up to one decimal: 0.4 → "40%", 1/30 → "3.3%". */
export function formatPercent(frac, { signed = false, decimals = 1 } = {}) {
  if (!isNum(frac)) return '—';
  const r = roundTo(frac * 100, decimals);
  const body = nf(0, decimals).format(Math.abs(r)) + '%';
  if (r < 0) return MINUS + body;
  return signed && r > 0 ? '+' + body : body;
}

/** Multiple with up to two decimals: 5 → "5×", 25.6667 → "25.67×". */
export function formatMultiple(x) {
  if (!isNum(x)) return '—';
  const r = roundTo(x, 2);
  const body = nf(0, 2).format(Math.abs(r)) + '×';
  return r < 0 ? MINUS + body : body;
}

/** Days: whole days, or one decimal under 10. */
export function formatDays(x) {
  if (!isNum(x)) return '—';
  const s = formatNumber(x);
  return `${s} ${s === '1' ? 'day' : 'days'}`;
}

/* ------------------------------------------------------------------ */
/* Deterministic written analysis                                      */
/* ------------------------------------------------------------------ */

const plural = (n, one, many) => (roundTo(Math.abs(n), 0) === 1 ? one : many);
const NEAR_BREAK_EVEN = 0.2; // within ±20% ROI is described as "close to break-even"
const LOW_HIT_RATE = 0.1;
const HIGH_HIT_RATE = 0.3;

/** Plain-language analysis of one creative investment. Returns paragraphs. */
export function describeInvestment(r) {
  if (!r || !r.valid) return ['Enter media spend, a benchmark cost per purchase and the new creatives’ cost per purchase (or purchases) to see the analysis.'];
  if (r.spend === 0) return ['With zero media spend there is nothing to measure yet: expected and actual purchases are both zero.'];

  const out = [];
  const S = formatMoney(r.spend);
  const subject = r.hasCost && r.productionCost > 0 ? `Your ${formatMoney(r.productionCost)} creative investment` : 'Your new creative';
  const n = formatNumber(Math.abs(r.icy));

  if (r.direction === 'positive') {
    out.push(`${subject} generated ${n} ${plural(r.icy, 'purchase', 'purchases')} above benchmark expectations across ${S} in media spend.`);
  } else if (r.direction === 'negative') {
    out.push(`${subject} generated ${n} fewer ${plural(r.icy, 'purchase', 'purchases')} than benchmark expectations across ${S} in media spend. Its cost per purchase of ${formatMoney(r.creativeCpp)} was above your ${formatMoney(r.benchmarkCpp)} benchmark, so its Incremental Creative Yield is negative.`);
  } else {
    out.push(`${subject} performed exactly at your ${formatMoney(r.benchmarkCpp)} cost per purchase benchmark across ${S} in media spend. Its Incremental Creative Yield is zero.`);
  }

  if (!r.hasMargin) {
    let p = 'Add a contribution margin to estimate additional contribution, net creative value and investment return.';
    if (r.cppImprovement !== null && r.direction !== 'neutral') {
      p += ` Without it, the analysis is limited to media efficiency: a ${formatPercent(Math.abs(r.cppImprovement))} ${r.cppImprovement >= 0 ? 'reduction' : 'increase'} in cost per purchase and ${formatMoney(Math.abs(r.mediaSavings))} in benchmark-equivalent media ${r.mediaSavings >= 0 ? 'savings' : 'overspend'}.`;
    }
    out.push(p);
    return out;
  }

  const M = formatMoney(r.margin);
  if (!r.hasCost) {
    out.push(`At a contribution margin of ${M} per purchase, this represents ${formatMoney(r.additionalContribution)} in additional contribution margin relative to benchmark. Add a production cost to estimate net creative value and investment return.`);
    return out;
  }

  if (r.additionalContribution >= 0) {
    out.push(`At a contribution margin of ${M} per purchase, this represents ${formatMoney(r.additionalContribution)} in additional contribution margin and ${formatMoney(r.netCreativeValue)} in estimated net creative value.`);
  } else {
    out.push(`At a contribution margin of ${M} per purchase, this represents an estimated ${formatMoney(Math.abs(r.additionalContribution))} contribution shortfall relative to benchmark, and ${formatMoney(r.netCreativeValue)} in net creative value after production costs.`);
  }

  if (r.roi !== null) {
    let p;
    const hr = r.hitRate;
    if (Math.abs(r.roi) <= NEAR_BREAK_EVEN) {
      p = `Your creative investment is close to break-even, with an estimated ${formatPercent(r.roi)} return.`;
    } else if (r.roi > 0) {
      p = `Your creative investment generated a ${formatPercent(r.roi)} estimated return.`;
      if (hr !== null && hr <= LOW_HIT_RATE) p += ` Despite a creative hit rate of just ${formatPercent(hr)}, the shoot generated substantial benchmark-relative economic value.`;
    } else {
      p = `Your creative investment has not recovered its production cost, with an estimated ${formatPercent(r.roi)} return.`;
    }
    if (hr !== null && hr >= HIGH_HIT_RATE && r.roi <= NEAR_BREAK_EVEN) {
      p += ` A hit rate of ${formatPercent(hr)} did not translate into a comparable economic return: hit rate counts how many ads cleared the bar, not how much each one contributed.`;
    }
    out.push(p);
  }

  if (r.breakEvenSpend !== null && r.productionCost > 0) {
    if (r.spend >= r.breakEvenSpend) {
      out.push(`At your observed cost per purchase of ${formatMoney(r.creativeCpp)}, approximately ${formatMoney(r.breakEvenSpend)} in media spend was required to recover production costs.`);
    } else {
      out.push(`At your observed cost per purchase of ${formatMoney(r.creativeCpp)}, approximately ${formatMoney(r.breakEvenSpend)} in media spend would be required to recover production costs, ${formatMoney(r.breakEvenSpend - r.spend)} more than spent so far, if that efficiency holds.`);
    }
  } else if (r.canRecoverThroughEfficiency === false && r.productionCost > 0) {
    out.push(`At your observed cost per purchase of ${formatMoney(r.creativeCpp)}, the creative is not beating your ${formatMoney(r.benchmarkCpp)} benchmark, so it cannot recover its production costs through the currently observed efficiency advantage. To break even at ${S} of spend it would need to reach ${formatMoney(r.breakEvenCpp)} per purchase.`);
  }

  if (r.paybackDays !== null && r.productionCost > 0) {
    out.push(`At its average daily contribution over ${formatDays(r.days)}, the estimated payback period is ${formatDays(r.paybackDays)}, assuming constant daily contribution.`);
  }
  return out;
}

/** Plain-language summary of a hypothetical scenario. */
export function describeScenario(s) {
  if (!s || s.requiredCpp === null) {
    return ['Enter a production budget, media spend, benchmark and a contribution margin above $0 to see what the investment would need.'];
  }
  const out = [];
  out.push(`To justify a ${formatMoney(s.productionCost)} creative investment at ${formatMoney(s.spend)} in media spend, the new creative would need to reach ${formatMoney(s.requiredCpp)} per purchase or better: a ${formatPercent(s.requiredImprovement)} improvement on your ${formatMoney(s.benchmarkCpp)} benchmark, or ${formatNumber(s.requiredIcy)} purchases above expectations.`);
  if (s.valid && s.roi !== null) {
    const beats = s.creativeCpp <= s.requiredCpp;
    out.push(`At a hypothetical ${formatMoney(s.creativeCpp)} per purchase, it would ${beats ? 'clear' : 'fall short of'} that bar, with ${formatSignedNumber(s.icy)} purchases of yield, ${formatMoney(s.netCreativeValue)} in net creative value and a ${formatPercent(s.roi)} estimated return.`);
  }
  return out;
}

/** Plain-language analysis of a multi-investment comparison. */
export function describeComparison(cmp) {
  if (!cmp || !cmp.valid) return ['Enter spend and cost per purchase (or purchases) for every shoot to compare them.'];
  const it = cmp.items;
  const out = [];
  const hasRoi = it.every((r) => r.roi !== null);
  const hasHr = it.every((r) => r.hitRate !== null);

  if (hasHr && hasRoi && cmp.hitRateParadox) {
    const h = it[cmp.highestHitRate], w = it[cmp.highestRoi];
    out.push(`${h.name} has the highest hit rate (${formatPercent(h.hitRate)}) but ${cmp.highestHitRateHasLowestReturn ? 'the lowest' : 'not the highest'} estimated return (${formatPercent(h.roi)}). ${w.name}, with a hit rate of ${formatPercent(w.hitRate)}, generated ${formatSignedNumber(w.icy)} purchases of yield and an estimated ${formatPercent(w.roi)} return.`);
    out.push(`Hit rate counts how many ads cleared the bar. It does not measure how much spend each winner could absorb or how far it beat the benchmark. ${w.name}’s ads carried ${formatMoney(w.spend)} of spend at ${formatMoney(w.creativeCpp)} per purchase, against ${formatMoney(h.spend)} at ${formatMoney(h.creativeCpp)} for ${h.name}.`);
  } else if (hasHr && hasRoi && cmp.highestHitRate !== null) {
    const h = it[cmp.highestHitRate];
    out.push(`Here the highest hit rate also produced the highest estimated return: ${h.name} at ${formatPercent(h.hitRate)} and ${formatPercent(h.roi)}. That alignment is not guaranteed; ICY measures the magnitude of each win rather than the count.`);
  } else if (cmp.highestIcy !== null) {
    const w = it[cmp.highestIcy];
    out.push(`${w.name} generated the most benchmark-relative yield: ${formatSignedNumber(w.icy)} purchases.`);
  }
  if (!hasRoi) out.push('Add a contribution margin and production cost for each shoot to compare investment return.');
  return out;
}

/** Plain-text summary for the clipboard. */
export function resultsToText(r, { scenario = null, comparison = null } = {}) {
  const L = ['Incremental Creative Yield (ICY)'];
  if (r?.projectName) L.push(r.projectName);
  L.push('');
  if (r && r.valid) {
    const P = r.purchasesEstimated ? 'Estimated actual purchases' : 'Actual purchases';
    L.push(
      'INPUTS',
      `Creative production cost: ${formatMoney(r.productionCost)}`,
      `Media spend: ${formatMoney(r.spend)}`,
      `Benchmark cost per purchase: ${formatMoney(r.benchmarkCpp)}`,
      `Actual cost per purchase: ${formatMoney(r.creativeCpp)}`,
      `Contribution margin per purchase: ${formatMoney(r.margin)}`,
    );
    if (r.novelty) L.push(`Novelty classification: ${r.novelty}`);
    L.push(
      '',
      'CREATIVE PERFORMANCE',
      `Incremental Creative Yield: ${formatSignedNumber(r.icy)} purchases`,
      `Expected purchases: ${formatNumber(r.expectedPurchases)}`,
      `${P}: ${formatNumber(r.actualPurchases)}`,
      `Relative creative yield: ${formatPercent(r.relativeYield, { signed: true })}`,
      `Cost per purchase improvement: ${formatPercent(r.cppImprovement)}`,
      `Benchmark-equivalent media savings: ${formatMoney(r.mediaSavings)}`,
      `Creative hit rate: ${formatPercent(r.hitRate)}`,
      '',
      'ECONOMIC RETURN (estimated)',
      `Creative investment ROI: ${formatPercent(r.roi)}`,
      `Net creative value: ${formatMoney(r.netCreativeValue)}`,
      `Additional contribution margin: ${formatMoney(r.additionalContribution)}`,
      `Gross investment multiple: ${formatMultiple(r.grossMultiple)}`,
      `Fully loaded cost per purchase: ${formatMoney(r.fullyLoadedCpp)}`,
      '',
      'BREAK-EVEN REQUIREMENTS',
      `Required media spend: ${formatMoney(r.breakEvenSpend)}`,
      `Required cost per purchase: ${formatMoney(r.breakEvenCpp)}`,
      `Additional purchases required: ${formatNumber(r.breakEvenIcy)}`,
      `Estimated payback period: ${formatDays(r.paybackDays)}`,
      `Maximum break-even production budget: ${formatMoney(r.maxBreakEvenBudget)}`,
      '',
      ...describeInvestment(r),
    );
  } else {
    L.push(...describeInvestment(r));
  }
  if (scenario) {
    L.push('', 'SCENARIO (hypothetical)', ...describeScenario(scenario));
  }
  if (comparison) {
    const it = comparison.items;
    const row = (label, f) => `${label}: ${it.map((x) => `${x.name} ${f(x)}`).join(' | ')}`;
    L.push(
      '',
      'COMPARISON',
      row('Production cost', (x) => formatMoney(x.productionCost)),
      row('Hit rate', (x) => formatPercent(x.hitRate)),
      row('Media spend', (x) => formatMoney(x.spend)),
      row('Actual CPP', (x) => formatMoney(x.creativeCpp)),
      row('ICY', (x) => formatSignedNumber(x.icy)),
      row('Net creative value', (x) => formatMoney(x.netCreativeValue)),
      row('Investment ROI', (x) => formatPercent(x.roi)),
      '',
      ...describeComparison(comparison),
    );
  }
  L.push('', 'Benchmark-relative estimates, not audited or causally measured profit.', 'https://lorenzen.ai/tools/icy/');
  return L.join('\n');
}
