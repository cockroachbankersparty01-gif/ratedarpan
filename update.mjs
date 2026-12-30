// Refreshes rates.json: reads each bank's published rates by fixed rules, checks them, and keeps the last good figure for anything that fails.
// Run: node update.mjs   (no packages and no keys needed)
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { text, table, num, plain, readDeposits, readComparison, readLowestLoan, readRange, judge, checkDeposit, checkLoan, checkAll } from './core.mjs';

const UA = 'ByajLabBot/1.0 (+https://github.com/cockroachbankersparty01-gif/ratedarpan)';
export const RS = 'https://ratescan.in', PB = 'https://www.paisabazaar.com';
// RateScan reads each bank's own rate page and links to it. These are its short names for the banks.
export const SLUG = {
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
const LOANS = { home: 'Home loan', car: 'Car loan', personal: 'Personal loan', edu: 'Education loan', lap: 'Loan against property' };
// The lowest education rate at these banks is for a small group, so their PM Vidyalaxmi rate is used.
const VIDYA = ['punjab-national-bank', 'bank-of-baroda'];
const WHAT = ['best rate', '1 year', '3 years', '5 years'], FIELD = ['best', 'y1', 'y3', 'y5'];
const copy = x => JSON.parse(JSON.stringify(x));

export async function refresh(before, { fetch: get = fetch, now = Date.now(), pause = 1200, log = console.log } = {}) {
  const data = copy(before), wait = ms => new Promise(r => setTimeout(r, ms));
  data.changes ||= []; data.checked ||= {}; data.sources ||= {}; data.runs ||= [];
  const held = data.held || {}; data.held = {};
  const failed = [], flagged = [], opts = { headers: { 'User-Agent': UA } };

  // ---- Opening pages, following each site's robots.txt ----
  const robots = new Map(), cache = new Map();
  const open = u => get(u, { ...opts, signal: AbortSignal.timeout(40000) });
  async function allowed(url) {
    const { origin, pathname } = new URL(url);
    if (!robots.has(origin)) {
      const rules = [];
      try {
        const r = await open(origin + '/robots.txt'); let mine = false, last = '';
        if (r.ok) for (const line of (await r.text()).split('\n')) {
          const m = line.replace(/#.*/, '').match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i); if (!m) continue;
          const k = m[1].toLowerCase();
          if (k === 'user-agent') mine = (last === k && mine) || m[2] === '*' || /byajlabbot/i.test(m[2]);
          else if (mine && m[2] && (k === 'allow' || k === 'disallow')) rules.push([k === 'allow', m[2]]);
          last = k;
        }
      } catch { /* no robots.txt */ }
      robots.set(origin, rules);
    }
    const hit = robots.get(origin).filter(([, p]) => new RegExp('^' + p.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')).test(pathname))
      .sort((a, b) => b[1].length - a[1].length || b[0] - a[0])[0];
    return !hit || hit[0];
  }
  async function html(url) {
    if (cache.has(url)) return cache.get(url);
    let h = '', why = '';
    for (let n = 1; n <= 2 && !h; n++) try {
      if (!await allowed(url)) { why = 'robots.txt does not allow it'; break; }
      const r = await open(url); if (!r.ok) throw new Error('status ' + r.status);
      h = (await r.text()).replace(/<(script|style|svg|noscript)\b[\s\S]*?<\/\1>/gi, ' ');
    } catch (e) { why = e.message; if (n === 1) await wait(pause * 3); }
    if (!h) log(`Could not open ${url}: ${why}`);
    cache.set(url, h); await wait(pause);
    return h;
  }

  // Applies one figure if it passes the checks. quiet: a correction to our reading, not a change by the bank.
  function apply(kind, id, field, what, old, val, second, quiet) {
    const key = `${kind}/${id}/${field}`, j = judge(kind, old, val, { second, heldBefore: held[key] });
    if (!j.use) { flagged.push(`${key}: ${j.why}`); if (j.hold) data.held[key] = val; return old; }
    if (val !== old) { if (!quiet) data.changes.unshift({ prod: kind, bank: id, what, old, now: val, at: now }); log(`${quiet ? 'Corrected' : 'Changed'} ${key}: ${old} to ${val}`); }
    return val;
  }
  const first = data.rules !== 3; // first run with these rules
  const names = new Map(Object.entries(data.fd).map(([id, e]) => [plain(e.n), id]));

  // ---- Fixed deposits ----
  const pbG = readComparison(await html(PB + '/fixed-deposit/'), names), pbS = readComparison(await html(PB + '/fixed-deposit/senior-citizen-fixed-deposit/'), names);
  let agree = 0, differ = 0, single = 0, read = 0;
  for (const [id, was] of Object.entries(data.fd)) {
    if (id === 'post-office') continue;
    const src = SLUG[id] ? `${RS}/bank/${SLUG[id]}/fixed-deposit-interest-rates/` : '';
    let got = null;
    try { got = src ? readDeposits(await html(src), now) : null; } catch (e) { log(`${id}: ${e.message}`); }
    if (got?.clash.length) flagged.push(`fd/${id}: the page shows two senior rates for ${got.clash.map(k => WHAT[k]).join(', ')}`);
    if (got?.repo) data.repo = { ...got.repo, at: now };
    const g2 = pbG.get(id) || [], s2 = pbS.get(id) || [];
    // A bank with a page of its own is never overwritten from the comparison site when that page fails.
    if (!got && (src || !g2.length)) { failed.push('fd/' + id); continue; }
    const e = copy(was), quiet = first || !was.src; e.c = { g: [], s: [] }; e.a = { g: [], s: [] };
    let missed = false;
    for (const [m, V, W] of [['g', got?.g || [], g2], ['s', got?.s || [], s2]]) for (let k = 0; k < 4; k++) {
      const v = V[k] ?? (m === 'g' || !got || g2[k] === got.g[k] ? W[k] : undefined), both = V[k] != null && W[k] != null;
      if (typeof v !== 'number') { missed = true; e.c[m][k] = 0; e.a[m][k] = W[k] ?? null; continue; }
      e[m][k] = apply('fd', id, (m === 's' ? 's_' : '') + FIELD[k], WHAT[k] + (m === 's' ? ' senior' : ''), e[m][k], v, W[k], quiet);
      e.c[m][k] = e[m][k] !== v ? 0 : both && V[k] === W[k] ? 2 : 1; e.a[m][k] = both && V[k] !== W[k] ? W[k] : null;
      both ? (V[k] === W[k] ? agree++ : differ++) : single++;
    }
    const bad = checkDeposit(e);
    if (bad.length) { failed.push('fd/' + id); flagged.push(`fd/${id}: ${bad.join('; ')}`); continue; } // keep the last good snapshot
    if (missed) flagged.push(`fd/${id}: a rate was not found on the page, so the earlier one stays`);
    if (JSON.stringify([e.g, e.s]) !== JSON.stringify([was.g, was.s])) e.at = now;
    e.src = got ? src : PB + '/fixed-deposit/'; const whole = ![...e.c.g, ...e.c.s].includes(0); // only live if every figure could be used
    e.seen = whole ? now : was.seen || 0; e.ver = whole ? got?.ver || now : was.ver || 0; data.fd[id] = e; read++;
  }
  log(`fd: ${read} banks read. ${agree} rates match the second source, ${differ} differ, ${single} have one source`);
  { // Post office deposits
    const url = RS + '/post-office-savings-schemes/', r = {}, was = data.fd['post-office'], e = copy(was);
    for (const c of table(await html(url))) if (/^Post Office Time Deposit/i.test(c[0] || '')) r[parseInt(c[2])] = num(c[1]);
    if (r[1] && r[3] && r[5]) {
      const v = [Math.max(...Object.values(r)), r[1], r[3], r[5]];
      e.g = e.g.map((o, k) => apply('fd', 'post-office', FIELD[k], WHAT[k], o, v[k], null, first)); e.s = [...e.g];
      if (JSON.stringify(e.g) !== JSON.stringify(was.g)) e.at = now;
      Object.assign(e, { src: url, seen: now, ver: now, c: { g: [1, 1, 1, 1], s: [1, 1, 1, 1] }, a: { g: [], s: [] } });
      if (checkDeposit(e).length) failed.push('fd/post-office'); else data.fd['post-office'] = e;
    } else failed.push('fd/post-office');
  }
  if (read >= 30) { data.checked.fd = now; data.sources.fd = [RS + '/fixed-deposit/', PB + '/fixed-deposit/']; }

  // ---- Loans: lowest published rate, and the full published range ----
  const slugs = new Map(), alt = {};
  for (const u of ['home-loan', 'loan-against-property', 'personal-loan', 'education-loan'])
    for (const m of (await html(`${RS}/loans/${u}/`)).matchAll(/<a\b[^>]*href="[^"]*\/?bank\/([a-z0-9-]+)\/[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)) { const k = plain(text(m[2])); if (k && !slugs.has(k)) slugs.set(k, m[1]); }
  for (const [k, u] of [['home', '/home-loan/interest-rates/'], ['personal', '/personal-loan/interest-rates/']]) {
    alt[k] = new Map(); alt[k].url = PB + u;
    for (const c of table(await html(PB + u))) { const r = /^(\d{1,2}\.\d+)% ?(?:p\.a\.)? ?(?:onwards|-|–)/i.exec(c[1] || ''), n = plain(c[0] || ''); if (r && n && !alt[k].has(n)) alt[k].set(n, +r[1]); }
  }
  for (const [k, label] of Object.entries(LOANS)) {
    let ok = 0; const all = Object.entries(data.loans[k]), tail = label.toLowerCase().replace(/ /g, '-');
    for (const [id, was] of all) {
      const slug = SLUG[id] || slugs.get(plain(was.n)), w = alt[k]?.get(plain(was.n)) ?? null;
      let got = null, src = slug ? `${RS}/bank/${slug}/${tail}-interest-rates/` : '', max = 0;
      try {
        if (slug && k === 'edu' && VIDYA.includes(id)) {
          const r = table(await html(src)).find(c => /^PM Vidyalaxmi/i.test(c[0] || '') && /\d%\s*–\s*\d/.test(c[1] || '')), m = r && /(\d+\.\d+)%\s*–\s*(\d+\.\d+)%/.exec(r[1]);
          if (m) { got = { min: +m[1], ver: now }; max = +m[2]; }
        } else if (slug) {
          got = readLowestLoan(await html(`${RS}/bank/${slug}/`), label, now);
          if (got) { const r = readRange(await html(src)); if (r && r.min === got.min) max = r.max; } // the range is only used if both pages agree on the lowest rate
        }
      } catch (e) { log(`${k}/${id}: ${e.message}`); }
      if (!got && w && !(was.src || '').startsWith(RS)) { got = { min: w, ver: now }; src = alt[k].url; }
      if (!got) { failed.push(`${k}/${id}`); continue; }
      const e = copy(was), quiet = first || !was.src;
      e.r = apply(k, id, 'min', '', e.r, got.min, w, quiet); e.m = e.r === got.min ? max : e.m;
      if (checkLoan(k, e).length) { failed.push(`${k}/${id}`); flagged.push(`${k}/${id}: ${checkLoan(k, e).join('; ')}`); continue; }
      e.c = e.r !== got.min ? 0 : w === got.min && !src.startsWith(PB) ? 2 : 1; e.a = w && w !== got.min ? w : null;
      if (e.r !== was.r) e.at = now;
      Object.assign(e, { src }, e.c ? { seen: now, ver: got.ver || now } : {}); data.loans[k][id] = e; ok++;
    }
    log(`${k}: ${ok} of ${all.length} lenders read`);
    if (ok >= all.length * 0.6) { data.checked[k] = now; data.sources[k] = [`${RS}/loans/${tail}/`, ...(alt[k]?.size ? [alt[k].url] : [])]; }
  }

  // ---- Final check of the whole file ----
  const bad = checkAll(data);
  if (bad.length) throw new Error('The new data did not pass the checks, so nothing was saved: ' + bad.join('; '));
  data.rules = 3; delete data.by; data.updated = now; data.changes = data.changes.slice(0, 500);
  data.runs = [{ at: now, read, agree, differ, single, failed, flagged }, ...data.runs].slice(0, 30);
  return { data, failed, flagged, read };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = new URL('./rates.json', import.meta.url);
  const { data, failed, flagged, read } = await refresh(JSON.parse(await readFile(file, 'utf8')));
  await writeFile(file, JSON.stringify(data, null, 1) + '\n');
  for (const f of failed) console.log('Kept the earlier snapshot: ' + f);
  for (const f of flagged) console.log('For review: ' + f);
  const total = Object.keys(data.fd).length + Object.values(data.loans).reduce((a, l) => a + Object.keys(l).length, 0);
  console.log(`Saved. ${total - failed.length} of ${total} entries are live, ${failed.length} are cached snapshots.`);
  if (read < 30 || failed.length > total * 0.2) { console.error('Too many lenders could not be read. A source may have changed its layout.'); process.exitCode = 1; }
}
