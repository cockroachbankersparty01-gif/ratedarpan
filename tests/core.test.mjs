import test from 'node:test';
import assert from 'node:assert/strict';
import { readTenures, covers, readDeposits, readComparison, readLowestLoan, readRange, judge, checkDeposit, checkLoan, checkAll, sortRates, isLive, emi, grow, plain } from '../core.mjs';
import { bankPage } from './bank-page.mjs';

test('tenures: only rows that cover the exact term are used', () => {
  for (const [t, d, want] of [
    ['12 months to 12 months 1 day < 15 months 2 slabs at this rate', 365, true], ['36 months < 60 months', 1095, true], ['36 months < 60 months', 1825, false],
    ['60 months to <= 120 months', 1825, true], ['Above 2 Years and upto 3 Years', 1095, true], ['Above 3 years to 5 years Callable', 1095, false],
    ['Above 3 years to 5 years', 1825, true], ['889 days to less than 5 years', 1095, true], ['889 days to less than 5 years', 1825, false],
    ['365 days/ One Year Callable Below ₹3 crore (retail)', 365, true], ['2 Years 1 day to < 2 Year 11 Months', 1095, false], ['2 Years 11 Months 1 day <= 3 Year', 1095, true],
    ['3 year 1 day to 5 years', 1095, false], ['3 years and above but less than 4 years', 1095, true], ['5 years and above upto and inclusive of 10 years', 1825, true],
    ['1,205 days to 5 years', 1825, true], ['271 days & above and less than 1 year', 365, false], ['1 Year', 365, true], ['444 days', 365, false], ['no tenure here', 365, false],
  ]) assert.equal(covers(t, d), want, `${t} / ${d}`);
});

const NOW = Date.UTC(2026, 11, 31);

test('deposit page: reads retail rates and ignores large and no-withdrawal deposits', () => {
  const r = readDeposits(bankPage(), NOW);
  assert.deepEqual(r.g, [7.5, 7, 7.25, 7]); assert.deepEqual(r.s, [8, 7.5, 7.75, 7.75]);
  assert.equal(new Date(r.ver).toISOString().slice(0, 10), '2026-12-30'); assert.deepEqual(r.repo, { r: 6, t: '+50 bps, 4 Dec' });
});
test('deposit page: an empty, blocked or changed page gives nothing, not zeros', () => {
  for (const h of ['', '<h1>Access denied</h1>', '<table><tr><td>Yes (this bank)</td><td>–</td></tr></table>']) assert.equal(readDeposits(h, NOW), null);
});
test('comparison table and loan pages', () => {
  const names = new Map([[plain('Bank of Baroda'), 'bob'], [plain('YES Bank'), 'yes']]);
  const m = readComparison('<table><tr><td>Bank of Baroda</td><td>6.95</td><td>555 days</td><td>6.25</td><td>6.25</td><td>6.30</td></tr><tr><td>Yes Bank</td><td>–</td><td>x</td><td>1</td></tr></table>', names);
  assert.deepEqual(m.get('bob'), [6.95, 6.25, 6.25, 6.3]); assert.equal(m.has('yes'), false);
  assert.equal(readLowestLoan('Home loan <b>9.15%</b> Lowest published rate. Rates checked 30 Dec 2026', 'Home loan', NOW).min, 9.15);
  assert.equal(readLowestLoan('Home loan coming soon', 'Home loan', NOW), null);
  assert.deepEqual(readRange('<title>HDFC (Dec 2026): 10.65%–26.00%</title>'), { min: 10.65, max: 26 });
  assert.equal(readRange('<title>12.00%–9.00%</title>'), null);
});
test('checks: rejects nulls, negatives, NaN, text and impossible rates', () => {
  for (const v of [null, undefined, NaN, -1, 0, 12.5, '7', Infinity]) assert.equal(judge('fd', 7, v).use, false, String(v));
  assert.equal(judge('fd', 7, 7.25).use, true); assert.equal(judge('personal', 30, 36).hold, true);
});
test('checks: a jump of more than 2 points waits for a second source or a second run', () => {
  assert.equal(judge('fd', 5, 7.85).hold, true); assert.equal(judge('fd', 5, 7).use, true);
  assert.equal(judge('fd', 5, 7.85, { second: 7.85 }).use, true); assert.equal(judge('fd', 5, 7.85, { second: 5 }).hold, true);
  assert.equal(judge('fd', 5, 7.85, { heldBefore: 7.85 }).use, true);
});
test('tenures: special tenures are kept, other deposits are not, and labels are tidy', () => {
  const r = (n, g, s, x = '', cap = 'Below ₹3 crore (retail)') => [n, g, s, '–', cap, '14 Dec 2026 ' + x, 'official'];
  assert.deepEqual(readTenures([r('1 year Callable', '6.45%', '6.95%'), r('1100 days 1100-day Special', '7.00%', '7.50%'), r('36 months < 60 months Callable', '6.50%', '7.00%'), r('36 months < 60 months Callable', '6.50%', '7.00%'),
    r('400 days Non-callable', '7.90%', '8.40%'), r('5 years Tax saver', '6.85%', '7.35%'), r('1 year', '7.10%', '7.60%', '', '₹3 crore to below ₹5 crore'), r('2 years', '6.90%', '6.40%'), r('Tenure', '6.90%', '7.40%')]),
  [['1 year', 6.45, 6.95], ['1100 days Special', 7, 7.5], ['36 months to under 60 months', 6.5, 7]]);
});
test('checks: a changed rate waits if Gemini read the page differently, unless something else confirms it', () => {
  assert.equal(judge('fd', 6.5, 7, { reader: 6.75 }).hold, true); assert.equal(judge('fd', 6.5, 7, { reader: 7 }).use, true); assert.equal(judge('fd', 6.5, 7, {}).use, true);
  assert.equal(judge('fd', 6.5, 7, { reader: 6.75, second: 7 }).use, true); assert.equal(judge('fd', 7, 7, { reader: 6.75 }).use, true);
});
test('checks: senior is never below general, and a loan range is never upside down', () => {
  assert.equal(checkDeposit({ g: [7, 6.5, 6.3, 6], s: [7.5, 7, 6.8, 6.5] }).length, 0);
  assert.match(checkDeposit({ g: [7, 6.5, 6.3, 6], s: [7.5, 6.4, 6.8, 6.5] })[0], /senior/);
  assert.match(checkDeposit({ g: [6, 6.5, 6.3, 6], s: [7.5, 7, 6.8, 6.5] })[0], /best rate/);
  assert.ok(checkDeposit({ g: [7, 6.5, NaN, 6], s: [7.5, 7, 6.8, 6.5] }).length); assert.ok(checkDeposit(undefined).length);
  assert.equal(checkLoan('home', { r: 8.6, m: 14.05 }).length, 0); assert.equal(checkLoan('home', { r: 8.6, m: 0 }).length, 0);
  assert.ok(checkLoan('home', { r: 8.6, m: 8 }).length); assert.ok(checkLoan('home', { r: null }).length); assert.ok(checkAll({}).length);
});
test('sorting: deposits high to low, loans low to high, ties by name, input untouched', () => {
  const rows = [['C', 7], ['B', 8], ['A', 7]].map(([n, r]) => ({ b: { n }, r })), names = o => sortRates(rows, o).map(x => x.b.n).join('');
  assert.equal(names('high'), 'BAC'); assert.equal(names('low'), 'ACB'); assert.equal(rows[0].b.n, 'C');
});
test('badge: live only if read in the latest check, and the check is recent', () => {
  const t = NOW; assert.equal(isLive({ seen: t }, t, t + 1), true); assert.equal(isLive({ seen: t - 1 }, t, t + 1), false);
  assert.equal(isLive({ seen: t }, t, t + 10 * 864e5), false); assert.equal(isLive({ seen: t }, t, t + 7 * 864e5), true); assert.equal(isLive({}, t, t), false);
});
test('calculators', () => {
  assert.equal(Math.round(grow(100000, 6.5, 12)), 106660); assert.equal(Math.round(emi(5000000, 9.25, 240)), 45793); assert.equal(emi(1200, 0, 12), 100);
});
