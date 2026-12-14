// Unit tests for the ICY core math. Run: node --test tools/icy/
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseInput, expectedPurchases, purchasesFromCpp, cppFromPurchases,
  incrementalCreativeYield, relativeYield, cppImprovement, mediaSavings,
  netCreativeValue, icyVelocity, productionReturn, yieldAtSpend, yieldCurve,
  calculate, compareCreatives, formatNumber, formatSignedNumber, formatMoney,
  formatMoneyCompact, formatNumberCompact, formatPercent, formatMultiple,
  describeResult, describeComparison, resultsToText,
} from './icy-core.js';

const close = (actual, expected, eps = 1e-9) =>
  assert.ok(Math.abs(actual - expected) < eps, `expected ${expected}, got ${actual}`);

const DEFAULT = {
  spend: 250000, benchmarkCpp: 50, creativeCpp: 30,
  productionCost: 5000, margin: 40, days: 90, inputMode: 'cpp',
};

test('parseInput handles blanks, currency strings and junk', () => {
  assert.equal(parseInput(''), null);
  assert.equal(parseInput('   '), null);
  assert.equal(parseInput(null), null);
  assert.equal(parseInput(undefined), null);
  assert.equal(parseInput('$250,000'), 250000);
  assert.equal(parseInput(' 1,234.5 '), 1234.5);
  assert.equal(parseInput('.5'), 0.5);
  assert.equal(parseInput('-12'), -12);
  assert.equal(parseInput('−12'), -12);
  assert.equal(parseInput(42), 42);
  assert.ok(Number.isNaN(parseInput('abc')));
  assert.ok(Number.isNaN(parseInput('1e5')));
  assert.ok(Number.isNaN(parseInput('1.2.3')));
  assert.ok(Number.isNaN(parseInput(Infinity)));
});

test('expectedPurchases = S / B', () => {
  assert.equal(expectedPurchases(250000, 50), 5000);
  assert.equal(expectedPurchases(0, 50), 0);
  assert.equal(expectedPurchases(100, 0), null);
  assert.equal(expectedPurchases(100, -5), null);
  assert.equal(expectedPurchases(-1, 50), null);
  assert.equal(expectedPurchases(NaN, 50), null);
});

test('purchasesFromCpp = S / C', () => {
  close(purchasesFromCpp(250000, 30), 8333.333333333334);
  assert.equal(purchasesFromCpp(0, 30), 0);
  assert.equal(purchasesFromCpp(0, 0), 0);
  assert.equal(purchasesFromCpp(100, 0), null);
  assert.equal(purchasesFromCpp(100, null), null);
  assert.equal(purchasesFromCpp(-100, 30), null);
});

test('cppFromPurchases = S / P', () => {
  assert.equal(cppFromPurchases(250000, 5000), 50);
  assert.equal(cppFromPurchases(0, 10), 0);
  assert.equal(cppFromPurchases(100, 0), null);
  assert.equal(cppFromPurchases(100, -1), null);
});

test('incrementalCreativeYield = P − E, supports negatives', () => {
  close(incrementalCreativeYield(8333.333333333334, 5000), 3333.333333333334);
  assert.equal(incrementalCreativeYield(4000, 5000), -1000);
  assert.equal(incrementalCreativeYield(null, 5000), null);
  assert.equal(incrementalCreativeYield(5000, null), null);
});

test('relativeYield = P / E − 1', () => {
  close(relativeYield(8333.333333333334, 5000), 2 / 3);
  assert.equal(relativeYield(0, 5000), -1);
  assert.equal(relativeYield(100, 0), null);
  assert.equal(relativeYield(null, 10), null);
});

test('cppImprovement = 1 − C / B', () => {
  close(cppImprovement(30, 50), 0.4);
  close(cppImprovement(75, 50), -0.5);
  assert.equal(cppImprovement(30, 0), null);
  assert.equal(cppImprovement(null, 50), null);
});

test('mediaSavings = P × B − S', () => {
  close(mediaSavings(250000 / 30, 50, 250000), 166666.66666666669, 1e-6);
  assert.equal(mediaSavings(4000, 50, 250000), -50000);
  assert.equal(mediaSavings(0, 50, 0), 0);
  assert.equal(mediaSavings(100, 0, 1000), null);
});

test('netCreativeValue = ICY × M − K', () => {
  close(netCreativeValue(10000 / 3, 40, 5000), 128333.33333333336, 1e-6);
  assert.equal(netCreativeValue(100, 40), 4000);
  assert.equal(netCreativeValue(100, 40, null), 4000);
  assert.equal(netCreativeValue(-100, 40, 1000), -5000);
  assert.equal(netCreativeValue(100, null, 1000), null);
  assert.equal(netCreativeValue(100, -1, 0), null);
  assert.equal(netCreativeValue(100, 40, -1), null);
});

test('icyVelocity = ICY / D', () => {
  close(icyVelocity(10000 / 3, 90), 37.03703703703704);
  assert.equal(icyVelocity(100, 0), null);
  assert.equal(icyVelocity(100, null), null);
  assert.equal(icyVelocity(-90, 30), -3);
});

test('productionReturn = (ICY × M − K) / K', () => {
  close(productionReturn(10000 / 3, 40, 5000), 25.666666666666668);
  assert.equal(productionReturn(100, 40, 0), null);
  assert.equal(productionReturn(100, null, 1000), null);
  assert.equal(productionReturn(0, 40, 1000), -1);
});

test('yieldAtSpend and yieldCurve hold cost per purchase constant', () => {
  close(yieldAtSpend(5000, 50, 20), 150);
  close(yieldAtSpend(250000, 50, 35), 2142.857142857143, 1e-9);
  const curve = yieldCurve(50, 30, 500000, 11);
  assert.equal(curve.length, 11);
  assert.equal(curve[0].spend, 0);
  assert.equal(curve[0].icy, 0);
  assert.equal(curve[10].spend, 500000);
  close(curve[5].icy, 10000 / 3, 1e-9);
  // linear: equal steps add equal yield
  close(curve[2].icy - curve[1].icy, curve[9].icy - curve[8].icy, 1e-9);
  assert.deepEqual(yieldCurve(0, 30, 100), []);
  assert.deepEqual(yieldCurve(50, 0, 100), []);
  assert.deepEqual(yieldCurve(50, 30, 0), []);
  // worse than benchmark slopes down
  assert.ok(yieldCurve(50, 80, 1000, 3)[2].icy < 0);
});

test('calculate reproduces the documented default example', () => {
  const r = calculate(DEFAULT);
  assert.equal(r.valid, true);
  assert.equal(r.direction, 'positive');
  assert.equal(r.errors.length, 0);
  assert.equal(r.expectedPurchases, 5000);
  close(r.actualPurchases, 8333.333333333334);
  close(r.icy, 3333.333333333334);
  close(r.relativeYield, 2 / 3);
  close(r.cppImprovement, 0.4);
  close(r.mediaSavings, 166666.6666666667, 1e-6);
  close(r.netCreativeValue, 128333.3333333333, 1e-6);
  close(r.velocity, 37.03703703703704);
  close(r.productionReturn, 25.666666666666668);

  assert.equal(formatSignedNumber(r.icy), '+3,333');
  assert.equal(formatNumber(r.expectedPurchases), '5,000');
  assert.equal(formatNumber(r.actualPurchases), '8,333');
  assert.equal(formatPercent(r.relativeYield, { signed: true }), '+66.7%');
  assert.equal(formatPercent(r.cppImprovement), '40%');
  assert.equal(formatMoney(r.mediaSavings), '$166,667');
  assert.equal(formatMoney(r.netCreativeValue), '$128,333');
  assert.equal(formatNumber(r.velocity, 1), '37.0');
  assert.equal(formatMultiple(r.productionReturn), '25.67×');
});

test('calculate accepts string inputs', () => {
  const r = calculate({ ...DEFAULT, spend: '$250,000', benchmarkCpp: '50', creativeCpp: '30.00' });
  close(r.icy, 3333.333333333334);
});

test('calculate in purchases mode derives cost per purchase', () => {
  const r = calculate({ ...DEFAULT, inputMode: 'purchases', creativeCpp: null, purchases: 8000 });
  assert.equal(r.creativeCpp, 31.25);
  assert.equal(r.icy, 3000);
  close(r.cppImprovement, 0.375);
  assert.equal(r.mediaSavings, 150000);
});

test('calculate handles zero purchases without dividing by zero', () => {
  const r = calculate({ ...DEFAULT, inputMode: 'purchases', purchases: 0 });
  assert.equal(r.valid, true);
  assert.equal(r.creativeCpp, null);
  assert.equal(r.cppImprovement, null);
  assert.equal(r.icy, -5000);
  assert.equal(r.relativeYield, -1);
  assert.equal(r.mediaSavings, -250000);
  assert.equal(r.direction, 'negative');
  assert.ok(r.notes.length > 0);
});

test('calculate handles zero spend', () => {
  const r = calculate({ ...DEFAULT, spend: 0 });
  assert.equal(r.valid, true);
  assert.equal(r.expectedPurchases, 0);
  assert.equal(r.actualPurchases, 0);
  assert.equal(r.icy, 0);
  assert.equal(r.relativeYield, null);
  assert.equal(r.mediaSavings, 0);
  assert.equal(r.direction, 'neutral');
  close(r.velocity, 0);
});

test('calculate reports negative yield', () => {
  const r = calculate({ ...DEFAULT, creativeCpp: 62.5 });
  assert.equal(r.icy, -1000);
  assert.equal(r.direction, 'negative');
  close(r.relativeYield, -0.2);
  close(r.cppImprovement, -0.25);
  assert.equal(r.mediaSavings, -50000);
  assert.equal(r.netCreativeValue, -45000);
});

test('calculate validates required inputs and never throws', () => {
  const zeroB = calculate({ ...DEFAULT, benchmarkCpp: 0 });
  assert.equal(zeroB.valid, false);
  assert.equal(zeroB.icy, null);
  assert.ok(zeroB.errors.some((e) => e.field === 'benchmarkCpp'));

  const zeroC = calculate({ ...DEFAULT, creativeCpp: 0 });
  assert.equal(zeroC.valid, false);
  assert.ok(zeroC.errors.some((e) => e.field === 'creativeCpp'));

  const blank = calculate({});
  assert.equal(blank.valid, false);
  assert.deepEqual(blank.errors.map((e) => e.field).sort(), ['benchmarkCpp', 'creativeCpp', 'spend']);

  const junk = calculate({ ...DEFAULT, spend: 'lots' });
  assert.equal(junk.valid, false);
  assert.ok(junk.errors.some((e) => e.field === 'spend'));

  const neg = calculate({ ...DEFAULT, spend: -5 });
  assert.equal(neg.valid, false);
});

test('calculate treats optional inputs as optional', () => {
  const r = calculate({ ...DEFAULT, productionCost: null, margin: null, days: '' });
  assert.equal(r.valid, true);
  assert.equal(r.productionCost, 0);
  assert.equal(r.netCreativeValue, null);
  assert.equal(r.velocity, null);
  assert.equal(r.productionReturn, null);

  const noK = calculate({ ...DEFAULT, productionCost: 0 });
  close(noK.netCreativeValue, (10000 / 3) * 40, 1e-6);
  assert.equal(noK.productionReturn, null, 'return needs a production cost above zero');

  const badOpt = calculate({ ...DEFAULT, margin: 'x', days: 0, productionCost: -1 });
  assert.equal(badOpt.valid, true, 'bad optional inputs do not block the core result');
  assert.deepEqual(badOpt.errors.map((e) => e.field).sort(), ['days', 'margin', 'productionCost']);
  assert.equal(badOpt.netCreativeValue, null);
  assert.equal(badOpt.velocity, null);
});

test('compareCreatives reproduces the documented comparison', () => {
  const cmp = compareCreatives(
    { spend: 5000, creativeCpp: 20 },
    { spend: 250000, creativeCpp: 35 },
    { benchmarkCpp: 50, inputMode: 'cpp' },
  );
  assert.equal(cmp.valid, true);
  assert.equal(cmp.a.expectedPurchases, 100);
  assert.equal(cmp.b.expectedPurchases, 5000);
  assert.equal(cmp.a.actualPurchases, 250);
  close(cmp.b.actualPurchases, 7142.857142857143);
  assert.equal(cmp.a.icy, 150);
  close(cmp.b.icy, 2142.857142857143);
  assert.equal(formatNumber(cmp.b.actualPurchases), '7,143');
  assert.equal(formatSignedNumber(cmp.b.icy), '+2,143');
  assert.equal(cmp.efficiencyLeader, 'a');
  assert.equal(cmp.yieldLeader, 'b');
  close(cmp.yieldRatio, 14.285714285714286);
  assert.equal(formatNumber(cmp.yieldRatio, 1), '14.3');
  close(cmp.yieldDifference, 1992.857142857143);
  assert.equal(cmp.efficiencyMatchesContribution, false);
  assert.equal(cmp.valueDifference, null);
});

test('compareCreatives handles ties, negatives, margins and invalid input', () => {
  const tie = compareCreatives({ spend: 1000, creativeCpp: 40 }, { spend: 1000, creativeCpp: 40 }, { benchmarkCpp: 50 });
  assert.equal(tie.efficiencyLeader, 'tie');
  assert.equal(tie.yieldLeader, 'tie');
  assert.equal(tie.efficiencyMatchesContribution, null);

  const mixed = compareCreatives({ spend: 1000, creativeCpp: 100 }, { spend: 1000, creativeCpp: 25 }, { benchmarkCpp: 50, margin: 10 });
  assert.equal(mixed.a.icy, -10);
  assert.equal(mixed.b.icy, 20);
  assert.equal(mixed.yieldRatio, null, 'no ratio when one yield is negative');
  assert.equal(mixed.efficiencyMatchesContribution, true);
  assert.equal(mixed.valueDifference, 300);

  const bad = compareCreatives({ spend: 1000, creativeCpp: 0 }, { spend: 1000, creativeCpp: 25 }, { benchmarkCpp: 50 });
  assert.equal(bad.valid, false);
  assert.equal(bad.yieldLeader, null);
});

test('number formatting', () => {
  assert.equal(formatNumber(0), '0');
  assert.equal(formatNumber(-0.0001), '0');
  assert.equal(formatNumber(2.5), '2.5');
  assert.equal(formatNumber(3), '3');
  assert.equal(formatNumber(-1234.6), '−1,235');
  assert.equal(formatNumber(NaN), '—');
  assert.equal(formatNumber(null), '—');
  assert.equal(formatSignedNumber(0), '0');
  assert.equal(formatSignedNumber(-150), '−150');
  assert.equal(formatSignedNumber(150), '+150');
  assert.equal(formatSignedNumber(37.037, 1), '+37.0');
  assert.equal(formatNumberCompact(2500), '2.5K');
  assert.equal(formatNumberCompact(-1200000), '−1.2M');
  assert.equal(formatNumberCompact(12.34), '12.3');
});

test('money, percent and multiple formatting', () => {
  assert.equal(formatMoney(50), '$50');
  assert.equal(formatMoney(31.25), '$31.25');
  assert.equal(formatMoney(166666.67), '$166,667');
  assert.equal(formatMoney(-5000), '−$5,000');
  assert.equal(formatMoney(5000, { signed: true }), '+$5,000');
  assert.equal(formatMoney(Infinity), '—');
  assert.equal(formatMoneyCompact(250000), '$250K');
  assert.equal(formatMoneyCompact(1500000), '$1.5M');
  assert.equal(formatMoneyCompact(0), '$0');
  assert.equal(formatPercent(0.4), '40%');
  assert.equal(formatPercent(-0.2, { signed: true }), '−20%');
  assert.equal(formatPercent(0.6667, { signed: true }), '+66.7%');
  assert.equal(formatPercent(25.6667), '2,566.7%');
  assert.equal(formatPercent(null), '—');
  assert.equal(formatMultiple(25.666666), '25.67×');
  assert.equal(formatMultiple(-1), '−1.00×');
});

test('describeResult matches the documented positive and negative copy', () => {
  const pos = describeResult(calculate(DEFAULT));
  assert.equal(
    pos[0],
    'At $250,000 in media spend, this creative generated an estimated 3,333 more purchases than expected at your $50 cost per purchase benchmark. Its 40% improvement in purchase efficiency produced approximately $166,667 in benchmark-equivalent media savings.',
  );
  assert.ok(pos.some((p) => p.includes('$128,333') && p.includes('25.67×')));
  assert.ok(pos.some((p) => p.includes('+37.0 benchmark-relative purchases per day')));

  const neg = describeResult(calculate({ ...DEFAULT, creativeCpp: 62.5 }));
  assert.equal(
    neg[0],
    'This creative generated fewer purchases than expected at your benchmark cost per purchase. Its negative Incremental Creative Yield quantifies the magnitude of that performance deficit.',
  );
  assert.ok(neg[1].includes('shortfall of 1,000'));

  assert.equal(describeResult(calculate({})).length, 1);
  assert.ok(describeResult(calculate({ ...DEFAULT, spend: 0 }))[0].includes('zero spend'));
  assert.ok(describeResult(calculate({ ...DEFAULT, creativeCpp: 50 }))[0].includes('exactly'));
});

test('describeComparison explains efficiency versus contribution', () => {
  const cmp = compareCreatives({ spend: 5000, creativeCpp: 20 }, { spend: 250000, creativeCpp: 35 }, { benchmarkCpp: 50 });
  const text = describeComparison(cmp).join(' ');
  assert.ok(text.includes('Creative A has superior purchase efficiency: $20 per purchase versus $35'));
  assert.ok(text.includes('Creative B has greater absolute yield: +2,143'));
  assert.ok(text.includes('difference of 1,993'));
  assert.ok(text.includes('14.3 times'));
  assert.ok(text.includes('did not translate into higher contribution'));
});

test('resultsToText includes the headline numbers', () => {
  const r = calculate(DEFAULT);
  const cmp = compareCreatives({ spend: 5000, creativeCpp: 20 }, { spend: 250000, creativeCpp: 35 }, { benchmarkCpp: 50 });
  const txt = resultsToText(r, cmp);
  assert.ok(txt.includes('Incremental Creative Yield: +3,333 purchases'));
  assert.ok(txt.includes('Creative production return: 25.67× (2,566.7%)'));
  assert.ok(txt.includes('ICY: A +150 | B +2,143'));
  assert.ok(!resultsToText(r).includes('Comparison'));
});
