// Unit tests for the ICY core math. Run: node --test tools/icy/icy-core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseInput, expectedPurchases, purchasesFromCpp, cppFromPurchases,
  incrementalCreativeYield, relativeYield, cppImprovement, mediaSavings,
  yieldAtSpend, hitRate, marginFromPercent, additionalContribution,
  netCreativeValue, investmentROI, grossMultiple, fullyLoadedCpp,
  breakEvenIcy, breakEvenCpp, breakEvenSpend, maxBreakEvenBudget,
  dailyContribution, paybackDays, netValueAtSpend, roiAtSpend, paybackCurve,
  roiGrid, calculate, simulateInvestment, compareInvestments,
  formatNumber, formatSignedNumber, formatMoney, formatMoneyCompact,
  formatNumberCompact, formatPercent, formatMultiple, formatDays,
  describeInvestment, describeScenario, describeComparison, resultsToText,
} from './icy-core.js';

const close = (actual, expected, eps = 1e-9) =>
  assert.ok(typeof actual === 'number' && Math.abs(actual - expected) < eps, `expected ${expected}, got ${actual}`);

const DEFAULT = {
  productionCost: 20000, adsProduced: 30, winners: 1,
  spend: 500000, benchmarkCpp: 50, creativeCpp: 40,
  marginPerPurchase: 40, days: 90, inputMode: 'cpp', marginMode: 'dollars',
};

const SHOOTS = [
  { name: 'Shoot A', productionCost: 20000, adsProduced: 30, winners: 9, spend: 100000, creativeCpp: 45 },
  { name: 'Shoot B', productionCost: 20000, adsProduced: 30, winners: 3, spend: 250000, creativeCpp: 35 },
  { name: 'Shoot C', productionCost: 20000, adsProduced: 30, winners: 1, spend: 500000, creativeCpp: 30 },
];

/* ---------------- parsing ---------------- */

test('parseInput handles blanks, currency, percent and junk', () => {
  assert.equal(parseInput(''), null);
  assert.equal(parseInput('  '), null);
  assert.equal(parseInput(null), null);
  assert.equal(parseInput(undefined), null);
  assert.equal(parseInput('$500,000'), 500000);
  assert.equal(parseInput('40%'), 40);
  assert.equal(parseInput(' 1,234.5 '), 1234.5);
  assert.equal(parseInput('.5'), 0.5);
  assert.equal(parseInput('−12'), -12);
  assert.equal(parseInput(7), 7);
  assert.ok(Number.isNaN(parseInput('abc')));
  assert.ok(Number.isNaN(parseInput('1e5')));
  assert.ok(Number.isNaN(parseInput(Infinity)));
});

/* ---------------- creative performance ---------------- */

test('expectedPurchases = S / B', () => {
  assert.equal(expectedPurchases(500000, 50), 10000);
  assert.equal(expectedPurchases(0, 50), 0);
  assert.equal(expectedPurchases(100, 0), null);
  assert.equal(expectedPurchases(-1, 50), null);
  assert.equal(expectedPurchases(NaN, 50), null);
});

test('purchasesFromCpp = S / C and cppFromPurchases = S / P', () => {
  assert.equal(purchasesFromCpp(500000, 40), 12500);
  assert.equal(purchasesFromCpp(0, 0), 0);
  assert.equal(purchasesFromCpp(100, 0), null);
  assert.equal(purchasesFromCpp(-5, 40), null);
  assert.equal(cppFromPurchases(500000, 12500), 40);
  assert.equal(cppFromPurchases(100, 0), null);
});

test('ICY, relative yield, CPP improvement and media savings', () => {
  assert.equal(incrementalCreativeYield(12500, 10000), 2500);
  assert.equal(incrementalCreativeYield(8000, 10000), -2000);
  assert.equal(incrementalCreativeYield(null, 10), null);
  close(relativeYield(12500, 10000), 0.25);
  assert.equal(relativeYield(5, 0), null);
  close(cppImprovement(40, 50), 0.2);
  close(cppImprovement(60, 50), -0.2);
  assert.equal(cppImprovement(40, 0), null);
  assert.equal(mediaSavings(12500, 50, 500000), 125000);
  assert.equal(mediaSavings(8000, 50, 500000), -100000);
  assert.equal(mediaSavings(1, 0, 1), null);
  close(yieldAtSpend(250000, 50, 35), 2142.857142857143);
});

test('hitRate = W / A, only when both are valid', () => {
  close(hitRate(1, 30), 1 / 30);
  assert.equal(hitRate(0, 30), 0);
  assert.equal(hitRate(1, 0), null);
  assert.equal(hitRate(31, 30), null);
  assert.equal(hitRate(null, 30), null);
});

/* ---------------- economic return ---------------- */

test('marginFromPercent = AOV × %', () => {
  assert.equal(marginFromPercent(100, 40), 40);
  assert.equal(marginFromPercent(100, 0), 0);
  assert.equal(marginFromPercent(100, 120), null);
  assert.equal(marginFromPercent(null, 40), null);
});

test('additional contribution, net value, ROI and gross multiple', () => {
  assert.equal(additionalContribution(2500, 40), 100000);
  assert.equal(additionalContribution(-100, 40), -4000);
  assert.equal(additionalContribution(2500, null), null);
  assert.equal(netCreativeValue(2500, 40, 20000), 80000);
  assert.equal(netCreativeValue(2500, 40, 0), 100000);
  assert.equal(netCreativeValue(2500, 40, null), null);
  assert.equal(netCreativeValue(-100, 40, 1000), -5000);
  close(investmentROI(2500, 40, 20000), 4);
  assert.equal(investmentROI(2500, 40, 0), null, 'ROI undefined without a production cost');
  close(investmentROI(-100, 40, 1000), -5);
  close(grossMultiple(2500, 40, 20000), 5);
  assert.equal(grossMultiple(2500, 40, 0), null);
});

test('fullyLoadedCpp = (S + K) / P', () => {
  close(fullyLoadedCpp(500000, 20000, 12500), 41.6);
  assert.equal(fullyLoadedCpp(500000, 20000, 0), null);
  assert.equal(fullyLoadedCpp(500000, null, 10), null);
});

/* ---------------- break-even ---------------- */

test('breakEvenIcy = K / M', () => {
  assert.equal(breakEvenIcy(20000, 40), 500);
  assert.equal(breakEvenIcy(0, 40), 0);
  assert.equal(breakEvenIcy(20000, 0), null);
  assert.equal(breakEvenIcy(null, 40), null);
});

test('breakEvenCpp = S / ((S / B) + (K / M))', () => {
  close(breakEvenCpp(500000, 50, 20000, 40), 500000 / 10500);
  assert.equal(breakEvenCpp(500000, 50, 0, 40), 50);
  assert.equal(breakEvenCpp(0, 50, 20000, 40), null);
  assert.equal(breakEvenCpp(500000, 50, 20000, 0), null);
});

test('breakEvenSpend = K / (M × (1/C − 1/B)), only when C < B and M > 0', () => {
  close(breakEvenSpend(20000, 40, 40, 50), 100000, 1e-6);
  assert.equal(breakEvenSpend(20000, 40, 50, 50), null);
  assert.equal(breakEvenSpend(20000, 40, 60, 50), null);
  assert.equal(breakEvenSpend(20000, 0, 40, 50), null);
  assert.equal(breakEvenSpend(0, 40, 40, 50), 0);
});

test('max budget, daily contribution and payback', () => {
  assert.equal(maxBreakEvenBudget(2500, 40), 100000);
  close(dailyContribution(2500, 40, 90), 100000 / 90);
  assert.equal(dailyContribution(2500, 40, 0), null);
  close(paybackDays(20000, 100000 / 90), 18);
  assert.equal(paybackDays(20000, 0), null);
  assert.equal(paybackDays(20000, -5), null);
  assert.equal(paybackDays(0, 10), 0);
});

test('netValueAtSpend and roiAtSpend follow the constant-efficiency line', () => {
  assert.equal(netValueAtSpend(0, 40, 50, 40, 20000), -20000);
  close(netValueAtSpend(100000, 40, 50, 40, 20000), 0, 1e-6);
  close(netValueAtSpend(500000, 40, 50, 40, 20000), 80000, 1e-6);
  close(roiAtSpend(500000, 40, 50, 40, 20000), 4, 1e-9);
  assert.equal(roiAtSpend(500000, 40, 50, 40, 0), null);
  assert.equal(netValueAtSpend(100, 0, 50, 40, 1), null);
});

test('paybackCurve and roiGrid', () => {
  const c = paybackCurve({ C: 40, B: 50, M: 40, K: 20000, maxSpend: 200000, points: 5 });
  assert.equal(c.length, 5);
  assert.equal(c[0].netValue, -20000);
  close(c[2].netValue, 0, 1e-6);
  assert.deepEqual(paybackCurve({ C: 40, B: 50, M: null, K: 1, maxSpend: 1 }), []);
  const g = roiGrid({ spends: [100000, 500000], cpps: [40, 60], B: 50, M: 40, K: 20000 });
  assert.equal(g.length, 2);
  close(g[0][0].roi, 0, 1e-9);
  close(g[0][1].roi, 4, 1e-9);
  assert.ok(g[1][0].roi < -1, 'worse than benchmark loses more than the production cost');
});

/* ---------------- full calculation ---------------- */

test('calculate reproduces the documented default example', () => {
  const r = calculate(DEFAULT);
  assert.equal(r.valid, true);
  assert.deepEqual(r.errors, []);
  assert.equal(r.icy, 2500);
  assert.equal(r.expectedPurchases, 10000);
  assert.equal(r.actualPurchases, 12500);
  assert.equal(r.purchasesEstimated, true);
  close(r.relativeYield, 0.25);
  close(r.cppImprovement, 0.2);
  assert.equal(r.additionalContribution, 100000);
  assert.equal(r.netCreativeValue, 80000);
  close(r.roi, 4);
  close(r.grossMultiple, 5);
  assert.equal(r.mediaSavings, 125000);
  close(r.fullyLoadedCpp, 41.6);
  assert.equal(r.breakEvenIcy, 500);
  close(r.breakEvenCpp, 47.61904761904762);
  close(r.breakEvenSpend, 100000, 1e-6);
  assert.equal(r.maxBreakEvenBudget, 100000);
  close(r.paybackDays, 18);
  close(r.hitRate, 1 / 30);

  assert.equal(formatSignedNumber(r.icy), '+2,500');
  assert.equal(formatNumber(r.expectedPurchases), '10,000');
  assert.equal(formatNumber(r.actualPurchases), '12,500');
  assert.equal(formatPercent(r.relativeYield, { signed: true }), '+25%');
  assert.equal(formatPercent(r.cppImprovement), '20%');
  assert.equal(formatMoney(r.additionalContribution), '$100,000');
  assert.equal(formatMoney(r.netCreativeValue), '$80,000');
  assert.equal(formatPercent(r.roi), '400%');
  assert.equal(formatMultiple(r.grossMultiple), '5×');
  assert.equal(formatMoney(r.mediaSavings), '$125,000');
  assert.equal(formatMoney(r.fullyLoadedCpp), '$41.60');
  assert.equal(formatNumber(r.breakEvenIcy), '500');
  assert.equal(formatMoney(r.breakEvenCpp), '$47.62');
  assert.equal(formatMoney(r.breakEvenSpend), '$100,000');
  assert.equal(formatMoney(r.maxBreakEvenBudget), '$100,000');
  assert.equal(formatDays(r.paybackDays), '18 days');
  assert.equal(formatPercent(r.hitRate), '3.3%');
});

test('calculate accepts strings and purchases mode (actual, not estimated)', () => {
  const r = calculate({ ...DEFAULT, spend: '$500,000', inputMode: 'purchases', creativeCpp: null, purchases: '12,500' });
  assert.equal(r.creativeCpp, 40);
  assert.equal(r.purchasesEstimated, false);
  assert.equal(r.icy, 2500);
});

test('calculate supports margin as a percentage of AOV', () => {
  const r = calculate({ ...DEFAULT, marginMode: 'percent', marginPerPurchase: null, aov: 100, marginPercent: '40%' });
  assert.equal(r.margin, 40);
  assert.equal(r.netCreativeValue, 80000);
  const noAov = calculate({ ...DEFAULT, marginMode: 'percent', aov: null, marginPercent: 40 });
  assert.equal(noAov.margin, null);
  assert.ok(noAov.errors.some((e) => e.field === 'aov'));
  const over = calculate({ ...DEFAULT, marginMode: 'percent', aov: 100, marginPercent: 140 });
  assert.ok(over.errors.some((e) => e.field === 'marginPercent'));
});

test('missing margin leaves economic outputs unavailable but keeps ICY', () => {
  const r = calculate({ ...DEFAULT, marginPerPurchase: '' });
  assert.equal(r.valid, true);
  assert.equal(r.icy, 2500);
  assert.equal(r.mediaSavings, 125000);
  for (const k of ['additionalContribution', 'netCreativeValue', 'roi', 'grossMultiple', 'breakEvenIcy', 'breakEvenCpp', 'breakEvenSpend', 'maxBreakEvenBudget', 'paybackDays']) {
    assert.equal(r[k], null, k);
  }
  close(r.fullyLoadedCpp, 41.6);
  assert.equal(r.hasMargin, false);
});

test('missing production cost leaves cost-based outputs unavailable', () => {
  const r = calculate({ ...DEFAULT, productionCost: null });
  assert.equal(r.additionalContribution, 100000);
  assert.equal(r.netCreativeValue, null);
  assert.equal(r.roi, null);
  assert.equal(r.fullyLoadedCpp, null);
  assert.equal(r.breakEvenIcy, null);
});

test('negative yield: below benchmark, cannot recover through efficiency', () => {
  const r = calculate({ ...DEFAULT, creativeCpp: 62.5 });
  assert.equal(r.icy, -2000);
  assert.equal(r.direction, 'negative');
  assert.equal(r.additionalContribution, -80000);
  assert.equal(r.netCreativeValue, -100000);
  close(r.roi, -5);
  assert.equal(r.breakEvenSpend, null);
  assert.equal(r.canRecoverThroughEfficiency, false);
  close(r.breakEvenCpp, 47.61904761904762, 1e-9, 'break-even CPP still defined');
  assert.equal(r.paybackDays, null);
  assert.equal(r.mediaSavings, -100000);
});

test('zero purchases and zero spend never divide by zero', () => {
  const zp = calculate({ ...DEFAULT, inputMode: 'purchases', purchases: 0 });
  assert.equal(zp.valid, true);
  assert.equal(zp.creativeCpp, null);
  assert.equal(zp.icy, -10000);
  assert.equal(zp.fullyLoadedCpp, null);
  assert.equal(zp.cppImprovement, null);
  assert.ok(zp.notes.length);

  const zs = calculate({ ...DEFAULT, spend: 0 });
  assert.equal(zs.valid, true);
  assert.equal(zs.icy, 0);
  assert.equal(zs.relativeYield, null);
  assert.equal(zs.breakEvenCpp, null);
  assert.equal(zs.netCreativeValue, -20000);
  assert.equal(zs.direction, 'neutral');
});

test('validation errors are reported per field and never throw', () => {
  const blank = calculate({});
  assert.equal(blank.valid, false);
  assert.deepEqual(blank.errors.map((e) => e.field).sort(), ['benchmarkCpp', 'creativeCpp', 'spend']);
  assert.equal(calculate({ ...DEFAULT, benchmarkCpp: 0 }).valid, false);
  assert.equal(calculate({ ...DEFAULT, creativeCpp: 0 }).valid, false);
  assert.equal(calculate({ ...DEFAULT, spend: 'lots' }).valid, false);
  assert.equal(calculate({ ...DEFAULT, spend: -1 }).valid, false);

  const opt = calculate({ ...DEFAULT, winners: 40, days: 0, productionCost: -5, marginPerPurchase: 'x' });
  assert.equal(opt.valid, true, 'bad optional inputs do not block ICY');
  assert.deepEqual(opt.errors.map((e) => e.field).sort(), ['days', 'marginPerPurchase', 'productionCost', 'winners']);
  assert.equal(opt.hitRate, null);
  assert.equal(opt.paybackDays, null);
});

/* ---------------- simulator ---------------- */

test('simulateInvestment computes the requirement for a proposed shoot', () => {
  const s = simulateInvestment({ productionCost: 50000, spend: 1000000, benchmarkCpp: 50, expectedCpp: 45, marginPerPurchase: 40 });
  assert.equal(s.hypothetical, true);
  assert.equal(s.requiredIcy, 1250);
  close(s.requiredCpp, 1000000 / 21250);
  close(s.requiredImprovement, 1 - 1000000 / 21250 / 50);
  assert.equal(formatMoney(s.requiredCpp), '$47.06');
  assert.equal(formatPercent(s.requiredImprovement), '5.9%');
  close(s.icy, 1000000 / 45 - 20000);
  close(s.roi, ((1000000 / 45 - 20000) * 40 - 50000) / 50000);
  const none = simulateInvestment({ productionCost: 50000, spend: 1000000, benchmarkCpp: 50, expectedCpp: 45, marginPerPurchase: 0 });
  assert.equal(none.requiredCpp, null);
});

/* ---------------- comparison ---------------- */

test('compareInvestments reproduces the documented three-shoot table', () => {
  const cmp = compareInvestments(SHOOTS, { benchmarkCpp: 50, marginPerPurchase: 40 });
  const [a, b, c] = cmp.items;
  assert.equal(cmp.valid, true);
  assert.equal(formatPercent(a.hitRate), '30%');
  assert.equal(formatPercent(b.hitRate), '10%');
  assert.equal(formatPercent(c.hitRate), '3.3%');
  assert.equal(formatNumber(a.icy), '222');
  assert.equal(formatNumber(b.icy), '2,143');
  assert.equal(formatNumber(c.icy), '6,667');
  assert.equal(formatMoney(a.netCreativeValue), '−$11,111');
  assert.equal(formatMoney(b.netCreativeValue), '$65,714');
  assert.equal(formatMoney(c.netCreativeValue), '$246,667');
  assert.equal(formatPercent(a.roi), '−55.6%');
  assert.equal(formatPercent(b.roi), '328.6%');
  assert.equal(formatPercent(c.roi), '1,233.3%');
  assert.equal(cmp.highestHitRate, 0);
  assert.equal(cmp.highestRoi, 2);
  assert.equal(cmp.lowestRoi, 0);
  assert.equal(cmp.hitRateParadox, true);
  assert.equal(cmp.highestHitRateHasLowestReturn, true);
});

test('compareInvestments handles names, ties, two shoots and invalid input', () => {
  const two = compareInvestments([{ ...SHOOTS[0], name: '' }, SHOOTS[1]], { benchmarkCpp: 50, marginPerPurchase: 40 });
  assert.equal(two.items.length, 2);
  assert.equal(two.items[0].name, 'Shoot A');
  const tie = compareInvestments([SHOOTS[2], SHOOTS[2]], { benchmarkCpp: 50, marginPerPurchase: 40 });
  assert.equal(tie.highestRoi, null);
  assert.equal(tie.hitRateParadox, false);
  const bad = compareInvestments([SHOOTS[0], { ...SHOOTS[1], creativeCpp: 0 }], { benchmarkCpp: 50 });
  assert.equal(bad.valid, false);
  assert.equal(compareInvestments([...SHOOTS, SHOOTS[0]], { benchmarkCpp: 50 }).items.length, 3, 'capped at three');
});

/* ---------------- formatting ---------------- */

test('number and money formatting', () => {
  assert.equal(formatNumber(0), '0');
  assert.equal(formatNumber(-0.0001), '0');
  assert.equal(formatNumber(2.5), '2.5');
  assert.equal(formatNumber(-1234.6), '−1,235');
  assert.equal(formatNumber(NaN), '—');
  assert.equal(formatSignedNumber(0), '0');
  assert.equal(formatSignedNumber(-150), '−150');
  assert.equal(formatSignedNumber(150), '+150');
  assert.equal(formatNumberCompact(2500), '2.5K');
  assert.equal(formatMoney(50), '$50');
  assert.equal(formatMoney(47.619), '$47.62');
  assert.equal(formatMoney(-11111.1), '−$11,111');
  assert.equal(formatMoney(5000, { signed: true }), '+$5,000');
  assert.equal(formatMoney(null), '—');
  assert.equal(formatMoneyCompact(500000), '$500K');
  assert.equal(formatMoneyCompact(1250000), '$1.25M');
  assert.equal(formatMoneyCompact(-20000), '−$20K');
});

test('percent, multiple and day formatting', () => {
  assert.equal(formatPercent(4), '400%');
  assert.equal(formatPercent(12.333), '1,233.3%');
  assert.equal(formatPercent(-0.5556), '−55.6%');
  assert.equal(formatPercent(0.25, { signed: true }), '+25%');
  assert.equal(formatMultiple(5), '5×');
  assert.equal(formatMultiple(25.6667), '25.67×');
  assert.equal(formatMultiple(-1), '−1×');
  assert.equal(formatDays(18), '18 days');
  assert.equal(formatDays(1), '1 day');
  assert.equal(formatDays(null), '—');
});

/* ---------------- analysis text ---------------- */

test('describeInvestment reproduces the documented example', () => {
  const t = describeInvestment(calculate(DEFAULT));
  assert.equal(t[0], 'Your $20,000 creative investment generated 2,500 purchases above benchmark expectations across $500,000 in media spend.');
  assert.equal(t[1], 'At a contribution margin of $40 per purchase, this represents $100,000 in additional contribution margin and $80,000 in estimated net creative value.');
  assert.equal(t[2], 'Your creative investment generated a 400% estimated return. Despite a creative hit rate of just 3.3%, the shoot generated substantial benchmark-relative economic value.');
  assert.equal(t[3], 'At your observed cost per purchase of $40, approximately $100,000 in media spend was required to recover production costs.');
  assert.ok(t[4].includes('18 days'));
});

test('describeInvestment covers each conditional case', () => {
  const unprofitable = describeInvestment(calculate({ ...DEFAULT, spend: 60000 })).join(' ');
  assert.ok(unprofitable.includes('has not recovered its production cost'));
  assert.ok(unprofitable.includes('would be required'));

  const near = describeInvestment(calculate({ ...DEFAULT, spend: 110000 })).join(' ');
  assert.ok(near.includes('close to break-even'));

  const below = describeInvestment(calculate({ ...DEFAULT, creativeCpp: 62.5 })).join(' ');
  assert.ok(below.includes('fewer purchases than benchmark'));
  assert.ok(below.includes('cannot recover its production costs through the currently observed efficiency advantage'));

  const highHit = describeInvestment(calculate({ ...DEFAULT, winners: 12, spend: 60000 })).join(' ');
  assert.ok(highHit.includes('did not translate into a comparable economic return'));

  const noMargin = describeInvestment(calculate({ ...DEFAULT, marginPerPurchase: null })).join(' ');
  assert.ok(noMargin.includes('Add a contribution margin'));
  assert.ok(noMargin.includes('20% reduction'));

  assert.ok(describeInvestment(calculate({}))[0].startsWith('Enter'));
  assert.ok(describeInvestment(calculate({ ...DEFAULT, spend: 0 }))[0].includes('zero media spend'));
  assert.ok(describeInvestment(calculate({ ...DEFAULT, creativeCpp: 50 }))[0].includes('exactly'));
});

test('describeScenario and describeComparison', () => {
  const s = describeScenario(simulateInvestment({ productionCost: 50000, spend: 1000000, benchmarkCpp: 50, expectedCpp: 45, marginPerPurchase: 40 }));
  assert.ok(s[0].includes('$47.06 per purchase or better'));
  assert.ok(s[0].includes('5.9% improvement'));
  assert.ok(s[0].includes('1,250 purchases'));
  assert.ok(s[1].includes('clear'));
  assert.ok(describeScenario(null)[0].startsWith('Enter'));

  const c = describeComparison(compareInvestments(SHOOTS, { benchmarkCpp: 50, marginPerPurchase: 40 })).join(' ');
  assert.ok(c.includes('Shoot A has the highest hit rate (30%) but the lowest estimated return (−55.6%)'));
  assert.ok(c.includes('Shoot C, with a hit rate of 3.3%'));
  assert.ok(c.includes('1,233.3%'));
});

test('resultsToText includes every section', () => {
  const r = calculate(DEFAULT);
  const txt = resultsToText(r, {
    scenario: simulateInvestment({ productionCost: 50000, spend: 1000000, benchmarkCpp: 50, expectedCpp: 45, marginPerPurchase: 40 }),
    comparison: compareInvestments(SHOOTS, { benchmarkCpp: 50, marginPerPurchase: 40 }),
  });
  assert.ok(txt.includes('Incremental Creative Yield: +2,500 purchases'));
  assert.ok(txt.includes('Estimated actual purchases: 12,500'));
  assert.ok(txt.includes('Creative investment ROI: 400%'));
  assert.ok(txt.includes('Estimated payback period: 18 days'));
  assert.ok(txt.includes('SCENARIO (hypothetical)'));
  assert.ok(txt.includes('Investment ROI: Shoot A −55.6% | Shoot B 328.6% | Shoot C 1,233.3%'));
  assert.ok(!resultsToText(r).includes('COMPARISON'));
});
