/*
 * Incremental Creative Yield (ICY) — embeddable calculator component.
 *
 * Usage:
 *   <link rel="stylesheet" href="https://lorenzen.ai/tools/icy/icy.css">
 *   <div id="icy"></div>
 *   <script type="module">
 *     import { mountICY } from 'https://lorenzen.ai/tools/icy/icy-calculator.js';
 *     mountICY(document.getElementById('icy'));
 *   </script>
 *
 * All math lives in icy-core.js. This file only reads inputs, renders
 * results and draws the SVG charts. Nothing is stored or sent anywhere.
 */
import {
  parseInput, calculate, simulateInvestment, compareInvestments,
  netValueAtSpend, roiAtSpend, breakEvenCpp,
  formatNumber, formatSignedNumber, formatMoney, formatMoneyCompact,
  formatPercent, formatMultiple, formatDays,
  describeInvestment, describeScenario, describeComparison, resultsToText,
} from './icy-core.js';

export const DEFAULTS = Object.freeze({
  projectName: '',
  productionCost: 20000,
  adsProduced: 30,
  winners: 1,
  novelty: '',
  spend: 500000,
  benchmarkCpp: 50,
  creativeCpp: 40,
  purchases: null,
  aov: null,
  marginPerPurchase: 40,
  marginPercent: null,
  days: 90,
});

export const SCENARIO_DEFAULTS = Object.freeze({
  productionCost: 50000,
  spend: 1000000,
  expectedCpp: 45,
  marginPerPurchase: 40,
  benchmarkCpp: 50,
});

export const SHOOT_DEFAULTS = Object.freeze([
  { name: 'Shoot A', productionCost: 20000, adsProduced: 30, winners: 9, spend: 100000, creativeCpp: 45, novelty: '' },
  { name: 'Shoot B', productionCost: 20000, adsProduced: 30, winners: 3, spend: 250000, creativeCpp: 35, novelty: '' },
  { name: 'Shoot C', productionCost: 20000, adsProduced: 30, winners: 1, spend: 500000, creativeCpp: 30, novelty: '' },
]);

let instanceCount = 0;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const signOf = (v) => (!isNum(v) ? '' : v > 0 ? 'pos' : v < 0 ? 'neg' : '');
const fmtField = (v, max = 2) => (isNum(v) ? new Intl.NumberFormat('en-US', { maximumFractionDigits: max }).format(v) : '');
const NOVELTY = { N1: 'N1 Normative', N2: 'N2 Notable', N3: 'N3 Nonconforming' };

/* ------------------------------------------------------------------ */
/* Field definitions                                                   */
/* ------------------------------------------------------------------ */

const FIELDS = {
  projectName: { label: 'Creative project name', kind: 'text', optional: true, tip: 'A label for this shoot or batch. It appears in your copied and printed results only.' },
  productionCost: { label: 'Total creative production cost', kind: 'money', tip: 'Everything spent to make the creative: crew, talent, studio, editing, agency fees. Return and break-even metrics need it.' },
  adsProduced: { label: 'Ads produced', kind: 'count', optional: true, tip: 'How many ads the shoot or batch produced, including those that did not perform. Used only for hit rate.' },
  winners: { label: 'Winning ads', kind: 'count', optional: true, tip: 'How many of those ads you count as winners by your own threshold. Hit rate is context, not a verdict.' },
  novelty: { label: 'Novelty classification', kind: 'select', optional: true, tip: 'Structured Novelty Search tier. A label for your own analysis; it does not change the math.' },
  spend: { label: 'Total media spend', kind: 'money', tip: 'Media spend across all the new creatives from this investment, including ads that underperformed.' },
  benchmarkCpp: { label: 'Benchmark cost per purchase', kind: 'money', tip: 'Your existing account cost per purchase for a comparable period, audience, attribution setting and purchase definition. ICY is measured against it.' },
  creativeCpp: { label: 'Actual cost per purchase', kind: 'money', pmode: 'cpp', tip: 'The new creatives’ blended cost per purchase. Purchases are then estimated as spend ÷ cost per purchase.' },
  purchases: { label: 'Actual purchases', kind: 'count', pmode: 'purchases', tip: 'Purchases attributed to the new creatives. Preferred when you have it.' },
  aov: { label: 'Average order value', kind: 'money', optional: true, tip: 'Average revenue per purchase. Needed only when you enter margin as a percentage.' },
  marginPerPurchase: { label: 'Contribution margin per purchase', kind: 'money', optional: true, mmode: 'dollars', tip: 'Profit per purchase before advertising: revenue minus product, fulfillment, payment and other variable costs.' },
  marginPercent: { label: 'Contribution margin', kind: 'percent', optional: true, mmode: 'percent', tip: 'Contribution margin before advertising costs, as a percentage of average order value.' },
  days: { label: 'Days active', kind: 'days', optional: true, tip: 'How long the new creatives have been running. Enables the payback estimate.' },
};

/* ------------------------------------------------------------------ */
/* Chart helpers                                                       */
/* ------------------------------------------------------------------ */

function niceDomain(min, max, count = 5) {
  if (min === max) { max = min === 0 ? 1 : min + Math.abs(min); }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const lo = Math.floor(min / step + 1e-9) * step;
  const hi = Math.ceil(max / step - 1e-9) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step * 1e-9; v += step) ticks.push(Number(v.toPrecision(12)));
  return { min: lo, max: hi, ticks };
}

function niceCeil(x) {
  if (!(x > 0)) return 1;
  const mag = 10 ** Math.floor(Math.log10(x));
  return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => s * mag >= x - 1e-9) * mag;
}

const svgOpen = (w, h, label) =>
  `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}" xmlns="http://www.w3.org/2000/svg">`;

function emptyChart(w, h, msg) {
  return `${svgOpen(w, h, msg)}<rect class="icy-c-frame" x="0.5" y="0.5" width="${w - 1}" height="${h - 1}"/><text class="icy-c-muted" x="${w / 2}" y="${h / 2}" text-anchor="middle">${esc(msg)}</text></svg>`;
}

/** Diverging ROI colour: red (loss) → neutral (break-even) → green (return). */
const RGB = { neg: [161, 61, 48], mid: [236, 234, 228], pos: [47, 106, 74] };
function roiColor(roi) {
  if (!isNum(roi)) return '#e4e1d9';
  const t = roi < 0 ? Math.min(1, -roi) : Math.min(1, Math.log1p(roi) / Math.log1p(5));
  const to = roi < 0 ? RGB.neg : RGB.pos;
  const c = RGB.mid.map((m, i) => Math.round(m + (to[i] - m) * t));
  return `rgb(${c.join(',')})`;
}

/** Expected vs. actual purchases. */
function chartExpectedActual(w, r) {
  const h = 128;
  if (!r.valid) return emptyChart(w, h, 'Enter valid inputs to draw this chart');
  if (r.spend === 0) return emptyChart(w, h, 'No spend yet');
  const E = r.expectedPurchases, P = r.actualPurchases;
  const right = 70, plotW = Math.max(60, w - right);
  const x = (v) => (v / Math.max(E, P, 1)) * plotW;
  const pos = P >= E;
  const label = `Bar chart. Expected purchases at the ${formatMoney(r.benchmarkCpp)} benchmark: ${formatNumber(E)}. ${r.purchasesEstimated ? 'Estimated actual' : 'Actual'} purchases: ${formatNumber(P)}. Incremental Creative Yield: ${formatSignedNumber(r.icy)}.`;
  let s = svgOpen(w, h, label);
  s += `<defs><pattern id="icy-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" class="icy-c-negtint"/><line x1="0" y1="0" x2="0" y2="6" class="icy-c-hatch"/></pattern></defs>`;
  s += `<text class="icy-c-label" x="0" y="13">Expected at benchmark</text>`;
  s += `<rect class="icy-c-expected" x="0" y="20" width="${x(E)}" height="22"/>`;
  s += `<text class="icy-c-value" x="${x(E) + 8}" y="36">${formatNumber(E)}</text>`;
  s += `<text class="icy-c-label" x="0" y="70">${r.purchasesEstimated ? 'Estimated actual' : 'Actual'}</text>`;
  s += `<text class="icy-c-label icy-c-${pos ? 'pos' : 'neg'}" x="${plotW}" y="70" text-anchor="end">${esc(formatSignedNumber(r.icy) + ' ICY')}</text>`;
  if (pos) {
    s += `<rect class="icy-c-ink" x="0" y="77" width="${x(E)}" height="22"/>`;
    s += `<rect class="icy-c-posfill" x="${x(E)}" y="77" width="${x(P) - x(E)}" height="22"/>`;
  } else {
    s += `<rect class="icy-c-ink" x="0" y="77" width="${x(P)}" height="22"/>`;
    s += `<rect fill="url(#icy-hatch)" class="icy-c-negline" x="${x(P)}" y="77.5" width="${Math.max(0, x(E) - x(P))}" height="21"/>`;
  }
  s += `<text class="icy-c-value" x="${Math.max(x(P), x(E)) + 8}" y="93">${formatNumber(P)}</text>`;
  s += `<line class="icy-c-ref" x1="${x(E)}" x2="${x(E)}" y1="16" y2="106"/>`;
  s += `<text class="icy-c-muted" x="${x(E)}" y="122" text-anchor="${x(E) > w / 2 ? 'end' : 'start'}">${w < 480 ? 'Benchmark' : `Benchmark expectation · ${formatMoney(r.benchmarkCpp)} per purchase`}</text>`;
  return s + '</svg>';
}

/** Net creative value as media spend increases (constant efficiency). */
function chartPayback(w, r) {
  const h = w < 520 ? 260 : 320;
  if (!r.valid || !r.hasMargin || !r.hasCost || !isNum(r.creativeCpp)) {
    return { svg: emptyChart(w, h, !r.valid ? 'Enter valid inputs to draw this chart' : 'Add production cost and contribution margin to draw the payback line') };
  }
  const { creativeCpp: C, benchmarkCpp: B, margin: M, productionCost: K, spend: S } = r;
  const be = r.breakEvenSpend;
  const xMax = niceCeil(Math.max(S, be ?? 0, 1) * 1.4);
  const f = (x) => netValueAtSpend(x, C, B, M, K);
  const vals = [f(0), f(xMax), f(S)];
  const yd = niceDomain(Math.min(0, ...vals), Math.max(0, ...vals), 5);
  const m = { l: 66, r: 20, t: 30, b: 40 };
  const pw = w - m.l - m.r, ph = h - m.t - m.b;
  const sx = (v) => m.l + (v / xMax) * pw;
  const sy = (v) => m.t + ((yd.max - v) / (yd.max - yd.min)) * ph;
  const xd = niceDomain(0, xMax, w < 520 ? 3 : 5);

  const label = `Line chart of estimated net creative value against media spend, holding cost per purchase at ${formatMoney(C)} against a ${formatMoney(B)} benchmark. It starts at ${formatMoney(-K)} and ${be !== null ? `crosses break-even at ${formatMoney(be)} of spend` : 'never reaches break-even at this cost per purchase'}. At current spend of ${formatMoney(S)}, net creative value is ${formatMoney(r.netCreativeValue)}.`;
  let s = svgOpen(w, h, label);
  for (const t of yd.ticks) {
    if (t !== 0) s += `<line class="icy-c-grid" x1="${m.l}" x2="${m.l + pw}" y1="${sy(t)}" y2="${sy(t)}"/>`;
    s += `<text class="icy-c-tick" x="${m.l - 8}" y="${sy(t) + 4}" text-anchor="end">${formatMoneyCompact(t)}</text>`;
  }
  for (const t of xd.ticks) {
    if (t > xMax + 1e-9) continue;
    s += `<line class="icy-c-grid" x1="${sx(t)}" x2="${sx(t)}" y1="${m.t}" y2="${m.t + ph}"/>`;
    s += `<text class="icy-c-tick" x="${sx(t)}" y="${m.t + ph + 18}" text-anchor="middle">${formatMoneyCompact(t)}</text>`;
  }
  s += `<text class="icy-c-muted" x="${m.l + pw}" y="${h - 4}" text-anchor="end">Media spend →</text>`;
  s += `<text class="icy-c-muted" x="${m.l - 58}" y="12">Net creative value</text>`;
  s += `<rect class="icy-c-frame" x="${m.l}" y="${m.t}" width="${pw}" height="${ph}"/>`;

  // Tint the loss and gain regions between the line and zero.
  const cross = be !== null && be < xMax ? be : null;
  if (cross !== null) {
    s += `<polygon class="icy-c-negtint" points="${sx(0)},${sy(0)} ${sx(0)},${sy(f(0))} ${sx(cross)},${sy(0)}"/>`;
    s += `<polygon class="icy-c-postint" points="${sx(cross)},${sy(0)} ${sx(xMax)},${sy(f(xMax))} ${sx(xMax)},${sy(0)}"/>`;
  } else {
    s += `<polygon class="icy-c-${f(xMax) >= 0 ? 'postint' : 'negtint'}" points="${sx(0)},${sy(0)} ${sx(0)},${sy(f(0))} ${sx(xMax)},${sy(f(xMax))} ${sx(xMax)},${sy(0)}"/>`;
  }
  s += `<line class="icy-c-zero" x1="${m.l}" x2="${m.l + pw}" y1="${sy(0)}" y2="${sy(0)}"/>`;
  s += `<line class="icy-c-line" x1="${sx(0)}" y1="${sy(f(0))}" x2="${sx(xMax)}" y2="${sy(f(xMax))}"/>`;

  if (cross !== null) {
    s += `<line class="icy-c-ref" x1="${sx(cross)}" x2="${sx(cross)}" y1="${m.t}" y2="${m.t + ph}"/>`;
    s += `<rect class="icy-c-bemark" x="${sx(cross) - 5}" y="${sy(0) - 5}" width="10" height="10" transform="rotate(45 ${sx(cross)} ${sy(0)})"/>`;
    const right = sx(cross) < m.l + pw * 0.7;
    s += `<text class="icy-c-label icy-c-halo" x="${sx(cross) + (right ? 10 : -10)}" y="${sy(0) + 20}" text-anchor="${right ? 'start' : 'end'}">Break-even · ${formatMoneyCompact(cross)}</text>`;
  } else if (be === null) {
    s += `<text class="icy-c-label icy-c-neg icy-c-halo" x="${m.l + pw - 8}" y="${m.t + 16}" text-anchor="end">No break-even at ${formatMoney(C)} per purchase</text>`;
  }
  const cx = sx(S), cy = sy(r.netCreativeValue);
  s += `<circle class="icy-c-dot icy-c-${signOf(r.netCreativeValue) || 'ink'}dot" cx="${cx}" cy="${cy}" r="6"/>`;
  const leftSide = cx > m.l + pw * 0.6;
  const ty = r.netCreativeValue >= 0 ? cy - 12 : cy + 22;
  s += `<text class="icy-c-label icy-c-halo" x="${leftSide ? cx - 10 : cx + 10}" y="${Math.max(m.t + 12, Math.min(m.t + ph - 6, ty))}" text-anchor="${leftSide ? 'end' : 'start'}">Current · ${formatMoneyCompact(S)} → ${formatMoney(r.netCreativeValue)}</text>`;
  s += `<line class="icy-c-cross" x1="0" x2="0" y1="${m.t}" y2="${m.t + ph}" visibility="hidden"/>`;
  s += `<rect class="icy-c-hit" x="${m.l}" y="${m.t}" width="${pw}" height="${ph}"/>`;
  s += '</svg>';
  return { svg: s, hover: { m, pw, ph, xMax, sy, f } };
}

/** Waterfall: additional contribution → production cost → net creative value. */
function chartWaterfall(w, r) {
  const h = 280;
  if (!r.valid || !r.hasMargin || !r.hasCost) return emptyChart(w, h, 'Add production cost and contribution margin');
  const add = r.additionalContribution, K = r.productionCost, net = r.netCreativeValue;
  const yd = niceDomain(Math.min(0, add, net), Math.max(0, add, net), 4);
  const m = { l: 62, r: 10, t: 22, b: 52 };
  const pw = w - m.l - m.r, ph = h - m.t - m.b;
  const sy = (v) => m.t + ((yd.max - v) / (yd.max - yd.min)) * ph;
  const slot = pw / 3, bw = Math.min(110, slot * 0.58);
  const bx = (i) => m.l + slot * i + (slot - bw) / 2;
  const label = `Waterfall chart. Additional contribution margin ${formatMoney(add)}, less production cost ${formatMoney(K)}, equals net creative value ${formatMoney(net)}.`;
  let s = svgOpen(w, h, label);
  for (const t of yd.ticks) {
    if (t !== 0) s += `<line class="icy-c-grid" x1="${m.l}" x2="${m.l + pw}" y1="${sy(t)}" y2="${sy(t)}"/>`;
    s += `<text class="icy-c-tick" x="${m.l - 8}" y="${sy(t) + 4}" text-anchor="end">${formatMoneyCompact(t)}</text>`;
  }
  const bars = [
    { from: 0, to: add, cls: add >= 0 ? 'icy-c-posfill' : 'icy-c-negfill', label: ['Additional', 'contribution'], value: formatMoney(add, { signed: true }) },
    { from: add, to: add - K, cls: 'icy-c-negfill', label: ['Production', 'cost'], value: formatMoney(-K) },
    { from: 0, to: net, cls: net >= 0 ? 'icy-c-ink' : 'icy-c-negfill', label: ['Net creative', 'value'], value: formatMoney(net), total: true },
  ];
  bars.forEach((b, i) => {
    const y0 = sy(Math.max(b.from, b.to)), y1 = sy(Math.min(b.from, b.to));
    s += `<rect class="${b.cls}" x="${bx(i)}" y="${y0}" width="${bw}" height="${Math.max(1, y1 - y0)}"/>`;
    const up = b.to >= b.from;
    const vy = up ? y0 - 7 : y1 + 15;
    s += `<text class="icy-c-value${b.total ? ' icy-c-strong' : ''}" x="${bx(i) + bw / 2}" y="${vy}" text-anchor="middle">${esc(b.value)}</text>`;
    s += `<text class="icy-c-label" x="${bx(i) + bw / 2}" y="${h - 30}" text-anchor="middle">${b.label[0]}</text>`;
    s += `<text class="icy-c-label" x="${bx(i) + bw / 2}" y="${h - 15}" text-anchor="middle">${b.label[1]}</text>`;
    if (i < 2) s += `<line class="icy-c-ref" x1="${bx(i) + bw}" x2="${bx(i + 1)}" y1="${sy(b.to)}" y2="${sy(b.to)}"/>`;
  });
  s += `<line class="icy-c-zero" x1="${m.l}" x2="${m.l + pw}" y1="${sy(0)}" y2="${sy(0)}"/>`;
  return s + '</svg>';
}

/** Heatmap of investment ROI over media spend × cost per purchase. */
function chartHeatmap(w, r) {
  const h = w < 520 ? 300 : 340;
  if (!r.valid || !(r.margin > 0) || !(r.productionCost > 0) || !isNum(r.creativeCpp)) {
    return { svg: emptyChart(w, h, 'Add a production cost and contribution margin above $0') };
  }
  const { creativeCpp: C, benchmarkCpp: B, margin: M, productionCost: K, spend: S } = r;
  const xMax = niceCeil(Math.max(S, r.breakEvenSpend ?? 0, 1) * 2);
  const cpd = niceDomain(Math.min(C * 0.75, B * 0.6), Math.max(C * 1.15, B * 1.2), 5);
  const cLo = cpd.min, cHi = cpd.max;
  const cols = w < 520 ? 12 : 20, rows = 14;
  const m = { l: 56, r: 12, t: 12, b: 40 };
  const pw = w - m.l - m.r, ph = h - m.t - m.b;
  const sx = (v) => m.l + (v / xMax) * pw;
  const sy = (c) => m.t + ((cHi - c) / (cHi - cLo)) * ph;
  const cw = pw / cols, ch = ph / rows;
  const label = `Heatmap of estimated creative investment ROI by media spend (horizontal, $0 to ${formatMoney(xMax)}) and cost per purchase (vertical, ${formatMoney(cLo)} to ${formatMoney(cHi)}). Green cells show positive return, red cells negative. The break-even boundary rises from low cost per purchase at low spend toward the ${formatMoney(B)} benchmark at high spend. Your current position, ${formatMoney(S)} at ${formatMoney(C)} per purchase, has an estimated ROI of ${formatPercent(r.roi)}.`;
  let s = svgOpen(w, h, label);
  for (let j = 0; j < rows; j++) {
    const cpp = cHi - (j + 0.5) * ((cHi - cLo) / rows);
    for (let i = 0; i < cols; i++) {
      const spend = (i + 0.5) * (xMax / cols);
      s += `<rect x="${m.l + i * cw}" y="${m.t + j * ch}" width="${cw + 0.5}" height="${ch + 0.5}" fill="${roiColor(roiAtSpend(spend, cpp, B, M, K))}"/>`;
    }
  }
  s += `<line class="icy-c-ref" x1="${m.l}" x2="${m.l + pw}" y1="${sy(B)}" y2="${sy(B)}"/>`;
  s += `<text class="icy-c-muted icy-c-halo" x="${m.l + 6}" y="${sy(B) - 5}">Benchmark ${formatMoney(B)}</text>`;
  // Break-even boundary: CPP* = S / (S/B + K/M)
  const pts = [];
  for (let k = 1; k <= 80; k++) {
    const sp = (xMax * k) / 80;
    const c = breakEvenCpp(sp, B, K, M);
    if (c !== null && c >= cLo && c <= cHi) pts.push(`${sx(sp)},${sy(c)}`);
  }
  if (pts.length > 1) {
    s += `<polyline class="icy-c-boundary" points="${pts.join(' ')}"/>`;
    const [lx, ly] = pts[Math.floor(pts.length * 0.72)].split(',').map(Number);
    s += `<text class="icy-c-label icy-c-halo" x="${lx}" y="${ly + 18}" text-anchor="middle">Break-even</text>`;
  }
  for (const t of cpd.ticks) s += `<text class="icy-c-tick" x="${m.l - 8}" y="${sy(t) + 4}" text-anchor="end">${formatMoney(t)}</text>`;
  for (const t of niceDomain(0, xMax, w < 520 ? 3 : 5).ticks) {
    if (t <= xMax + 1e-9) s += `<text class="icy-c-tick" x="${sx(t)}" y="${m.t + ph + 18}" text-anchor="middle">${formatMoneyCompact(t)}</text>`;
  }
  s += `<text class="icy-c-muted" x="${m.l + pw}" y="${h - 4}" text-anchor="end">Media spend →</text>`;
  s += `<text class="icy-c-muted" x="${m.l}" y="${h - 4}">↑ Cost per purchase</text>`;
  s += `<rect class="icy-c-frame-ink" x="${m.l}" y="${m.t}" width="${pw}" height="${ph}"/>`;
  const cx = sx(S), cy = sy(C);
  s += `<line class="icy-c-cur" x1="${cx}" x2="${cx}" y1="${m.t}" y2="${m.t + ph}"/><line class="icy-c-cur" x1="${m.l}" x2="${m.l + pw}" y1="${cy}" y2="${cy}"/>`;
  s += `<circle class="icy-c-curdot" cx="${cx}" cy="${cy}" r="7"/>`;
  const right = cx < m.l + pw * 0.62;
  s += `<text class="icy-c-label icy-c-halo" x="${cx + (right ? 12 : -12)}" y="${cy - 10}" text-anchor="${right ? 'start' : 'end'}">You · ${formatPercent(r.roi)}</text>`;
  s += `<rect class="icy-c-hit" x="${m.l}" y="${m.t}" width="${pw}" height="${ph}"/>`;
  s += '</svg>';
  return { svg: s, hover: { m, pw, ph, xMax, cLo, cHi, B, M, K } };
}

/** Generic horizontal bars (comparison small multiples). */
function chartBars(w, { rows, fmt, label, winner, tag }) {
  const rowH = 24, gap = 18, top = 6, labW = 78, right = 78;
  const h = top + rows.length * (rowH + gap);
  const vals = rows.map((r) => r.value).filter(isNum);
  if (vals.length < rows.length) return emptyChart(w, h, 'Not enough data');
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
  const span = hi - lo || 1;
  const pw = Math.max(40, w - labW - right);
  const x = (v) => labW + ((v - lo) / span) * pw;
  let s = svgOpen(w, h, label);
  s += `<line class="icy-c-zero" x1="${x(0)}" x2="${x(0)}" y1="0" y2="${h - 6}"/>`;
  rows.forEach((r, i) => {
    const y = top + i * (rowH + gap);
    const x0 = Math.min(x(0), x(r.value)), bw = Math.abs(x(r.value) - x(0));
    const name = r.name.length > 11 ? r.name.slice(0, 10) + '…' : r.name;
    s += `<text class="icy-c-label" x="0" y="${y + rowH / 2 + 4}">${esc(name)}</text>`;
    s += `<rect class="${r.cls}" x="${x0}" y="${y}" width="${Math.max(bw, 1)}" height="${rowH}"/>`;
    const neg = r.value < 0;
    // Negative values: label on the empty side of the zero line, unless that side is the label column.
    const roomLeft = x0 - labW > 70;
    const vx = neg ? (roomLeft ? x0 - 6 : x(0) + 6) : x0 + bw + 6;
    s += `<text class="icy-c-value${neg ? ' icy-c-neg' : ''}" x="${vx}" y="${y + rowH / 2 + 4}" text-anchor="${neg && roomLeft ? 'end' : 'start'}">${esc(fmt(r.value))}</text>`;
    if (winner === i && tag) s += `<text class="icy-c-tag" x="${x(0) + 4}" y="${y + rowH + 11}">${esc(tag)}</text>`;
  });
  return s + '</svg>';
}

/* ------------------------------------------------------------------ */
/* Markup                                                              */
/* ------------------------------------------------------------------ */

function tipHtml(id, label, tip) {
  return `<span class="icy-info"><button type="button" class="icy-info-btn" aria-label="About ${esc(label)}" aria-describedby="${id}-tip">?</button><span class="icy-info-tip" role="tooltip" id="${id}-tip">${esc(tip)}</span></span>`;
}

function field(p, key, overrides = {}) {
  const base = key.includes('.') ? key.split('.').pop() : key;
  const f = { ...FIELDS[base], ...overrides };
  const id = `${p}-${key}`;
  const attrs = `${f.pmode ? ` data-pmode="${f.pmode}"` : ''}${f.mmode ? ` data-mmode="${f.mmode}"` : ''}`;
  const labelHtml = `<div class="icy-label-row"><label for="${id}">${esc(f.label)}${f.optional ? ' <span class="icy-opt">Optional</span>' : ''}</label>${f.tip ? tipHtml(id, f.label, f.tip) : ''}</div>`;
  let control;
  if (f.kind === 'select') {
    control = `<div class="icy-input icy-select"><select id="${id}" name="${key}"><option value="">Not classified</option>${Object.entries(NOVELTY).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div>`;
  } else if (f.kind === 'text') {
    control = `<div class="icy-input"><input id="${id}" name="${key}" type="text" autocomplete="off" maxlength="60" data-kind="text" placeholder="${esc(f.placeholder || 'e.g. Spring shoot')}"></div>`;
  } else {
    const prefix = f.kind === 'money' ? '<span class="icy-affix" aria-hidden="true">$</span>' : '';
    const suffix = f.kind === 'percent' ? '<span class="icy-affix icy-affix-r" aria-hidden="true">%</span>' : f.kind === 'days' ? '<span class="icy-affix icy-affix-r" aria-hidden="true">days</span>' : '';
    control = `<div class="icy-input">${prefix}<input id="${id}" name="${key}" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" data-kind="${f.kind}" aria-describedby="${id}-derived ${id}-err">${suffix}</div>`;
  }
  return `<div class="icy-field" data-field="${key}"${attrs}>${labelHtml}${control}<span class="icy-derived" id="${id}-derived" aria-live="polite"></span><span class="icy-err" id="${id}-err"></span></div>`;
}

const seg = (p, name, legend, options) => `<fieldset class="icy-mode"><legend>${legend}</legend><div class="icy-seg">${options.map(([v, l], i) => `<input type="radio" id="${p}-${name}-${v}" name="${p}-${name}" value="${v}"${i === 0 ? ' checked' : ''}><label for="${p}-${name}-${v}">${l}</label>`).join('')}</div></fieldset>`;

const metric = (key, label, formula) =>
  `<div class="icy-metric" data-metric="${key}"><div class="icy-m-label">${label}</div><div class="icy-m-value" data-v>—</div><div class="icy-m-note" data-n></div>${formula ? `<div class="icy-m-formula">${formula}</div>` : ''}</div>`;

const hero = (key, label, formula) =>
  `<div class="icy-hero" data-hero="${key}"><div class="icy-hero-label">${label}</div><div class="icy-hero-value" data-v>—</div><div class="icy-hero-unit" data-n></div><div class="icy-m-formula">${formula}</div></div>`;

function shootFieldset(p, i) {
  const pre = `s${i}.`;
  const letter = String.fromCharCode(65 + i);
  return `<fieldset class="icy-shoot" data-shoot="${i}">
    <legend><span data-shoot-title>Shoot ${letter}</span>${i === 2 ? '<button type="button" class="icy-link" data-act="remove-shoot">Remove</button>' : ''}</legend>
    ${field(p, `${pre}name`, { label: 'Name', kind: 'text', optional: false, tip: '', placeholder: `Shoot ${letter}` })}
    ${field(p, `${pre}productionCost`, { label: 'Production cost', tip: '' })}
    <div class="icy-pair">${field(p, `${pre}adsProduced`, { label: 'Ads produced', optional: false, tip: '' })}${field(p, `${pre}winners`, { label: 'Winners', optional: false, tip: '' })}</div>
    ${field(p, `${pre}spend`, { label: 'Media spend', tip: '' })}
    ${field(p, `${pre}creativeCpp`, { label: 'Actual cost per purchase', tip: '' })}
    ${field(p, `${pre}purchases`, { label: 'Actual purchases', tip: '' })}
    ${field(p, `${pre}novelty`, { label: 'Novelty', tip: '' })}
  </fieldset>`;
}

function simSlider(p, key, label, min, max, step) {
  const id = `${p}-sim.${key}`;
  return `<div class="icy-field icy-slider" data-field="sim.${key}">
    <div class="icy-label-row"><label for="${id}">${label}</label></div>
    <div class="icy-slider-row">
      <div class="icy-input"><span class="icy-affix" aria-hidden="true">$</span><input id="${id}" name="sim.${key}" type="text" inputmode="decimal" autocomplete="off" data-kind="money" aria-describedby="${id}-err"></div>
      <input type="range" id="${id}-range" data-range-for="sim.${key}" min="${min}" max="${max}" step="${step}" aria-label="${esc(label)}">
    </div>
    <span class="icy-err" id="${id}-err"></span>
  </div>`;
}

function template(p) {
  return `
<div class="icy-grid">
  <form class="icy-inputs" novalidate aria-labelledby="${p}-inputs-h">
    <div class="icy-sec"><span>01</span><h2 id="${p}-inputs-h">Inputs</h2></div>
    <div class="icy-group-h">Creative investment</div>
    ${field(p, 'projectName')}
    ${field(p, 'productionCost')}
    <div class="icy-pair">${field(p, 'adsProduced')}${field(p, 'winners')}</div>
    ${field(p, 'novelty')}
    <div class="icy-group-h">Media performance</div>
    ${field(p, 'spend')}
    ${field(p, 'benchmarkCpp')}
    ${seg(p, 'pmode', 'Enter new creative results as', [['cpp', 'Cost per purchase'], ['purchases', 'Purchases']])}
    ${field(p, 'creativeCpp')}
    ${field(p, 'purchases')}
    <div class="icy-group-h">Business economics</div>
    ${field(p, 'aov')}
    ${seg(p, 'mmode', 'Enter contribution margin as', [['dollars', '$ per purchase'], ['percent', '% of order value']])}
    ${field(p, 'marginPerPurchase')}
    ${field(p, 'marginPercent')}
    ${field(p, 'days')}
    <div class="icy-actions">
      <button type="button" class="icy-btn" data-act="reset">Reset</button>
      <button type="button" class="icy-btn" data-act="print">Print</button>
      <button type="button" class="icy-btn icy-btn-primary" data-act="copy">Copy results</button>
    </div>
    <div class="icy-status" role="status" aria-live="polite"></div>
    <p class="icy-privacy">Calculated in your browser. Inputs are never stored or sent.</p>
  </form>

  <section class="icy-results" aria-labelledby="${p}-results-h">
    <div class="icy-sec"><span>02</span><h2 id="${p}-results-h">Results</h2><span class="icy-sec-note" data-project></span></div>
    <div class="icy-heroes" aria-live="polite">
      ${hero('icy', 'Incremental Creative Yield', 'actual − expected purchases')}
      ${hero('netCreativeValue', 'Net creative value', 'extra margin − production cost')}
      ${hero('roi', 'Creative investment ROI', 'net creative value ÷ production cost')}
    </div>

    <section class="icy-group">
      <h3>Creative performance</h3>
      <div class="icy-chart icy-chart-ea" data-chart="ea"></div>
      <div class="icy-metrics">
        ${metric('expectedPurchases', 'Expected purchases', 'spend ÷ benchmark CPP')}
        ${metric('actualPurchases', 'Actual purchases', 'spend ÷ actual CPP')}
        ${metric('relativeYield', 'Relative creative yield', 'actual ÷ expected purchases − 1')}
        ${metric('cppImprovement', 'Cost per purchase improvement', '1 − actual CPP ÷ benchmark CPP')}
        ${metric('mediaSavings', 'Benchmark-equivalent media savings', 'actual purchases × benchmark CPP − spend')}
        ${metric('hitRate', 'Creative hit rate', 'winning ads ÷ ads produced · context only')}
      </div>
    </section>

    <section class="icy-group">
      <h3>Economic return <span>estimated</span></h3>
      <div class="icy-metrics">
        ${metric('additionalContribution', 'Additional contribution margin', 'ICY × margin per purchase')}
        ${metric('grossMultiple', 'Gross investment multiple', 'extra margin ÷ production cost')}
        ${metric('fullyLoadedCpp', 'Fully loaded cost per purchase', '(spend + production cost) ÷ purchases')}
      </div>
    </section>

    <section class="icy-group">
      <h3>Break-even requirements</h3>
      <div class="icy-metrics">
        ${metric('breakEvenSpend', 'Required media spend', 'spend at which extra margin covers production cost')}
        ${metric('breakEvenCpp', 'Required cost per purchase', 'CPP at which extra margin covers production cost')}
        ${metric('breakEvenIcy', 'Additional purchases required', 'production cost ÷ margin per purchase')}
        ${metric('paybackDays', 'Estimated payback period', 'production cost ÷ extra margin per day')}
        ${metric('maxBreakEvenBudget', 'Maximum break-even production budget', 'ICY × margin per purchase · not a recommendation')}
      </div>
    </section>

    <div class="icy-analysis">
      <div class="icy-analysis-label">Analysis</div>
      <div data-analysis></div>
    </div>
  </section>
</div>

<section class="icy-block" aria-labelledby="${p}-charts-h">
  <div class="icy-sec"><span>03</span><h2 id="${p}-charts-h">Creative investment economics</h2></div>
  <figure class="icy-figure">
    <figcaption><strong>Creative investment payback</strong><span>Estimated net creative value as media spend increases, starting from the production cost.</span></figcaption>
    <div class="icy-chart icy-chart-hover" data-chart="payback"><div class="icy-tip" hidden aria-hidden="true"></div></div>
    <p class="icy-caveat">Constant-efficiency scenario: assumes the observed cost per purchase holds at every level of spend. Real efficiency can deteriorate as spend scales.</p>
  </figure>
  <div class="icy-two">
    <figure class="icy-figure">
      <figcaption><strong>Creative economics waterfall</strong><span>How additional contribution margin becomes net creative value after production costs.</span></figcaption>
      <div class="icy-chart" data-chart="waterfall"></div>
    </figure>
    <figure class="icy-figure">
      <figcaption><strong>Efficiency and scale</strong><span>Estimated investment ROI for combinations of media spend and cost per purchase, at your production cost and margin. Hover for values.</span></figcaption>
      <div class="icy-chart icy-chart-hover" data-chart="heat"><div class="icy-tip" hidden aria-hidden="true"></div></div>
      <div class="icy-legend" aria-hidden="true">
        ${[-1, -0.5, 0, 1, 2.5, 5].map((v) => `<span><i style="background:${roiColor(v)}"></i>${v === 5 ? '+500%+' : v === -1 ? '≤ −100%' : formatPercent(v, { signed: true })}</span>`).join('')}
      </div>
    </figure>
  </div>
</section>

<section class="icy-block icy-sim" aria-labelledby="${p}-sim-h">
  <div class="icy-sec"><span>04</span><h2 id="${p}-sim-h">Investment simulator</h2><span class="icy-badge">Hypothetical · not observed performance</span></div>
  <p class="icy-block-intro">Evaluate a proposed creative investment before committing the budget. These inputs are separate from your observed results above.</p>
  <div class="icy-sim-grid">
    <div class="icy-sim-inputs">
      ${simSlider(p, 'productionCost', 'Creative production budget', 0, 250000, 1000)}
      ${simSlider(p, 'spend', 'Expected media spend', 0, 5000000, 10000)}
      ${simSlider(p, 'expectedCpp', 'Expected cost per purchase', 1, 150, 0.5)}
      ${simSlider(p, 'marginPerPurchase', 'Contribution margin per purchase', 0, 200, 1)}
      ${simSlider(p, 'benchmarkCpp', 'Benchmark cost per purchase', 1, 150, 0.5)}
    </div>
    <div class="icy-sim-out">
      <div class="icy-sim-req">
        <div class="icy-hero-label">Required cost per purchase</div>
        <div class="icy-sim-big" data-sim="requiredCpp">—</div>
        <div class="icy-hero-unit" data-sim="requiredNote"></div>
      </div>
      <div class="icy-metrics">
        ${metric('sim.requiredImprovement', 'Required CPP improvement', '1 − required CPP ÷ benchmark CPP')}
        ${metric('sim.requiredIcy', 'Additional purchases required', 'production cost ÷ margin per purchase')}
        ${metric('sim.breakEvenSpend', 'Break-even spend at expected CPP', 'spend at which extra margin covers the budget')}
        ${metric('sim.icy', 'Projected ICY', 'at expected CPP')}
        ${metric('sim.netCreativeValue', 'Projected net creative value', 'extra margin − production budget')}
        ${metric('sim.roi', 'Projected investment ROI', 'net creative value ÷ production budget')}
      </div>
      <div class="icy-analysis"><div class="icy-analysis-label">Scenario</div><div data-sim-analysis></div></div>
    </div>
  </div>
</section>

<section class="icy-block" aria-labelledby="${p}-cmp-h">
  <div class="icy-sec"><span>05</span><h2 id="${p}-cmp-h">Compare creative investments</h2>
    <label class="icy-switch"><input type="checkbox" role="switch" data-act="compare"><span class="icy-switch-ui" aria-hidden="true"></span><span>Compare up to three shoots</span></label>
  </div>
  <p class="icy-block-intro" data-cmp-off>Turn on comparison to see why the shoot with the highest hit rate can produce the lowest economic return.</p>
  <div class="icy-compare" hidden>
    <p class="icy-block-intro">Shared benchmark <b data-shared-b></b> per purchase and contribution margin <b data-shared-m></b> per purchase, taken from your inputs above.</p>
    <div class="icy-shoots">${[0, 1, 2].map((i) => shootFieldset(p, i)).join('')}<button type="button" class="icy-btn icy-add-shoot" data-act="add-shoot">+ Add a third shoot</button></div>
    <div class="icy-table-wrap"><table class="icy-table"><caption class="icy-vh">Creative investments compared against the shared benchmark</caption><thead data-cmp-head></thead><tbody data-cmp-body></tbody></table></div>
    <div class="icy-smalls">
      <figure class="icy-figure"><figcaption><strong>Hit rate</strong></figcaption><div class="icy-chart" data-chart="c-hit"></div></figure>
      <figure class="icy-figure"><figcaption><strong>Incremental Creative Yield</strong></figcaption><div class="icy-chart" data-chart="c-icy"></div></figure>
      <figure class="icy-figure"><figcaption><strong>Net creative value</strong></figcaption><div class="icy-chart" data-chart="c-net"></div></figure>
      <figure class="icy-figure"><figcaption><strong>Creative investment ROI</strong></figcaption><div class="icy-chart" data-chart="c-roi"></div></figure>
    </div>
    <div class="icy-analysis"><div class="icy-analysis-label">Why</div><div data-cmp-analysis></div></div>
  </div>
</section>`;
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

/**
 * Mount the calculator into an element.
 * @returns {{update:Function, reset:Function, getResult:Function, destroy:Function}}
 */
export function mountICY(root, options = {}) {
  const defaults = { ...DEFAULTS, ...(options.defaults || {}) };
  const simDefaults = { ...SCENARIO_DEFAULTS, ...(options.scenarioDefaults || {}) };
  const shootDefaults = (options.shootDefaults || SHOOT_DEFAULTS).slice(0, 3).map((s) => ({ ...s }));
  const p = `icy${++instanceCount}`;
  root.classList.add('icy');
  root.innerHTML = template(p);

  const q = (sel) => root.querySelector(sel);
  const qa = (sel) => [...root.querySelectorAll(sel)];
  const byId = (id) => root.querySelector(`#${CSS.escape(id)}`);
  const inp = (key) => byId(`${p}-${key}`);
  const val = (key) => parseInput(inp(key).value);
  const raw = (key) => inp(key).value;
  const setVal = (key, v) => {
    const el = inp(key);
    if (!el) return;
    if (el.tagName === 'SELECT' || el.dataset.kind === 'text') el.value = v ?? '';
    else el.value = fmtField(v, el.dataset.kind === 'days' || el.dataset.kind === 'percent' ? 1 : 2);
    const range = byId(`${p}-${key}-range`);
    if (range && isNum(v)) range.value = v;
  };
  const pmode = () => (byId(`${p}-pmode-purchases`).checked ? 'purchases' : 'cpp');
  const mmode = () => (byId(`${p}-mmode-percent`).checked ? 'percent' : 'dollars');
  const compareOn = () => q('[data-act="compare"]').checked;

  let shootCount = 3;
  let last = { r: null, sim: null, cmp: null };
  const hovers = {};

  function applyDefaults() {
    for (const [k, v] of Object.entries(defaults)) setVal(k, v);
    for (const [k, v] of Object.entries(simDefaults)) setVal(`sim.${k}`, v);
    for (let i = 0; i < 3; i++) {
      const s = shootDefaults[i] || {};
      for (const k of ['name', 'productionCost', 'adsProduced', 'winners', 'spend', 'creativeCpp', 'novelty']) setVal(`s${i}.${k}`, s[k] ?? null);
      setVal(`s${i}.purchases`, null);
    }
    byId(`${p}-pmode-cpp`).checked = true;
    byId(`${p}-mmode-dollars`).checked = true;
    q('[data-act="compare"]').checked = false;
    shootCount = Math.min(3, Math.max(2, shootDefaults.length));
    syncModes();
  }

  function syncModes() {
    const pm = pmode(), mm = mmode();
    qa('[data-pmode]').forEach((el) => { el.hidden = el.dataset.pmode !== pm; });
    qa('[data-mmode]').forEach((el) => { el.hidden = el.dataset.mmode !== mm; });
    for (let i = 0; i < 3; i++) {
      q(`[data-field="s${i}.creativeCpp"]`).hidden = pm !== 'cpp';
      q(`[data-field="s${i}.purchases"]`).hidden = pm !== 'purchases';
    }
    qa('[data-shoot]').forEach((el) => { el.hidden = Number(el.dataset.shoot) >= shootCount; });
    q('[data-act="add-shoot"]').hidden = shootCount >= 3;
  }

  /** Convert between cost per purchase and purchases when the toggle flips. */
  function switchPurchaseMode() {
    const to = pmode();
    for (const pre of ['', 's0.', 's1.', 's2.']) {
      const S = val(`${pre}spend`);
      if (to === 'purchases') {
        const C = val(`${pre}creativeCpp`);
        setVal(`${pre}purchases`, isNum(S) && isNum(C) && C > 0 ? S / C : null);
      } else {
        const P = val(`${pre}purchases`);
        setVal(`${pre}creativeCpp`, isNum(S) && isNum(P) && P > 0 ? S / P : null);
      }
    }
    syncModes();
    update();
  }

  function switchMarginMode() {
    const aov = val('aov');
    if (mmode() === 'percent') {
      const M = val('marginPerPurchase');
      setVal('marginPercent', isNum(M) && isNum(aov) && aov > 0 ? Math.min(100, (M / aov) * 100) : null);
    } else {
      const pct = val('marginPercent');
      setVal('marginPerPurchase', isNum(pct) && isNum(aov) ? (aov * pct) / 100 : null);
    }
    syncModes();
    update();
  }

  function showErrors(r, pre, keys, rename = {}) {
    const byField = Object.fromEntries(r.errors.map((e) => [rename[e.field] || e.field, e.message]));
    for (const k of keys) {
      const el = inp(pre + k);
      if (!el) continue;
      const msg = byField[k] || '';
      el.setAttribute('aria-invalid', msg ? 'true' : 'false');
      byId(`${p}-${pre}${k}-err`).textContent = msg;
    }
  }

  function setMetric(key, value, text, note = '', signed = true) {
    const el = q(`[data-metric="${key}"]`);
    const v = el.querySelector('[data-v]');
    v.textContent = text;
    v.dataset.sign = signed ? signOf(value) : '';
    el.querySelector('[data-n]').textContent = note;
    el.classList.toggle('icy-metric-na', !isNum(value));
  }

  function setHero(key, value, text, note) {
    const el = q(`[data-hero="${key}"]`);
    const v = el.querySelector('[data-v]');
    v.textContent = text;
    v.dataset.sign = signOf(value);
    el.querySelector('[data-n]').textContent = note;
    el.classList.toggle('icy-metric-na', !isNum(value));
  }

  function renderMain(r) {
    const needM = 'Add a contribution margin';
    const needK = 'Add a production cost';
    const needMK = !r.hasMargin ? needM : !r.hasCost ? needK : '';

    setHero('icy', r.icy, r.valid ? formatSignedNumber(r.icy) : '—',
      !r.valid ? 'Complete the required inputs' : r.spend === 0 ? 'no spend to evaluate yet' : r.icy > 0 ? 'purchases above benchmark expectations' : r.icy < 0 ? 'purchases below benchmark expectations' : 'purchases: exactly at benchmark');
    setHero('netCreativeValue', r.netCreativeValue, formatMoney(r.netCreativeValue),
      r.netCreativeValue === null ? (r.valid ? needMK : '') : r.netCreativeValue >= 0 ? 'above benchmark, after production cost' : 'short of break-even, after production cost');
    setHero('roi', r.roi, formatPercent(r.roi),
      r.roi === null ? (r.valid ? (needMK || 'Add a production cost above $0') : '') : 'estimated return on production cost');

    const est = r.purchasesEstimated;
    q('[data-metric="actualPurchases"] .icy-m-label').textContent = est ? 'Estimated actual purchases' : 'Actual purchases';
    q('[data-metric="actualPurchases"] .icy-m-formula').textContent = est ? 'spend ÷ actual CPP' : 'as entered';
    setMetric('expectedPurchases', r.expectedPurchases, formatNumber(r.expectedPurchases), `at ${formatMoney(r.benchmarkCpp)} per purchase`, false);
    setMetric('actualPurchases', r.actualPurchases, formatNumber(r.actualPurchases), isNum(r.creativeCpp) ? `at ${formatMoney(r.creativeCpp)} per purchase` : (r.notes[0] || ''), false);
    setMetric('relativeYield', r.relativeYield, formatPercent(r.relativeYield, { signed: true }), r.valid && r.relativeYield === null ? 'Undefined at zero spend' : 'vs. expected purchases');
    setMetric('cppImprovement', r.cppImprovement, formatPercent(r.cppImprovement, { signed: r.cppImprovement < 0 }), r.cppImprovement === null ? (r.valid ? 'Undefined without purchases' : '') : r.cppImprovement >= 0 ? 'below benchmark cost' : 'above benchmark cost');
    setMetric('mediaSavings', r.mediaSavings, formatMoney(r.mediaSavings), isNum(r.mediaSavings) ? (r.mediaSavings >= 0 ? 'less spend than at benchmark' : 'more spend than at benchmark') : '');
    setMetric('hitRate', r.hitRate, formatPercent(r.hitRate), r.hitRate === null ? 'Add ads produced and winners' : `${formatNumber(r.winners)} of ${formatNumber(r.adsProduced)} ads`, false);

    setMetric('additionalContribution', r.additionalContribution, formatMoney(r.additionalContribution), r.hasMargin ? `at ${formatMoney(r.margin)} per purchase` : needM);
    setMetric('grossMultiple', r.grossMultiple, formatMultiple(r.grossMultiple), r.grossMultiple === null ? (needMK || 'Add a production cost above $0') : 'contribution per $1 of production', false);
    setMetric('fullyLoadedCpp', r.fullyLoadedCpp, formatMoney(r.fullyLoadedCpp), r.fullyLoadedCpp === null ? (!r.hasCost ? needK : 'Needs purchases above zero') : 'media plus production', false);

    setMetric('breakEvenSpend', r.breakEvenSpend, formatMoney(r.breakEvenSpend),
      r.breakEvenSpend !== null ? (r.spend >= r.breakEvenSpend ? 'reached' : `${formatMoney(r.breakEvenSpend - r.spend)} to go`)
        : needMK || (r.canRecoverThroughEfficiency === false ? 'Not reachable: CPP is not below benchmark' : ''), false);
    setMetric('breakEvenCpp', r.breakEvenCpp, formatMoney(r.breakEvenCpp),
      r.breakEvenCpp !== null ? `at ${formatMoney(r.spend)} spend · ${r.creativeCpp !== null && r.creativeCpp <= r.breakEvenCpp ? 'met' : 'not met'}` : needMK || (r.spend === 0 ? 'Needs spend above $0' : ''), false);
    setMetric('breakEvenIcy', r.breakEvenIcy, formatNumber(r.breakEvenIcy), r.breakEvenIcy !== null ? `above benchmark · you have ${formatSignedNumber(r.icy)}` : needMK, false);
    setMetric('paybackDays', r.paybackDays, formatDays(r.paybackDays),
      r.paybackDays !== null ? 'estimate at constant daily contribution' : needMK || (r.days === null ? 'Add days active' : 'No positive contribution to pay it back'), false);
    setMetric('maxBreakEvenBudget', r.maxBreakEvenBudget, formatMoney(r.maxBreakEvenBudget), r.hasMargin ? 'supported by observed yield' : needM);

    q('[data-project]').textContent = [r.projectName, r.novelty ? NOVELTY[r.novelty] : ''].filter(Boolean).join(' · ');
    q('[data-analysis]').innerHTML = describeInvestment(r).map((t) => `<p>${esc(t)}</p>`).join('');
    showErrors(r, '', ['productionCost', 'adsProduced', 'winners', 'spend', 'benchmarkCpp', 'creativeCpp', 'purchases', 'aov', 'marginPerPurchase', 'marginPercent', 'days']);
    byId(`${p}-creativeCpp-derived`).textContent = r.inputMode === 'cpp' && isNum(r.actualPurchases) && r.spend > 0 ? `≈ ${formatNumber(r.actualPurchases)} purchases (estimated)` : '';
    byId(`${p}-purchases-derived`).textContent = r.inputMode === 'purchases' && isNum(r.creativeCpp) ? `≈ ${formatMoney(r.creativeCpp)} per purchase` : '';
    byId(`${p}-marginPercent-derived`).textContent = r.marginMode === 'percent' && isNum(r.margin) ? `= ${formatMoney(r.margin)} per purchase` : '';
  }

  function renderSim(s) {
    q('[data-sim="requiredCpp"]').textContent = formatMoney(s.requiredCpp);
    q('[data-sim="requiredNote"]').textContent = s.requiredCpp === null ? 'Enter a budget, spend, benchmark and margin above $0' : `or better, at ${formatMoney(s.spend)} of media spend`;
    setMetric('sim.requiredImprovement', s.requiredImprovement, formatPercent(s.requiredImprovement), s.requiredImprovement !== null ? `vs. ${formatMoney(s.benchmarkCpp)} benchmark` : '', false);
    setMetric('sim.requiredIcy', s.requiredIcy, formatNumber(s.requiredIcy), s.requiredIcy !== null ? 'above expectations' : '', false);
    setMetric('sim.breakEvenSpend', s.breakEvenSpend, formatMoney(s.breakEvenSpend), s.breakEvenSpend === null && s.valid ? 'Not reachable at this CPP' : '', false);
    setMetric('sim.icy', s.icy, formatSignedNumber(s.icy), 'purchases');
    setMetric('sim.netCreativeValue', s.netCreativeValue, formatMoney(s.netCreativeValue), '');
    setMetric('sim.roi', s.roi, formatPercent(s.roi), '');
    q('[data-sim-analysis]').innerHTML = describeScenario(s).map((t) => `<p>${esc(t)}</p>`).join('');
    showErrors(s, 'sim.', Object.keys(SCENARIO_DEFAULTS), { creativeCpp: 'expectedCpp' });
  }

  function renderCompare(cmp, r) {
    q('[data-shared-b]').textContent = formatMoney(r.benchmarkCpp);
    q('[data-shared-m]').textContent = r.hasMargin ? formatMoney(r.margin) : '(not set)';
    const it = cmp.items;
    q('[data-cmp-head]').innerHTML = `<tr><th scope="col">Metric</th>${it.map((x) => `<th scope="col">${esc(x.name)}</th>`).join('')}</tr>`;
    const rows = [
      ['Production cost', (x) => formatMoney(x.productionCost)],
      ['Winning ads', (x) => (isNum(x.winners) && isNum(x.adsProduced) ? `${formatNumber(x.winners)} of ${formatNumber(x.adsProduced)}` : '—')],
      ['Hit rate', (x) => formatPercent(x.hitRate), null, 'highestHitRate', 'Highest'],
      ['Media spend', (x) => formatMoney(x.spend)],
      ['Actual CPP', (x) => formatMoney(x.creativeCpp)],
      ['Novelty', (x) => (x.novelty ? NOVELTY[x.novelty] : '—')],
      ['ICY', (x) => formatSignedNumber(x.icy), (x) => signOf(x.icy), 'highestIcy', 'Most yield'],
      ['Net creative value', (x) => formatMoney(x.netCreativeValue), (x) => signOf(x.netCreativeValue), 'highestNetValue', 'Most value'],
      ['Investment ROI', (x) => formatPercent(x.roi), (x) => signOf(x.roi), 'highestRoi', 'Highest return'],
    ];
    q('[data-cmp-body]').innerHTML = rows.map(([label, f, sg, leadKey, tag]) =>
      `<tr><th scope="row">${label}</th>${it.map((x, i) => `<td data-sign="${sg ? sg(x) : ''}"${leadKey ? ' class="icy-td-strong"' : ''}>${esc(f(x))}${leadKey && cmp[leadKey] === i ? `<span class="icy-win">${tag}</span>` : ''}</td>`).join('')}</tr>`).join('');
    q('[data-cmp-analysis]').innerHTML = describeComparison(cmp).map((t) => `<p>${esc(t)}</p>`).join('');
    it.forEach((x, i) => {
      showErrors(x, `s${i}.`, ['productionCost', 'adsProduced', 'winners', 'spend', 'creativeCpp', 'purchases']);
      q(`[data-shoot="${i}"] [data-shoot-title]`).textContent = x.name;
    });
  }

  function renderCharts() {
    const { r, cmp } = last;
    if (!r) return;
    const width = (el) => Math.max(240, Math.floor(el.clientWidth));
    const put = (key, html) => {
      const el = q(`[data-chart="${key}"]`);
      const tip = el.querySelector('.icy-tip');
      el.innerHTML = html;
      if (tip) { tip.hidden = true; el.appendChild(tip); }
    };
    put('ea', chartExpectedActual(width(q('[data-chart="ea"]')), r));
    const pb = chartPayback(width(q('[data-chart="payback"]')), r);
    put('payback', pb.svg); hovers.payback = pb.hover || null;
    put('waterfall', chartWaterfall(width(q('[data-chart="waterfall"]')), r));
    const hm = chartHeatmap(width(q('[data-chart="heat"]')), r);
    put('heat', hm.svg); hovers.heat = hm.hover || null;

    if (cmp) {
      const it = cmp.items;
      const bars = (key, valueKey, fmt, cls, winner, tag, title) => {
        const el = q(`[data-chart="${key}"]`);
        el.innerHTML = chartBars(width(el), {
          rows: it.map((x, i) => ({ name: x.name, value: x[valueKey], cls: cls(x, i) })),
          fmt, winner, tag,
          label: `Bar chart of ${title}: ${it.map((x) => `${x.name} ${fmt(x[valueKey])}`).join(', ')}.`,
        });
      };
      const signCls = (k) => (x) => (x[k] >= 0 ? 'icy-c-posfill' : 'icy-c-negfill');
      bars('c-hit', 'hitRate', (v) => formatPercent(v), (x, i) => (i === cmp.highestHitRate ? 'icy-c-ink' : 'icy-c-expected'), cmp.highestHitRate, 'Highest hit rate', 'hit rate');
      bars('c-icy', 'icy', (v) => formatSignedNumber(v), signCls('icy'), cmp.highestIcy, 'Most yield', 'Incremental Creative Yield');
      bars('c-net', 'netCreativeValue', (v) => formatMoney(v), signCls('netCreativeValue'), cmp.highestNetValue, 'Most value', 'net creative value');
      bars('c-roi', 'roi', (v) => formatPercent(v), signCls('roi'), cmp.highestRoi, 'Highest return', 'creative investment ROI');
    }
  }

  /* ---------------- hover ---------------- */

  function showTip(chartEl, px, py, html) {
    const tip = chartEl.querySelector('.icy-tip');
    tip.innerHTML = html;
    tip.hidden = false;
    const w = chartEl.clientWidth;
    tip.style.left = `${px + 14 + tip.offsetWidth > w ? px - 14 - tip.offsetWidth : px + 14}px`;
    tip.style.top = `${Math.max(0, py - tip.offsetHeight - 10)}px`;
  }
  function hideTips() {
    qa('.icy-tip').forEach((t) => { t.hidden = true; });
    qa('.icy-c-cross').forEach((c) => c.setAttribute('visibility', 'hidden'));
    qa('.icy-c-hover').forEach((n) => n.remove());
  }
  function onPointerMove(e) {
    const hit = e.target.closest?.('.icy-c-hit');
    const chartEl = hit?.closest('[data-chart]');
    if (!hit || !chartEl) return hideTips();
    const svg = chartEl.querySelector('svg');
    const box = svg.getBoundingClientRect();
    const px = e.clientX - box.left, py = e.clientY - box.top;
    const key = chartEl.dataset.chart;
    const h = hovers[key];
    if (!h) return;
    const sx = Math.max(h.m.l, Math.min(h.m.l + h.pw, px));
    const spend = ((sx - h.m.l) / h.pw) * h.xMax;
    if (key === 'payback') {
      const v = h.f(spend);
      const cross = svg.querySelector('.icy-c-cross');
      cross.setAttribute('x1', sx); cross.setAttribute('x2', sx); cross.setAttribute('visibility', 'visible');
      svg.querySelectorAll('.icy-c-hover').forEach((n) => n.remove());
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('class', 'icy-c-hover'); c.setAttribute('cx', sx); c.setAttribute('cy', h.sy(v)); c.setAttribute('r', 4);
      svg.appendChild(c);
      showTip(chartEl, sx, h.sy(v), `<div class="icy-tip-h">Spend ${formatMoney(spend)}</div><div><span>Net value</span><b data-sign="${signOf(v)}">${formatMoney(v)}</b></div>`);
    } else if (key === 'heat') {
      const sy = Math.max(h.m.t, Math.min(h.m.t + h.ph, py));
      const cpp = h.cHi - ((sy - h.m.t) / h.ph) * (h.cHi - h.cLo);
      const roi = roiAtSpend(spend, cpp, h.B, h.M, h.K);
      showTip(chartEl, sx, sy, `<div class="icy-tip-h">${formatMoney(spend)} at ${formatMoney(cpp)}</div><div><span>ROI</span><b data-sign="${signOf(roi)}">${formatPercent(roi)}</b></div>`);
    }
  }

  /* ---------------- update ---------------- */

  function update() {
    const r = calculate({
      projectName: raw('projectName'),
      novelty: raw('novelty'),
      productionCost: val('productionCost'),
      adsProduced: val('adsProduced'),
      winners: val('winners'),
      spend: val('spend'),
      benchmarkCpp: val('benchmarkCpp'),
      creativeCpp: val('creativeCpp'),
      purchases: val('purchases'),
      aov: val('aov'),
      marginPerPurchase: val('marginPerPurchase'),
      marginPercent: val('marginPercent'),
      days: val('days'),
      inputMode: pmode(),
      marginMode: mmode(),
    });
    renderMain(r);

    const sim = simulateInvestment({
      productionCost: val('sim.productionCost'),
      spend: val('sim.spend'),
      expectedCpp: val('sim.expectedCpp'),
      marginPerPurchase: val('sim.marginPerPurchase'),
      benchmarkCpp: val('sim.benchmarkCpp'),
    });
    renderSim(sim);

    let cmp = null;
    const on = compareOn();
    q('.icy-compare').hidden = !on;
    q('[data-cmp-off]').hidden = on;
    if (on) {
      const items = [];
      for (let i = 0; i < shootCount; i++) {
        items.push({
          name: raw(`s${i}.name`), novelty: raw(`s${i}.novelty`),
          productionCost: val(`s${i}.productionCost`), adsProduced: val(`s${i}.adsProduced`), winners: val(`s${i}.winners`),
          spend: val(`s${i}.spend`), creativeCpp: val(`s${i}.creativeCpp`), purchases: val(`s${i}.purchases`),
        });
      }
      cmp = compareInvestments(items, { benchmarkCpp: r.benchmarkCpp, marginPerPurchase: r.margin, inputMode: pmode() });
      renderCompare(cmp, r);
    }
    last = { r, sim, cmp };
    renderCharts();
    return last;
  }

  function status(msg) {
    const el = q('.icy-status');
    el.textContent = msg;
    clearTimeout(status.t);
    status.t = setTimeout(() => { el.textContent = ''; }, 2400);
  }

  async function copy() {
    const text = resultsToText(last.r, { scenario: last.sim, comparison: last.cmp });
    try {
      await navigator.clipboard.writeText(text);
      status('Results copied');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand && document.execCommand('copy');
      ta.remove();
      status(ok ? 'Results copied' : 'Copy failed. Select the results manually.');
    }
  }

  function reset() {
    applyDefaults();
    update();
    status('Reset to the example values');
  }

  /* ---------------- events ---------------- */

  const onInput = (e) => {
    const t = e.target;
    if (t.dataset.rangeFor) {
      inp(t.dataset.rangeFor).value = fmtField(Number(t.value));
      update();
    } else if (t.matches('input[type="text"]')) {
      const range = byId(`${t.id}-range`);
      const v = parseInput(t.value);
      if (range && isNum(v)) range.value = v;
      update();
    }
  };
  const onChange = (e) => {
    const t = e.target;
    if (t.name === `${p}-pmode`) switchPurchaseMode();
    else if (t.name === `${p}-mmode`) switchMarginMode();
    else if (t.matches('select, [data-act="compare"]')) update();
  };
  const onBlur = (e) => {
    const el = e.target;
    if (!el.matches?.('input[type="text"]') || el.dataset.kind === 'text') return;
    const v = parseInput(el.value);
    if (isNum(v)) el.value = fmtField(v, el.dataset.kind === 'days' || el.dataset.kind === 'percent' ? 1 : 2);
  };
  const onClick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'reset') reset();
    else if (act === 'copy') copy();
    else if (act === 'print') window.print();
    else if (act === 'add-shoot') { shootCount = 3; syncModes(); update(); }
    else if (act === 'remove-shoot') { shootCount = 2; syncModes(); update(); }
  };
  const onKey = (e) => { if (e.key === 'Escape' && e.target.classList?.contains('icy-info-btn')) e.target.blur(); };

  root.addEventListener('input', onInput);
  root.addEventListener('change', onChange);
  root.addEventListener('focusout', onBlur);
  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKey);
  root.addEventListener('pointermove', onPointerMove);
  root.addEventListener('pointerleave', hideTips);
  q('form').addEventListener('submit', (e) => e.preventDefault());

  let raf = 0, lastW = 0;
  const ro = new ResizeObserver(() => {
    const w = root.clientWidth;
    if (w === lastW) return;
    lastW = w;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(renderCharts);
  });
  ro.observe(root);

  applyDefaults();
  update();

  return {
    update,
    reset,
    getResult: () => last,
    destroy() {
      ro.disconnect();
      root.innerHTML = '';
      root.classList.remove('icy');
    },
  };
}
