// Shared by the app (index.html), the updater (update.mjs) and the tests. No dependencies.

export const TENURES = [0, 365, 1095, 1825]; // best rate, 1, 3 and 5 years, in days
export const LIMITS = { fd: [2, 12], home: [5, 20], car: [5, 25], personal: [6, 40], edu: [4.5, 25], lap: [5, 30] };
export const JUMP = 2; // a move of more than 2 points is held for review

// ---- Money ----
export const grow = (p, r, months) => p * (1 + r / 400) ** (months / 3);
export const emi = (p, r, months) => { const i = r / 1200; return i ? p * i * (1 + i) ** months / ((1 + i) ** months - 1) : p / months; };

// ---- Sorting: deposits high to low, loans low to high, ties by name ----
export const sortRates = (rows, order) => rows.slice().sort((x, y) => (order === 'high' ? y.r - x.r : x.r - y.r) || x.b.n.localeCompare(y.b.n));

// ---- Is this rate from the latest check, or an earlier one that was kept? ----
export const isLive = (e, updated, now = Date.now()) => !!e.seen && e.seen === updated && now - updated < 9 * 864e5;

// ---- Reading pages ----
export const text = h => h.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/\s+/g, ' ').trim();
export const table = h => [...h.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)].map(m => [...m[0].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => text(c[1])));
export const num = c => { const m = /^(\d{1,2}(?:\.\d+)?)\s*%?$/.exec((c || '').trim()); return m ? +m[1] : null; };
export const plain = s => s.toLowerCase().replace(/j ?& ?k\b/g, 'jammu kashmir').replace(/\bsfb\b/g, 'small finance').replace(/\bsbi\b/g, 'state of').replace(/^pnb$/, 'punjab national').replace(/&/g, ' ')
  .replace(/\b(limited|ltd|bank|india|the|company|and)\b|[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
export const readDate = (s, now = Date.now()) => { const d = s ? Date.parse(s.replace('Sept', 'Sep') + ' 12:00 UTC') : NaN; return d <= now + 864e5 ? d : 0; };

// Does a printed tenure, such as "36 months < 60 months", cover this many days?
const DUR = String.raw`(?:\d+\s*-?\s*(?:years?|yrs?|months?|days?)\s*(?:and\s+)?)+`;
const WORDS = { one: 1, two: 2, three: 3, five: 5 };
const days = d => [...d.matchAll(/(\d+)\s*-?\s*(y|m|d)/gi)].reduce((a, m) => a + m[1] * { y: 365, m: 365 / 12, d: 1 }[m[2].toLowerCase()], 0);
export function covers(t, T) {
  t = t.toLowerCase().replace(/(\d),(\d{3})/g, '$1$2').replace(/\b(one|two|three|five)\b/g, w => WORDS[w]).replace(/\d+ slabs? at this rate.*/, '').replace(/\b(non-)?callable.*/, '');
  if (/365 days\s*\/\s*1 year/.test(t)) return T === 365;
  const p = [...t.matchAll(new RegExp(DUR, 'g'))]; if (!p.length) return false;
  const near = 0.6, lo = days(p[0][0]), pre = t.slice(0, p[0].index), post = t.slice(p[0].index + p[0][0].length);
  if (p.length === 1) {
    if (/up ?to|less|below|<|within/.test(pre)) return T <= lo + near;
    if (/above|over|more|onwards|>/.test(pre + post)) return T >= lo - near;
    return Math.abs(T - lo) < near;
  }
  const last = p.at(-1), hi = days(last[0]), mid = t.slice(p[0].index + p[0][0].length, last.index);
  const loOpen = /(above|over|more than|>)(?!\s*=)/.test(pre), hiOpen = /less|below|<(?!\s*=)|before/.test(mid);
  return (loOpen ? T > lo + near : T >= lo - near) && (hiOpen ? T < hi - near : T <= hi + near);
}

// Every ordinary tenure on a bank's page, special tenures included: [tenure, general, senior].
// A row is left out if it is not for deposits below 3 crore, or its figures cannot be right.
const CAP = /^(?:below|less than|up to|upto) ₹ ?3(?:\.0+)? ?(?:crore|cr)/i;
export function readTenures(rows) {
  const out = [], seen = new Set();
  for (const c of rows) {
    const g = num(c[1]), s = num(c[2]);
    if (c.length < 5 || !g || !s || s < g || s > LIMITS.fd[1] || !c.slice(2).some(x => CAP.test(x)) || /non-callable|tax|green/i.test(c[0] + ' ' + c.slice(2).join(' '))) continue;
    const name = c[0].replace(/\s*\d+ slabs? at this rate.*/i, '').replace(/\s*\bcallable\b.*/i, '').replace(/\s*<\s*=\s*/g, ' to ').replace(/(\S)\s*<\s*/g, '$1 to under ').replace(/^(\d+ days) \d+[- ]days?\b/i, '$1').replace(/[\s·,(–-]+$/, '').slice(0, 60);
    const key = [name, g, s].join('|'); if (!/\d/.test(name) || seen.has(key)) continue;
    seen.add(key); out.push([name, g, s]);
  }
  return out;
}
// A bank's own fixed deposit page. Returns null if the page does not hold what is expected.
export function readDeposits(h, now) {
  const t = text(h), rows = table(h);
  const own = rows.find(c => /\(this bank\)/i.test(c[0] || ''))?.slice(1).map(num);
  if (!own?.[0]) return null;
  // Ordinary retail deposits only: no large deposits, special schemes, tax-saver or no-withdrawal deposits.
  const retail = rows.filter(c => c.length >= 5 && num(c[1]) && c.slice(2).some(x => CAP.test(x)) && !/non-callable|tax|green|scheme|special/i.test(c[0] + ' ' + c.slice(2).join(' ')));
  const n = m => m ? +m[1] : null;
  const g = [n(t.match(/Best general rate (\d+\.\d+)%/i)), own[0], own[2], own[3]], s = [n(t.match(/Best senior rate (\d+\.\d+)%/i)), own[4], null, null];
  const clash = [];
  for (const k of [1, 2, 3]) {
    const v = [...new Set(retail.filter(c => covers(c[0], TENURES[k]) && num(c[2]) && num(c[1]) === g[k]).map(c => num(c[2])))];
    if (v.length === 1) { if (s[k] && s[k] !== v[0]) clash.push(k); s[k] = v[0]; }
  }
  const repo = t.match(/Repo (\d\.\d\d)% \(([^)]{4,30})\)/);
  return { g, s, clash, rows: readTenures(rows), ver: Math.max(0, ...retail.map(c => readDate(c.join(' ').match(/verified (\d{1,2} \w{3,4} \d{4})/)?.[1], now))), repo: repo && { r: +repo[1], t: repo[2] } };
}
// The comparison site's table: bank, highest rate, its tenure, 1, 3 and 5 years.
export function readComparison(h, names) {
  const out = new Map();
  for (const c of table(h)) {
    const id = names.get(plain(c[0] || '')); if (!id || out.has(id)) continue;
    const v = c.slice(1).map(num);
    const r = v.length >= 5 && v[0] && v[1] === null && v[2] && v[3] && v[4] ? [v[0], v[2], v[3], v[4]] : v.length >= 4 && v[0] && v[1] && v[2] && v[3] ? v.slice(0, 4) : null;
    if (r && r[0] >= Math.max(...r.slice(1))) out.set(id, r);
  }
  return out;
}
export function readLowestLoan(h, label, now) {
  const t = text(h), m = t.match(new RegExp(`\\b${label} (\\d+\\.\\d+)% Lowest published rate`, 'i'));
  return m ? { min: +m[1], ver: readDate(t.match(/Rates checked (\d{1,2} \w{3,4} \d{4})/)?.[1], now) } : null;
}
// The page title of a loan page holds the full range, such as "8.35%–11.25%".
export function readRange(h) { const m = text(h.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').match(/(\d+\.\d+)%\s*[–-]\s*(\d+\.\d+)%/); return m && +m[1] <= +m[2] ? { min: +m[1], max: +m[2] } : null; }

// ---- Checks ----
const good = (v, [lo, hi]) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
// Decides whether one new figure may replace the old one. It is flagged, not used, after a jump that nothing else confirms.
export function judge(kind, old, val, { second = null, heldBefore, reader } = {}) {
  if (!good(val, LIMITS[kind])) return { use: false, why: `out of range: ${val}` };
  if (typeof old === 'number' && Math.abs(val - old) > JUMP && second !== val && heldBefore !== val) return { use: false, hold: true, why: `jump from ${old} to ${val}` };
  // The two readers of the page disagree on a changed rate, and nothing else confirms it.
  if (typeof reader === 'number' && reader !== val && val !== old && second !== val && heldBefore !== val) return { use: false, hold: true, why: `the rules read ${val} but Gemini read ${reader}` };
  return { use: true };
}
export function checkDeposit(e) {
  const bad = [];
  for (const m of ['g', 's']) {
    if (!Array.isArray(e?.[m]) || e[m].length !== 4) { bad.push(`${m}: not four rates`); continue; }
    e[m].forEach((v, k) => { if (!good(v, LIMITS.fd)) bad.push(`${m}[${k}] is ${v}`); });
    if (e[m][0] < Math.max(...e[m].slice(1))) bad.push(`${m}: the best rate is below another tenure`);
  }
  if (!bad.length) e.g.forEach((v, k) => { if (e.s[k] < v) bad.push(`senior rate ${e.s[k]} is below general ${v}`); });
  return bad;
}
export function checkLoan(kind, e) {
  const bad = [];
  if (!good(e?.r, LIMITS[kind])) bad.push(`lowest rate is ${e?.r}`);
  if (e?.m && !(Number.isFinite(e.m) && e.m <= 45 && e.r <= e.m)) bad.push(`range ${e.r} to ${e.m} is wrong`);
  return bad;
}
export function checkAll(d) {
  const bad = [];
  for (const [id, e] of Object.entries(d?.fd || {})) for (const b of checkDeposit(e)) bad.push(`fd/${id}: ${b}`);
  for (const [k, l] of Object.entries(d?.loans || {})) for (const [id, e] of Object.entries(l)) for (const b of checkLoan(k, e)) bad.push(`${k}/${id}: ${b}`);
  if (Object.keys(d?.fd || {}).length < 30) bad.push('too few banks');
  if (Object.keys(d?.loans || {}).length !== 5) bad.push('a loan list is missing');
  return bad;
}
