// Reads published bank rates, checks them against a second site, and updates rates.json.
// Every number is read by fixed rules. No AI is involved, so nothing can be guessed. No packages to install.
import { readFile, writeFile } from 'node:fs/promises';

const FILE = new URL('./rates.json', import.meta.url);
const UA = 'ByajLabBot/1.0 (+https://github.com/cockroachbankersparty01-gif/ratedarpan)';
const RS = 'https://ratescan.in', PB = 'https://www.paisabazaar.com';
// RateScan reads each bank's own rate page and links to it. These are its short names for the banks.
const SLUG = {
  'state-bank-of-india': 'sbi', 'hdfc-bank': 'hdfc', 'icici-bank': 'icici', 'axis-bank': 'axis', 'punjab-national-bank': 'pnb', 'bank-of-baroda': 'bob',
  'canara-bank': 'canara', 'union-bank-of-india': 'union', 'kotak-mahindra-bank': 'kotak', 'bank-of-india': 'boi', 'indusind-bank': 'indusind',
  'idfc-first-bank': 'idfcfirst', 'yes-bank': 'yes', 'indian-bank': 'indian', 'central-bank-of-india': 'central', 'federal-bank': 'federal', 'idbi-bank': 'idbi',
  'au-small-finance-bank': 'au', 'bandhan-bank': 'bandhan', 'bank-of-maharashtra': 'maha', 'capital-small-finance-bank': 'capitalsfb', 'city-union-bank': 'cityunion',
  'csb-bank': 'csb', 'dcb-bank': 'dcb', 'dhanlaxmi-bank': 'dhanlaxmi', 'equitas-small-finance-bank': 'equitas', 'esaf-small-finance-bank': 'esaf',
  'indian-overseas-bank': 'iob', 'jammu-kashmir-bank': 'jk', 'jana-small-finance-bank': 'jana', 'karnataka-bank': 'karnataka', 'karur-vysya-bank': 'kvb',
  'nainital-bank': 'nainital', 'punjab-sind-bank': 'psb', 'rbl-bank': 'rbl', 'shivalik-small-finance-bank': 'shivalik', 'south-indian-bank': 'southindian',
  'suryoday-small-finance-bank': 'suryoday', 'tamilnad-mercantile-bank': 'tmb', 'uco-bank': 'uco', 'ujjivan-small-finance-bank': 'ujjivan',
  'unity-small-finance-bank': 'unity', 'utkarsh-small-finance-bank': 'utkarsh',
};
const data = JSON.parse(await readFile(FILE, 'utf8'));
data.changes ||= []; data.held ||= {}; data.checked ||= {}; data.sources ||= {};
const now = Date.now(), wait = ms => new Promise(r => setTimeout(r, ms));
const problems = [];

// ---- Opening pages ----
const get = u => fetch(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(40000) });
const robots = new Map();
async function allowed(url) { // follows the site's robots.txt rules for all bots
  const { origin, pathname } = new URL(url);
  if (!robots.has(origin)) {
    let rules = [];
    try {
      const r = await get(origin + '/robots.txt');
      if (r.ok) {
        let mine = false, last = '';
        for (const line of (await r.text()).split('\n')) {
          const m = line.replace(/#.*/, '').match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i); if (!m) continue;
          const k = m[1].toLowerCase();
          if (k === 'user-agent') mine = (last === k && mine) || m[2] === '*' || /byajlabbot/i.test(m[2]);
          else if (mine && m[2] && (k === 'allow' || k === 'disallow')) rules.push([k === 'allow', m[2]]);
          last = k;
        }
      }
    } catch { /* no robots.txt */ }
    robots.set(origin, rules);
  }
  const hit = robots.get(origin).filter(([, p]) =>
    new RegExp('^' + p.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')).test(pathname))
    .sort((a, b) => b[1].length - a[1].length || b[0] - a[0])[0];
  return !hit || hit[0];
}
const cache = new Map();
async function html(url) {
  if (cache.has(url)) return cache.get(url);
  let h = '';
  for (let n = 1; n <= 2 && !h; n++) try {
    if (!await allowed(url)) throw new Error('the site asks bots not to open it');
    const r = await get(url); if (!r.ok) throw new Error('status ' + r.status);
    h = (await r.text()).replace(/<(script|style|svg|noscript)\b[\s\S]*?<\/\1>/gi, ' ');
  } catch (e) { if (n === 2) console.error(`Could not read ${url}: ${e.message}`); await wait(3000); }
  cache.set(url, h); await wait(1200);
  return h;
}
const text = h => h.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/\s+/g, ' ').trim();
const table = h => [...h.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)].map(m => [...m[0].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => text(c[1])));
const num = c => { const m = /^(\d{1,2}(?:\.\d+)?)\s*%?$/.exec((c || '').trim()); return m ? +m[1] : null; };
const plain = s => s.toLowerCase().replace(/j ?& ?k\b/g, 'jammu kashmir').replace(/\bsfb\b/g, 'small finance').replace(/\bsbi\b/g, 'state of').replace(/\bpnb$/g, 'punjab national').replace(/&/g, ' ')
  .replace(/\b(limited|ltd|bank|india|the|company|and)\b|[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();

// ---- Does a printed tenure cover this many days? ----
const DUR = String.raw`(?:\d+\s*-?\s*(?:years?|yrs?|months?|days?)\s*(?:and\s+)?)+`;
const NUMS = { one: 1, two: 2, three: 3, five: 5 };
const days = d => [...d.matchAll(/(\d+)\s*-?\s*(y|m|d)/gi)].reduce((a, m) => a + m[1] * { y: 365, m: 365 / 12, d: 1 }[m[2].toLowerCase()], 0);
export function covers(t, T) {
  t = t.toLowerCase().replace(/\b(one|two|three|five)\b/g, w => NUMS[w]).replace(/\d+ slabs? at this rate.*/, '').replace(/\b(non-)?callable.*/, '');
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

// Returns the value to store: the new one if it is believable, otherwise the old one.
function settle(prod, id, field, what, old, val, lo, hi, quiet) {
  const key = `${prod}/${id}/${field}`;
  if (typeof val !== 'number' || !(val >= lo && val <= hi)) return old;
  if (val === old) { delete data.held[key]; return old; }
  if (Math.abs(val - old) > 3 && data.held[key] !== val) { data.held[key] = val; console.log(`Held for a second look: ${key} ${old} to ${val}`); return old; }
  delete data.held[key];
  // A better reading of the same rate is a correction, not a change by the bank, so it is not listed as one.
  if (!quiet) data.changes.unshift({ prod, bank: id, what, old, now: val, at: now });
  console.log(`${quiet ? 'Corrected' : 'Changed'}: ${key} ${old} to ${val}`);
  return val;
}
const FIRST = data.rules !== 2; // first run with these rules: treat differences as corrections
const date = s => { const d = s && Date.parse(s + ' 12:00 UTC'); return d && d <= now + 864e5 ? d : 0; };

// ---- Second source for fixed deposits ----
async function second(url) {
  const out = new Map(), names = new Map(Object.entries(data.fd).map(([id, e]) => [plain(e.n), id]));
  for (const c of table(await html(url))) {
    const id = names.get(plain(c[0] || '')); if (!id || out.has(id)) continue;
    const v = c.slice(1).map(num);
    const r = v.length >= 5 && v[0] && v[1] === null && v[2] && v[3] && v[4] ? [v[0], v[2], v[3], v[4]] : v.length >= 4 && v[0] && v[1] && v[2] && v[3] ? v.slice(0, 4) : null;
    if (r && r[0] >= Math.max(...r.slice(1))) out.set(id, r);
  }
  return out;
}
const pbG = await second(PB + '/fixed-deposit/'), pbS = await second(PB + '/fixed-deposit/senior-citizen-fixed-deposit/');
console.log(`Second source: ${pbG.size} general and ${pbS.size} senior rate rows`);

// ---- Fixed deposits ----
const WHAT = ['best rate', '1 year', '3 years', '5 years'], T = [0, 365, 1095, 1825], F = ['best', 'y1', 'y3', 'y5'];
let own = 0, agree = 0, differ = 0, single = 0, open = 0;
for (const [id, e] of Object.entries(data.fd)) {
  if (id === 'post-office') continue;
  let G = [null, null, null, null], S = [null, null, null, null], src = '', ver = 0;
  if (SLUG[id]) {
    const url = `${RS}/bank/${SLUG[id]}/fixed-deposit-interest-rates/`, h = await html(url), t = text(h), rows = table(h);
    const sum = rows.find(c => /\(this bank\)/i.test(c[0] || ''))?.slice(1).map(num);
    const bg = t.match(/Best general rate (\d+\.\d+)%/i), bs = t.match(/Best senior rate (\d+\.\d+)%/i);
    // Ordinary retail deposits only: no large deposits, special schemes, tax-saver or no-withdrawal deposits.
    const retail = rows.filter(c => c.length >= 5 && num(c[1]) && /₹ ?3(?:\.0+)? ?(?:crore|cr)/i.test(c.slice(2).join(' ')) && c.slice(2).some(x => /^(?:below|less than|up to|upto) ₹ ?3(?:\.0+)? ?(?:crore|cr)/i.test(x))
      && !/non-callable|tax|green|scheme|special/i.test(c[0] + c.slice(2).join(' ')));
    if (sum?.[0]) {
      own++; src = url; G = [bg ? +bg[1] : null, sum[0], sum[2], sum[3]]; S = [bs ? +bs[1] : null, sum[4], null, null];
      for (const k of [1, 2, 3]) {
        const hit = retail.filter(c => covers(c[0], T[k]) && num(c[2])), same = hit.filter(c => num(c[1]) === G[k]);
        const vals = [...new Set(same.map(c => num(c[2])))];
        if (vals.length === 1) { if (S[k] && S[k] !== vals[0]) problems.push(`${id}: two senior readings for ${WHAT[k]}, ${S[k]} and ${vals[0]}`); S[k] = vals[0]; }
      }
      ver = Math.max(0, ...retail.map(c => date(c.join(' ').match(/verified (\d{1,2} \w{3,4} \d{4})/)?.[1]?.replace('Sept', 'Sep'))));
      const repo = t.match(/Repo (\d\.\d\d)% \(([^)]{4,30})\)/); if (repo) data.repo = { r: +repo[1], t: repo[2], at: now };
    } else console.log(`${id}: no summary row on its page`);
  }
  const g2 = pbG.get(id) || [], s2 = pbS.get(id) || [], c = { g: [], s: [] }, a = { g: [], s: [] }, before = JSON.stringify([e.g, e.s]);
  const quiet = FIRST || (e.src || '') !== (src || PB + '/fixed-deposit/');
  for (const [m, V, W] of [['g', G, g2], ['s', S, s2]]) for (let k = 0; k < 4; k++) {
    // The senior figure from the second source is only used alone if its general figure matches ours.
    const v = V[k] ?? (m === 'g' || !src || g2[k] === G[k] ? W[k] : undefined);
    if (typeof v !== 'number' || (m === 's' && v < e.g[k])) { c[m][k] = 0; a[m][k] = W[k] ?? null; open++; continue; }
    e[m][k] = settle('fd', id, (m === 's' ? 's_' : '') + F[k], WHAT[k] + (m === 's' ? ' senior' : ''), e[m][k], v, 2, 12, quiet);
    const both = V[k] != null && W[k] != null;
    c[m][k] = e[m][k] !== v ? 0 : both && V[k] === W[k] ? 2 : 1; a[m][k] = both && V[k] !== W[k] ? W[k] : null;
    both ? (V[k] === W[k] ? agree++ : differ++) : single++;
  }
  e.c = c; e.a = a; if (src || g2.length) { e.src = src || PB + '/fixed-deposit/'; e.seen = now; e.ver = ver || (src ? 0 : now); }
  if (JSON.stringify([e.g, e.s]) !== before) e.at = now;
}
console.log(`fd: ${own} banks read from their own rate cards. ${agree} rates agree with the second source, ${differ} differ, ${single} have one source, ${open} not confirmed`);
if (own >= 30) { data.checked.fd = now; data.sources.fd = [RS + '/fixed-deposit/', PB + '/fixed-deposit/']; } else problems.push(`only ${own} banks could be read for fixed deposits`);

// Post office deposits
{
  const url = RS + '/post-office-savings-schemes/', P = data.fd['post-office'], r = {};
  for (const c of table(await html(url))) if (/^Post Office Time Deposit/i.test(c[0] || '')) r[parseInt(c[2])] = num(c[1]);
  if (r[1] && r[3] && r[5]) {
    const v = [Math.max(...Object.values(r)), r[1], r[3], r[5]], b = JSON.stringify(P.g);
    P.g = P.g.map((o, k) => settle('fd', 'post-office', F[k], WHAT[k], o, v[k], 2, 12, FIRST)); P.s = [...P.g];
    if (JSON.stringify(P.g) !== b) P.at = now;
    P.src = url; P.seen = P.ver = now; P.c = { g: [1, 1, 1, 1], s: [1, 1, 1, 1] }; P.a = { g: [], s: [] }; console.log('post office: read');
  } else problems.push('post office rates could not be read');
}

// ---- Loans: each lender's lowest published rate ----
const LOANS = { home: ['Home loan', 5, 20], car: ['Car loan', 5, 25], personal: ['Personal loan', 6, 40], edu: ['Education loan', 4.5, 25], lap: ['Loan against property', 5, 30] };
// The lowest education rate at these banks is for a small group, so their PM Vidyalaxmi rate is used.
const VIDYA = ['punjab-national-bank', 'bank-of-baroda'];
const found = new Map();
for (const u of ['home-loan', 'loan-against-property', 'personal-loan', 'education-loan'])
  for (const m of (await html(`${RS}/loans/${u}/`)).matchAll(/<a\b[^>]*href="[^"]*\/?bank\/([a-z0-9-]+)\/[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)) { const k = plain(text(m[2])); if (k && !found.has(k)) found.set(k, m[1]); }
const alt = {};
for (const [k, u] of [['home', '/home-loan/interest-rates/'], ['personal', '/personal-loan/interest-rates/']]) {
  alt[k] = new Map();
  for (const c of table(await html(PB + u))) { const r = /^(\d{1,2}\.\d+)% ?(?:p\.a\.)? ?(?:onwards|-|–)/i.exec(c[1] || ''), n = plain(c[0] || ''); if (r && n && !alt[k].has(n)) alt[k].set(n, +r[1]); }
}
for (const [k, [label, lo, hi]] of Object.entries(LOANS)) {
  let ok = 0, two = 0, dif = 0; const not = [], slugLabel = label.toLowerCase().replace(/ /g, '-');
  for (const [id, e] of Object.entries(data.loans[k])) {
    const slug = SLUG[id] || found.get(plain(e.n)); let v = null, src = '', max = 0, ver = 0;
    if (slug) {
      src = `${RS}/bank/${slug}/${slugLabel}-interest-rates/`;
      if (k === 'edu' && VIDYA.includes(id)) {
        const r = table(await html(src)).find(c => /^PM Vidyalaxmi/i.test(c[0] || '') && /\d%\s*–\s*\d/.test(c[1] || '')), m = r && /(\d+\.\d+)%\s*–\s*(\d+\.\d+)%/.exec(r[1]);
        if (m) { v = +m[1]; max = +m[2]; ver = now; }
      } else {
        const t = text(await html(`${RS}/bank/${slug}/`)), m = t.match(new RegExp(`\\b${label} (\\d+\\.\\d+)% Lowest published rate`, 'i'));
        if (m) { v = +m[1]; ver = date(t.match(/Rates checked (\d{1,2} \w{3,4} \d{4})/)?.[1]?.replace('Sept', 'Sep')) || now; }
      }
    }
    if (!(v >= lo && v <= hi)) { not.push(e.n); continue; }
    const r = settle(k, id, 'min', '', e.r, v, lo, hi, FIRST || e.src !== src);
    if (r !== e.r) { e.r = r; e.at = now; e.m = 0; }
    if (max) e.m = max; else if (e.m <= e.r) e.m = 0;
    const w = alt[k]?.get(plain(e.n)); e.c = r !== v ? 0 : w === v ? 2 : 1; e.a = w && w !== v ? w : null;
    e.src = src; e.seen = now; e.ver = ver; ok++; if (w) w === v ? two++ : dif++;
  }
  const all = Object.keys(data.loans[k]).length;
  console.log(`${k}: read ${ok} of ${all} lenders${alt[k] ? `, ${two} agree with the second source, ${dif} differ` : ''}${not.length ? '. No current rate: ' + not.join(', ') : ''}`);
  if (ok >= all * 0.6) { data.checked[k] = now; data.sources[k] = [`${RS}/loans/${slugLabel}/`, ...(alt[k]?.size ? [PB + (k === 'home' ? '/home-loan/interest-rates/' : '/personal-loan/interest-rates/')] : [])]; }
  else problems.push(`only ${ok} of ${all} lenders could be read for ${label.toLowerCase()}`);
}

data.rules = 2; data.by = 'fixed rules'; data.updated = now; data.changes = data.changes.slice(0, 500);
await writeFile(FILE, JSON.stringify(data, null, 1) + '\n');
for (const p of problems) console.error('Problem: ' + p);
console.log(problems.length ? 'Saved, with problems to look at.' : 'Saved. No problems found.');
if (problems.length) process.exitCode = 1;
