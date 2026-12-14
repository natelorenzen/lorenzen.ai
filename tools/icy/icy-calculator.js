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
  parseInput, calculate, compareCreatives, yieldAtSpend,
  formatNumber, formatSignedNumber, formatMoney, formatMoneyCompact,
  formatNumberCompact, formatPercent, formatMultiple,
  describeResult, describeComparison, resultsToText,
} from './icy-core.js';

export const DEFAULTS = Object.freeze({
  benchmarkCpp: 50,
  spend: 250000,
  creativeCpp: 30,
  productionCost: 5000,
  margin: 40,
  days: 90,
});

export const COMPARE_DEFAULTS = Object.freeze({
  a: { spend: 5000, creativeCpp: 20 },
  b: { spend: 250000, creativeCpp: 35 },
});

let instanceCount = 0;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const inputFmt = (max) => new Intl.NumberFormat('en-US', { maximumFractionDigits: max });
const fmtField = (v, max = 2) => (isNum(v) ? inputFmt(max).format(v) : '');
const signOf = (v) => (!isNum(v) ? '' : v > 0 ? 'pos' : v < 0 ? 'neg' : '');

/* ------------------------------------------------------------------ */
/* Chart helpers                                                       */
/* ------------------------------------------------------------------ */

function niceDomain(min, max, count = 5) {
  if (min === max) { max = min === 0 ? 1 : min + Math.abs(min); }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step * 1e-9; v += step) ticks.push(Number(v.toPrecision(12)));
  return { min: lo, max: hi, ticks };
}

function niceCeil(x) {
  if (!(x > 0)) return 1;
  const mag = 10 ** Math.floor(Math.log10(x));
  const m = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => s * mag >= x);
  return m * mag;
}

const svgOpen = (w, h, label) =>
  `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}" xmlns="http://www.w3.org/2000/svg">`;

function emptyChart(w, h, msg) {
  return `${svgOpen(w, h, msg)}<rect class="icy-c-frame" x="0.5" y="0.5" width="${w - 1}" height="${h - 1}"/><text class="icy-c-muted" x="${w / 2}" y="${h / 2}" text-anchor="middle">${esc(msg)}</text></svg>`;
}

/** Expected vs. actual purchases: two horizontal bars with the ICY gap marked. */
function chartExpectedActual(w, r) {
  const h = 158;
  if (!r.valid) return emptyChart(w, h, 'Enter valid inputs to draw this chart');
  if (r.spend === 0) return emptyChart(w, h, 'No spend yet: nothing expected, nothing to compare');
  const E = r.expectedPurchases, P = r.actualPurchases;
  const right = 76, plotW = Math.max(60, w - right);
  const max = Math.max(E, P, 1);
  const x = (v) => (v / max) * plotW;
  const pos = P >= E;
  const icyLabel = `${formatSignedNumber(r.icy)} ICY`;
  const label = `Bar chart. Expected purchases at the ${formatMoney(r.benchmarkCpp)} benchmark: ${formatNumber(E)}. Estimated actual purchases: ${formatNumber(P)}. Incremental Creative Yield: ${formatSignedNumber(r.icy)} purchases.`;
  let s = svgOpen(w, h, label);
  s += `<defs><pattern id="icy-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" class="icy-c-negtint"/><line x1="0" y1="0" x2="0" y2="6" class="icy-c-hatch"/></pattern></defs>`;
  // Row 1: expected
  s += `<text class="icy-c-label" x="0" y="14">Expected at benchmark</text>`;
  s += `<rect class="icy-c-expected" x="0" y="22" width="${x(E)}" height="26"/>`;
  s += `<text class="icy-c-value" x="${x(E) + 8}" y="40">${formatNumber(E)}</text>`;
  // Row 2: actual
  s += `<text class="icy-c-label" x="0" y="84">Estimated actual</text>`;
  s += `<text class="icy-c-label icy-c-${pos ? 'pos' : 'neg'}" x="${plotW}" y="84" text-anchor="end">${esc(icyLabel)}</text>`;
  if (pos) {
    s += `<rect class="icy-c-ink" x="0" y="92" width="${x(E)}" height="26"/>`;
    s += `<rect class="icy-c-posfill" x="${x(E)}" y="92" width="${x(P) - x(E)}" height="26"/>`;
  } else {
    s += `<rect class="icy-c-ink" x="0" y="92" width="${x(P)}" height="26"/>`;
    s += `<rect fill="url(#icy-hatch)" class="icy-c-negline" x="${x(P)}" y="92.5" width="${Math.max(0, x(E) - x(P))}" height="25"/>`;
  }
  s += `<text class="icy-c-value" x="${Math.max(x(P), x(E)) + 8}" y="110">${formatNumber(P)}</text>`;
  // Benchmark expectation line
  s += `<line class="icy-c-ref" x1="${x(E)}" x2="${x(E)}" y1="18" y2="128"/>`;
  const refTxt = w < 480 ? `Benchmark · ${formatMoney(r.benchmarkCpp)}` : `Benchmark expectation · ${formatMoney(r.benchmarkCpp)} per purchase`;
  s += `<text class="icy-c-muted" x="${x(E)}" y="146" text-anchor="${x(E) > w / 2 ? 'end' : 'start'}">${esc(refTxt)}</text>`;
  return s + '</svg>';
}

/**
 * Constant-efficiency yield curve. Returns {svg, scale} so the caller can
 * add hover interaction.
 */
function chartYieldCurve(w, series) {
  const h = w < 520 ? 250 : 300;
  const valid = series.filter((d) => d.result.valid && isNum(d.result.creativeCpp) && d.result.creativeCpp > 0);
  if (!valid.length) return { svg: emptyChart(w, h, 'Enter a cost per purchase above $0 to draw the curve') };
  const m = { l: 58, r: 22, t: 30, b: 40 };
  const pw = w - m.l - m.r, ph = h - m.t - m.b;
  const xMax = niceCeil(Math.max(...valid.map((d) => d.result.spend), 1) * 1.5);
  const at = (d, S) => yieldAtSpend(S, d.result.benchmarkCpp, d.result.creativeCpp);
  const ends = valid.map((d) => at(d, xMax));
  const yd = niceDomain(Math.min(0, ...ends), Math.max(0, ...ends), 5);
  const sx = (v) => m.l + (v / xMax) * pw;
  const sy = (v) => m.t + ((yd.max - v) / (yd.max - yd.min)) * ph;
  const xd = niceDomain(0, xMax, w < 520 ? 3 : 5);

  const parts = valid.map((d) => {
    const r = d.result;
    const per1k = 1000 * (1 / r.creativeCpp - 1 / r.benchmarkCpp);
    return `${d.name}: at ${formatMoney(r.creativeCpp)} per purchase against a ${formatMoney(r.benchmarkCpp)} benchmark, yield changes by ${formatSignedNumber(per1k, 1)} purchases per $1,000 of spend; at ${formatMoney(r.spend)} it is ${formatSignedNumber(r.icy)}.`;
  });
  const label = `Line chart of Incremental Creative Yield against creative spend, holding cost per purchase constant. ${parts.join(' ')}`;
  let s = svgOpen(w, h, label);

  // grid + y axis
  for (const t of yd.ticks) {
    if (t === 0) continue;
    s += `<line class="icy-c-grid" x1="${m.l}" x2="${m.l + pw}" y1="${sy(t)}" y2="${sy(t)}"/>`;
  }
  for (const t of yd.ticks) s += `<text class="icy-c-tick" x="${m.l - 8}" y="${sy(t) + 4}" text-anchor="end">${t > 0 ? '+' : ''}${formatNumberCompact(t)}</text>`;
  for (const t of xd.ticks) {
    if (t > xMax + 1e-9) continue;
    s += `<line class="icy-c-grid" x1="${sx(t)}" x2="${sx(t)}" y1="${m.t}" y2="${m.t + ph}"/>`;
    s += `<text class="icy-c-tick" x="${sx(t)}" y="${m.t + ph + 18}" text-anchor="middle">${formatMoneyCompact(t)}</text>`;
  }
  s += `<text class="icy-c-muted" x="${m.l + pw}" y="${h - 4}" text-anchor="end">Creative spend →</text>`;
  s += `<text class="icy-c-muted" x="${m.l - 50}" y="12">ICY (purchases)</text>`;
  s += `<rect class="icy-c-frame" x="${m.l}" y="${m.t}" width="${pw}" height="${ph}"/>`;

  // single series: tint the area between curve and zero
  if (valid.length === 1) {
    const e = ends[0];
    s += `<polygon class="icy-c-${e >= 0 ? 'postint' : 'negtint'}" points="${sx(0)},${sy(0)} ${sx(xMax)},${sy(e)} ${sx(xMax)},${sy(0)}"/>`;
  }
  // zero-yield reference
  s += `<line class="icy-c-zero" x1="${m.l}" x2="${m.l + pw}" y1="${sy(0)}" y2="${sy(0)}"/>`;
  const allDown = ends.every((e) => e < 0);
  s += `<text class="icy-c-muted icy-c-halo" x="${m.l + pw - 6}" y="${allDown ? sy(0) + 14 : sy(0) - 6}" text-anchor="end">${w < 520 ? 'Zero yield' : 'Zero yield · benchmark performance'}</text>`;

  // lines + current-spend markers
  valid.forEach((d, i) => {
    const e = ends[i];
    s += `<line class="icy-c-line ${d.dash ? 'icy-c-dash' : ''}" x1="${sx(0)}" y1="${sy(0)}" x2="${sx(xMax)}" y2="${sy(e)}"/>`;
    if (valid.length > 1) {
      s += `<text class="icy-c-label" x="${sx(xMax) - 4}" y="${sy(e) + (e >= 0 ? -8 : 16)}" text-anchor="end">${esc(d.short)}</text>`;
    }
  });
  valid.forEach((d) => {
    const r = d.result;
    const cx = sx(r.spend), cy = sy(r.icy);
    s += `<line class="icy-c-ref" x1="${cx}" x2="${cx}" y1="${cy}" y2="${m.t + ph}"/>`;
    s += `<circle class="icy-c-dot icy-c-${signOf(r.icy) || 'ink'}dot" cx="${cx}" cy="${cy}" r="5"/>`;
    const txt = `${valid.length > 1 ? d.short + ' · ' : 'Current · '}${formatMoneyCompact(r.spend)} → ${formatSignedNumber(r.icy)}`;
    const leftSide = cx > m.l + pw * 0.62;
    const ty = r.icy >= 0 ? cy - 12 : cy + 20;
    s += `<text class="icy-c-label icy-c-halo" x="${leftSide ? cx - 9 : cx + 9}" y="${Math.max(m.t + 12, Math.min(m.t + ph - 6, ty))}" text-anchor="${leftSide ? 'end' : 'start'}">${esc(txt)}</text>`;
  });

  // hover layer
  s += `<line class="icy-c-cross" x1="0" x2="0" y1="${m.t}" y2="${m.t + ph}" visibility="hidden"/>`;
  s += `<rect class="icy-c-hit" x="${m.l}" y="${m.t}" width="${pw}" height="${ph}"/>`;
  s += '</svg>';
  return { svg: s, scale: { m, pw, ph, xMax, sx, sy, valid } };
}

/** Generic horizontal bar chart used for the efficiency/contribution panels. */
function chartBars(w, { rows, ref, fmt, label, winner, tag }) {
  const rowH = 30, gap = 16, top = ref ? 26 : 8, labW = 84, right = 64;
  const h = top + rows.length * (rowH + gap) + 6;
  const vals = rows.map((r) => r.value).filter(isNum);
  if (vals.length < rows.length) return emptyChart(w, h, 'Not enough data');
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals, ref ? ref.value : 0) || 1;
  const pw = Math.max(40, w - labW - right);
  const x = (v) => labW + ((v - lo) / (hi - lo)) * pw;
  let s = svgOpen(w, h, label);
  s += `<line class="icy-c-zero" x1="${x(0)}" x2="${x(0)}" y1="${top - 6}" y2="${h - 4}"/>`;
  rows.forEach((r, i) => {
    const y = top + i * (rowH + gap);
    const x0 = Math.min(x(0), x(r.value)), bw = Math.abs(x(r.value) - x(0));
    s += `<text class="icy-c-label" x="0" y="${y + rowH / 2 + 4}">${esc(r.name)}</text>`;
    s += `<rect class="${r.cls}" x="${x0}" y="${y}" width="${Math.max(bw, 1)}" height="${rowH}"/>`;
    const neg = r.value < 0;
    s += `<text class="icy-c-value" x="${neg ? x0 - 6 : x0 + bw + 6}" y="${y + rowH / 2 + 4}" text-anchor="${neg ? 'end' : 'start'}">${esc(fmt(r.value))}</text>`;
    if (winner === r.key && tag) {
      s += `<text class="icy-c-tag" x="${labW + 5}" y="${y + rowH + 12}">${esc(tag)}</text>`;
    }
  });
  if (ref) {
    s += `<line class="icy-c-ref" x1="${x(ref.value)}" x2="${x(ref.value)}" y1="${top - 8}" y2="${h - 4}"/>`;
    const nearRight = x(ref.value) > labW + pw * 0.7;
    s += `<text class="icy-c-muted" x="${x(ref.value) + (nearRight ? -4 : 4)}" y="${top - 12}" text-anchor="${nearRight ? 'end' : 'start'}">${esc(ref.label)}</text>`;
  }
  return s + '</svg>';
}

/* ------------------------------------------------------------------ */
/* Markup                                                              */
/* ------------------------------------------------------------------ */

function field(p, f) {
  const id = `${p}-${f.key}`;
  const hint = f.hint ? `<span class="icy-hint" id="${id}-hint">${f.hint}</span>` : '';
  const describedBy = [f.hint ? `${id}-hint` : '', `${id}-derived`, `${id}-err`].filter(Boolean).join(' ');
  return `<div class="icy-field" data-field="${f.key}"${f.mode ? ` data-mode="${f.mode}"` : ''}>
    <label for="${id}">${f.label}${f.optional ? ' <span class="icy-opt">Optional</span>' : ''}</label>${hint}
    <div class="icy-input">${f.prefix ? `<span class="icy-affix" aria-hidden="true">${f.prefix}</span>` : ''}<input id="${id}" name="${f.key}" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" data-kind="${f.kind}" aria-describedby="${describedBy}">${f.suffix ? `<span class="icy-affix icy-affix-r" aria-hidden="true">${f.suffix}</span>` : ''}</div>
    <span class="icy-derived" id="${id}-derived" aria-live="polite"></span>
    <span class="icy-err" id="${id}-err"></span>
  </div>`;
}

const metric = (key, label, formula) =>
  `<div class="icy-metric" data-metric="${key}"><div class="icy-m-label">${label}</div><div class="icy-m-value" data-v>—</div><div class="icy-m-note" data-n></div><div class="icy-m-formula">${formula}</div></div>`;

function template(p) {
  const creativeFields = (prefix, keyPre) => [
    field(p, { key: `${keyPre}spend`, label: 'Creative spend', prefix: '$', kind: 'money', hint: prefix ? '' : 'Total media spend attributed to the creative.' }),
    field(p, { key: `${keyPre}creativeCpp`, label: 'Cost per purchase', prefix: '$', kind: 'money', mode: 'cpp', hint: prefix ? '' : 'The actual cost per purchase the creative achieved.' }),
    field(p, { key: `${keyPre}purchases`, label: 'Purchases', kind: 'count', mode: 'purchases', hint: prefix ? '' : 'The actual purchases the creative generated.' }),
  ].join('');

  return `
<div class="icy-grid">
  <form class="icy-inputs" novalidate aria-labelledby="${p}-inputs-h">
    <div class="icy-sec"><span>01</span><h2 id="${p}-inputs-h">Inputs</h2></div>
    ${field(p, { key: 'benchmarkCpp', label: 'Benchmark cost per purchase', prefix: '$', kind: 'money', hint: 'The reference cost per purchase the creative is judged against.' })}
    <fieldset class="icy-mode">
      <legend>Enter creative results as</legend>
      <div class="icy-seg">
        <input type="radio" id="${p}-mode-cpp" name="${p}-mode" value="cpp" checked><label for="${p}-mode-cpp">Cost per purchase</label>
        <input type="radio" id="${p}-mode-purchases" name="${p}-mode" value="purchases"><label for="${p}-mode-purchases">Purchases</label>
      </div>
    </fieldset>
    ${creativeFields('', '')}
    ${field(p, { key: 'productionCost', label: 'Creative production cost', prefix: '$', kind: 'money', optional: true, hint: 'Defaults to $0.' })}
    <div class="icy-subhead">Advanced</div>
    ${field(p, { key: 'margin', label: 'Contribution margin per purchase', prefix: '$', kind: 'money', optional: true, hint: 'Before media costs. Enables net value and production return.' })}
    ${field(p, { key: 'days', label: 'Days active', suffix: 'days', kind: 'days', optional: true, hint: 'Enables ICY velocity.' })}
    <div class="icy-actions">
      <button type="button" class="icy-btn" data-act="reset">Reset</button>
      <button type="button" class="icy-btn icy-btn-primary" data-act="copy">Copy results</button>
    </div>
    <div class="icy-status" role="status" aria-live="polite"></div>
    <label class="icy-switch"><input type="checkbox" role="switch" data-act="compare"><span class="icy-switch-ui" aria-hidden="true"></span><span><strong>Compare Creatives</strong><br><span class="icy-hint">Add a second creative against the same benchmark.</span></span></label>
    <p class="icy-privacy">Calculated in your browser. Inputs are never stored or sent.</p>
  </form>

  <section class="icy-results" aria-labelledby="${p}-results-h">
    <div class="icy-sec"><span>02</span><h2 id="${p}-results-h">Results</h2></div>
    <div class="icy-hero" aria-live="polite">
      <div class="icy-hero-label">Incremental Creative Yield</div>
      <div class="icy-hero-value" data-hero>—</div>
      <div class="icy-hero-unit" data-hero-unit></div>
    </div>
    <div class="icy-metrics">
      ${metric('expectedPurchases', 'Expected purchases', 'S ÷ B')}
      ${metric('actualPurchases', 'Estimated actual purchases', 'S ÷ C')}
      ${metric('relativeYield', 'Relative yield', '(P ÷ E) − 1')}
      ${metric('cppImprovement', 'Cost per purchase improvement', '1 − (C ÷ B)')}
      ${metric('mediaSavings', 'Benchmark-equivalent media savings', '(P × B) − S')}
      ${metric('netCreativeValue', 'Net creative value', '(ICY × M) − K')}
      ${metric('velocity', 'ICY velocity', 'ICY ÷ D')}
      ${metric('productionReturn', 'Creative production return', '((ICY × M) − K) ÷ K')}
    </div>
    <div class="icy-analysis">
      <div class="icy-analysis-label">Analysis</div>
      <div data-analysis></div>
    </div>
  </section>
</div>

<section class="icy-compare" hidden aria-labelledby="${p}-cmp-h">
  <div class="icy-sec"><span>03</span><h2 id="${p}-cmp-h">Compare creatives</h2><span class="icy-sec-note">Shared benchmark: <span data-shared-b></span> per purchase</span></div>
  <div class="icy-cmp-grid">
    <fieldset class="icy-cmp-col"><legend>Creative A</legend>${creativeFields('A', 'a.')}</fieldset>
    <fieldset class="icy-cmp-col"><legend>Creative B</legend>${creativeFields('B', 'b.')}</fieldset>
    <div class="icy-cmp-table-wrap">
      <table class="icy-table">
        <caption class="icy-vh">Creative A and Creative B against the shared benchmark</caption>
        <thead><tr><th scope="col">Metric</th><th scope="col">Creative A</th><th scope="col">Creative B</th></tr></thead>
        <tbody data-cmp-body></tbody>
      </table>
    </div>
  </div>
  <figure class="icy-figure">
    <figcaption><strong>Efficiency vs. contribution</strong><span>The most efficient creative is not always the one that contributes the most.</span></figcaption>
    <div class="icy-eff">
      <div><div class="icy-chart-title">Cost per purchase <em>lower is more efficient</em></div><div class="icy-chart" data-chart="eff"></div></div>
      <div><div class="icy-chart-title">Incremental Creative Yield <em>higher contributes more</em></div><div class="icy-chart" data-chart="contrib"></div></div>
    </div>
  </figure>
  <div class="icy-analysis">
    <div class="icy-analysis-label">Comparison</div>
    <div data-cmp-analysis></div>
  </div>
</section>

<div class="icy-charts">
  <figure class="icy-figure">
    <figcaption><strong>Expected vs. actual purchases</strong><span>Purchases expected at the benchmark against the creative’s estimated purchases.</span></figcaption>
    <div class="icy-chart" data-chart="ea"></div>
  </figure>
  <figure class="icy-figure">
    <figcaption><strong>Creative yield curve</strong><span data-curve-cap></span></figcaption>
    <div class="icy-chart icy-chart-hover" data-chart="curve"><div class="icy-tip" hidden aria-hidden="true"></div></div>
    <p class="icy-caveat">Constant-efficiency scenario, not a spend or performance forecast. Real creative efficiency can deteriorate as spend scales.</p>
  </figure>
</div>`;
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
  const cmpDefaults = {
    a: { ...COMPARE_DEFAULTS.a, ...(options.compareDefaults?.a || {}) },
    b: { ...COMPARE_DEFAULTS.b, ...(options.compareDefaults?.b || {}) },
  };
  const p = `icy${++instanceCount}`;
  root.classList.add('icy');
  root.innerHTML = template(p);

  const q = (sel) => root.querySelector(sel);
  const qa = (sel) => [...root.querySelectorAll(sel)];
  const inp = (key) => root.querySelector(`#${CSS.escape(`${p}-${key}`)}`);
  const val = (key) => parseInput(inp(key).value);
  const setVal = (key, v) => {
    const el = inp(key);
    el.value = fmtField(v, el.dataset.kind === 'days' ? 1 : 2);
  };
  const mode = () => (q(`#${p}-mode-purchases`).checked ? 'purchases' : 'cpp');
  const compareOn = () => q('[data-act="compare"]').checked;

  let last = { r: null, cmp: null };
  let curveScale = null;

  function applyDefaults() {
    for (const k of Object.keys(defaults)) setVal(k, defaults[k]);
    setVal('purchases', null);
    for (const side of ['a', 'b']) {
      setVal(`${side}.spend`, cmpDefaults[side].spend);
      setVal(`${side}.creativeCpp`, cmpDefaults[side].creativeCpp);
      setVal(`${side}.purchases`, null);
    }
    q(`#${p}-mode-cpp`).checked = true;
    q('[data-act="compare"]').checked = false;
    syncMode();
  }

  function syncMode() {
    const m = mode();
    qa('[data-mode]').forEach((el) => { el.hidden = el.dataset.mode !== m; });
  }

  /** Convert between cost per purchase and purchases when the mode flips. */
  function switchMode() {
    const to = mode();
    for (const pre of ['', 'a.', 'b.']) {
      const S = val(`${pre}spend`);
      if (to === 'purchases') {
        const C = val(`${pre}creativeCpp`);
        setVal(`${pre}purchases`, isNum(S) && isNum(C) && C > 0 ? S / C : null);
      } else {
        const P = val(`${pre}purchases`);
        setVal(`${pre}creativeCpp`, isNum(S) && isNum(P) && P > 0 ? S / P : null);
      }
    }
    syncMode();
    update();
  }

  function readCreative(pre) {
    return { spend: val(`${pre}spend`), creativeCpp: val(`${pre}creativeCpp`), purchases: val(`${pre}purchases`) };
  }

  function showErrors(r, pre) {
    const byField = Object.fromEntries(r.errors.map((e) => [e.field, e.message]));
    const keys = pre ? ['spend', 'creativeCpp', 'purchases'] : ['benchmarkCpp', 'spend', 'creativeCpp', 'purchases', 'productionCost', 'margin', 'days'];
    for (const k of keys) {
      // The shared benchmark's errors are shown once, on the main input.
      const msg = byField[k] || '';
      const el = inp(pre + k);
      el.setAttribute('aria-invalid', msg ? 'true' : 'false');
      q(`#${CSS.escape(`${p}-${pre}${k}`)}-err`).textContent = msg;
    }
  }

  function showDerived(r, pre) {
    const d = (k) => q(`#${CSS.escape(`${p}-${pre}${k}`)}-derived`);
    d('creativeCpp').textContent = isNum(r.actualPurchases) && r.inputMode === 'cpp' && r.spend > 0 ? `≈ ${formatNumber(r.actualPurchases)} purchases` : '';
    d('purchases').textContent = r.inputMode === 'purchases' && isNum(r.creativeCpp) ? `≈ ${formatMoney(r.creativeCpp)} per purchase` : '';
  }

  function setMetric(key, value, text, note = '', signed = true) {
    const el = q(`[data-metric="${key}"]`);
    const v = el.querySelector('[data-v]');
    v.textContent = text;
    v.dataset.sign = signed ? signOf(value) : '';
    el.querySelector('[data-n]').textContent = note;
    el.classList.toggle('icy-metric-na', !isNum(value));
  }

  function renderMain(r) {
    const hero = q('[data-hero]');
    hero.textContent = r.valid ? formatSignedNumber(r.icy) : '—';
    hero.dataset.sign = r.valid ? signOf(r.icy) : '';
    q('[data-hero-unit]').textContent = !r.valid
      ? 'Complete the required inputs'
      : r.spend === 0 ? 'no spend to evaluate yet'
      : r.icy > 0 ? 'purchases above benchmark expectations'
      : r.icy < 0 ? 'purchases below benchmark expectations'
      : 'purchases: exactly at benchmark';

    setMetric('expectedPurchases', r.expectedPurchases, formatNumber(r.expectedPurchases), `at ${formatMoney(r.benchmarkCpp)} per purchase`, false);
    setMetric('actualPurchases', r.actualPurchases, formatNumber(r.actualPurchases), isNum(r.creativeCpp) ? `at ${formatMoney(r.creativeCpp)} per purchase` : (r.notes[0] || ''), false);
    setMetric('relativeYield', r.relativeYield, formatPercent(r.relativeYield, { signed: true }), r.valid && r.relativeYield === null ? 'Undefined at zero spend' : 'vs. expected purchases');
    setMetric('cppImprovement', r.cppImprovement, formatPercent(r.cppImprovement, { signed: r.cppImprovement < 0 }), r.cppImprovement === null ? (r.valid ? 'Undefined without purchases' : '') : r.cppImprovement >= 0 ? 'below benchmark cost' : 'above benchmark cost');
    setMetric('mediaSavings', r.mediaSavings, formatMoney(r.mediaSavings), isNum(r.mediaSavings) ? (r.mediaSavings >= 0 ? 'spend avoided at benchmark' : 'excess spend vs. benchmark') : '');
    setMetric('netCreativeValue', r.netCreativeValue, formatMoney(r.netCreativeValue), r.margin === null ? 'Add a contribution margin' : `after ${formatMoney(r.productionCost)} production`);
    setMetric('velocity', r.velocity, isNum(r.velocity) ? formatSignedNumber(r.velocity, 1) : '—', r.days === null ? 'Add days active' : 'purchases per day');
    setMetric('productionReturn', r.productionReturn, formatMultiple(r.productionReturn), r.margin === null ? 'Add margin and production cost' : !(r.productionCost > 0) ? 'Add a production cost above $0' : formatPercent(r.productionReturn));

    q('[data-analysis]').innerHTML = describeResult(r).map((t) => `<p>${esc(t)}</p>`).join('');
    showErrors(r, '');
    showDerived(r, '');
  }

  function renderCompare(cmp) {
    q('[data-shared-b]').textContent = formatMoney(cmp.a.benchmarkCpp);
    const rows = [
      ['Spend', (x) => formatMoney(x.spend)],
      ['Cost per purchase', (x) => formatMoney(x.creativeCpp)],
      ['Expected purchases', (x) => formatNumber(x.expectedPurchases)],
      ['Estimated actual purchases', (x) => formatNumber(x.actualPurchases)],
      ['ICY', (x) => formatSignedNumber(x.icy), (x) => signOf(x.icy), true],
      ['Relative yield', (x) => formatPercent(x.relativeYield, { signed: true }), (x) => signOf(x.relativeYield)],
    ];
    const lead = { 'Cost per purchase': cmp.efficiencyLeader, ICY: cmp.yieldLeader };
    q('[data-cmp-body]').innerHTML = rows.map(([label, f, sg, strong]) => {
      const cell = (k) => {
        const x = cmp[k];
        const win = lead[label] === k ? ' <span class="icy-win">' + (label === 'ICY' ? 'Larger yield' : 'More efficient') + '</span>' : '';
        return `<td data-sign="${sg ? sg(x) : ''}"${strong ? ' class="icy-td-strong"' : ''}>${f(x)}${win}</td>`;
      };
      return `<tr><th scope="row">${label}</th>${cell('a')}${cell('b')}</tr>`;
    }).join('');
    q('[data-cmp-analysis]').innerHTML = describeComparison(cmp).map((t) => `<p>${esc(t)}</p>`).join('');
    showErrors(cmp.a, 'a.');
    showErrors(cmp.b, 'b.');
    showDerived(cmp.a, 'a.');
    showDerived(cmp.b, 'b.');
  }

  function renderCharts() {
    const { r, cmp } = last;
    if (!r) return;
    const width = (el) => Math.max(260, Math.floor(el.clientWidth));

    const ea = q('[data-chart="ea"]');
    ea.innerHTML = chartExpectedActual(width(ea), r);

    const curve = q('[data-chart="curve"]');
    const series = cmp
      ? [{ name: 'Creative A', short: 'A', result: cmp.a, dash: true }, { name: 'Creative B', short: 'B', result: cmp.b }]
      : [{ name: 'This creative', short: '', result: r }];
    q('[data-curve-cap]').textContent = cmp
      ? 'How ICY grows with spend for Creative A and Creative B, each at its current cost per purchase.'
      : 'How ICY changes as spend increases, holding the creative’s cost per purchase constant.';
    const tip = curve.querySelector('.icy-tip');
    const out = chartYieldCurve(width(curve), series);
    curve.innerHTML = out.svg;
    curve.appendChild(tip);
    tip.hidden = true;
    curveScale = out.scale || null;

    if (cmp && cmp.valid) {
      const effEl = q('[data-chart="eff"]'), conEl = q('[data-chart="contrib"]');
      const names = { a: 'Creative A', b: 'Creative B' };
      effEl.innerHTML = chartBars(width(effEl), {
        rows: ['a', 'b'].map((k) => ({ key: k, name: names[k], value: cmp[k].creativeCpp, cls: cmp.efficiencyLeader === k ? 'icy-c-ink' : 'icy-c-expected' })),
        ref: { value: cmp.a.benchmarkCpp, label: `Benchmark ${formatMoney(cmp.a.benchmarkCpp)}` },
        fmt: (v) => formatMoney(v),
        winner: cmp.efficiencyLeader,
        tag: 'Most efficient',
        label: `Bar chart of cost per purchase. Creative A ${formatMoney(cmp.a.creativeCpp)}, Creative B ${formatMoney(cmp.b.creativeCpp)}, benchmark ${formatMoney(cmp.a.benchmarkCpp)}.`,
      });
      conEl.innerHTML = chartBars(width(conEl), {
        rows: ['a', 'b'].map((k) => ({ key: k, name: names[k], value: cmp[k].icy, cls: cmp[k].icy >= 0 ? 'icy-c-posfill' : 'icy-c-negfill' })),
        fmt: (v) => formatSignedNumber(v),
        winner: cmp.yieldLeader,
        tag: cmp.yieldRatio ? `Largest yield · ${formatNumber(cmp.yieldRatio, 1)}×` : 'Largest yield',
        label: `Bar chart of Incremental Creative Yield. Creative A ${formatSignedNumber(cmp.a.icy)} purchases, Creative B ${formatSignedNumber(cmp.b.icy)} purchases.`,
      });
    } else if (cmp) {
      for (const k of ['eff', 'contrib']) q(`[data-chart="${k}"]`).innerHTML = emptyChart(width(q(`[data-chart="${k}"]`)), 120, 'Enter valid inputs for both creatives');
    }
  }

  function onCurveMove(e) {
    const curve = q('[data-chart="curve"]');
    const svg = curve.querySelector('svg');
    if (!curveScale || !svg || !e.target.classList?.contains('icy-c-hit')) return hideTip();
    const { m, pw, xMax, sx, sy, valid } = curveScale;
    const box = svg.getBoundingClientRect();
    const px = Math.max(m.l, Math.min(m.l + pw, e.clientX - box.left));
    const spend = ((px - m.l) / pw) * xMax;
    const cross = svg.querySelector('.icy-c-cross');
    cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
    svg.querySelectorAll('.icy-c-hover').forEach((n) => n.remove());
    const lines = valid.map((d) => {
      const v = yieldAtSpend(spend, d.result.benchmarkCpp, d.result.creativeCpp);
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('class', 'icy-c-hover'); c.setAttribute('cx', px); c.setAttribute('cy', sy(v)); c.setAttribute('r', 3.5);
      svg.appendChild(c);
      return `<div><span>${esc(d.short ? d.name : 'ICY')}</span><b data-sign="${signOf(v)}">${formatSignedNumber(v)}</b></div>`;
    });
    const tip = curve.querySelector('.icy-tip');
    tip.innerHTML = `<div class="icy-tip-h">Spend ${formatMoney(spend)}</div>${lines.join('')}`;
    tip.hidden = false;
    const left = px + 14 + tip.offsetWidth > box.width ? px - 14 - tip.offsetWidth : px + 14;
    tip.style.left = `${left}px`;
    tip.style.top = `${m.t + 6}px`;
    void sx;
  }
  function hideTip() {
    const curve = q('[data-chart="curve"]');
    const tip = curve.querySelector('.icy-tip');
    if (tip) tip.hidden = true;
    const svg = curve.querySelector('svg');
    if (svg) {
      svg.querySelector('.icy-c-cross')?.setAttribute('visibility', 'hidden');
      svg.querySelectorAll('.icy-c-hover').forEach((n) => n.remove());
    }
  }

  function update() {
    const shared = { benchmarkCpp: val('benchmarkCpp'), inputMode: mode() };
    const r = calculate({
      ...shared,
      ...readCreative(''),
      productionCost: val('productionCost'),
      margin: val('margin'),
      days: val('days'),
    });
    renderMain(r);
    let cmp = null;
    const on = compareOn();
    q('.icy-compare').hidden = !on;
    root.classList.toggle('icy-comparing', on);
    if (on) {
      cmp = compareCreatives(readCreative('a.'), readCreative('b.'), { ...shared, margin: r.margin });
      renderCompare(cmp);
    }
    last = { r, cmp };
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
    const text = resultsToText(last.r, last.cmp);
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

  // Events
  const onInput = (e) => { if (e.target.matches('input[type="text"]')) update(); };
  const onChange = (e) => {
    if (e.target.name === `${p}-mode`) switchMode();
    else if (e.target.matches('[data-act="compare"]')) update();
  };
  const onBlur = (e) => {
    const el = e.target;
    if (!el.matches || !el.matches('input[type="text"]')) return;
    const v = parseInput(el.value);
    if (isNum(v)) el.value = fmtField(v, el.dataset.kind === 'days' ? 1 : 2);
  };
  const onClick = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'reset') reset();
    if (act === 'copy') copy();
  };
  root.addEventListener('input', onInput);
  root.addEventListener('change', onChange);
  root.addEventListener('focusout', onBlur);
  root.addEventListener('click', onClick);
  root.addEventListener('pointermove', onCurveMove);
  root.addEventListener('pointerleave', hideTip);
  root.querySelector('form').addEventListener('submit', (e) => e.preventDefault());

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
      root.classList.remove('icy', 'icy-comparing');
    },
  };
}
