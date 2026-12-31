// Refreshes rates.json: reads each bank's published rates by fixed rules, checks them, and keeps the last good figure for anything that fails.
// Run: node update.mjs   (no packages needed; GEMINI_API_KEY is optional and adds a second reader)
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { askGemini, readDepositTables, readLoanTables } from './gemini.mjs';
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

export async function refresh(before, { fetch: get = fetch, now = Date.now(), pause = 1200, log = console.log, ask = null } = {}) {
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
  function apply(kind, id, field, what, old, val, second, quiet, reader) {
    const key = `${kind}/${id}/${field}`, j = judge(kind, old, val, { second, heldBefore: held[key], reader });
    if (!j.use) { flagged.push(`${key}: ${j.why}`); if (j.hold) data.held[key] = val; return old; }
    if (val !== old) { if (!quiet) data.changes.unshift({ prod: kind, bank: id, what, old, now: val, at: now }); log(`${quiet ? 'Corrected' : 'Changed'} ${key}: ${old} to ${val}`); }
    return val;
  }
  const first = data.rules !== 3; // first run with these rules
  const names = new Map(Object.entries(data.fd).map(([id, e]) => [plain(e.n), id]));

  const pre = {};
  const slugs = new Map(), alt = {};
  for (const u of ['home-loan', 'loan-against-property', 'personal-loan', 'education-loan'])
    for (const m of (await html(`${RS}/loans/${u}/`)).matchAll(/<a\b[^>]*href="[^"]*\/?bank\/([a-z0-9-]+)\/[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)) { const k = plain(text(m[2])); if (k && !slugs.has(k)) slugs.set(k, m[1]); }
  for (const [k, u] of [['home', '/home-loan/interest-rates/'], ['personal', '/personal-loan/interest-rates/']]) {
    alt[k] = new Map(); alt[k].url = PB + u;
    for (const c of table(await html(PB + u))) { const r = /^(\d{1,2}\.\d+)% ?(?:p\.a\.)? ?(?:onwards|-|–)/i.exec(c[1] || ''), n = plain(c[0] || ''); if (r && n && !alt[k].has(n)) alt[k].set(n, +r[1]); }
  }

  // ---- Second reader: Gemini reads the same pages separately ----
  const ai = new Map(), clip = (h, keep) => table(h).filter(c => c.length > 1 && keep(c)).map(c => c.join(' | '));
  const slugOf = (id, e) => SLUG[id] || slugs.get(plain(e.n)), special = (k, id) => k === 'edu' && VIDYA.includes(id);
  let confirmed = 0, questioned = 0, asked = 0;
  if (ask) {
    const fd = [], loans = [];
    for (const id of Object.keys(data.fd)) if (SLUG[id]) {
      const rows = clip(await html(`${RS}/bank/${SLUG[id]}/fixed-deposit-interest-rates/`), c => num(c[1]) && /^(?:below|less than|up to|upto) ₹ ?3(?:\.0+)? ?(?:crore|cr)/im.test(c.slice(2).join('\n')));
      if (rows.length) fd.push([id, rows.slice(0, 45).join('\n').replace(/ ✓ (?:official|verified)[^|\n]*/g, '')]);
    }
    for (const [k, label] of Object.entries(LOANS)) for (const [id, e] of Object.entries(data.loans[k])) {
      const slug = slugOf(id, e); if (!slug || special(k, id)) continue;
      const h = await html(`${RS}/bank/${slug}/${label.toLowerCase().replace(/ /g, '-')}-interest-rates/`); if (!h) continue;
      const t = text(h), at = t.search(new RegExp(`${label} interest rate`, 'i'));
      loans.push([`${k}:${id}`, `${label}. ${t.slice(Math.max(0, at), at + 700)}\n${clip(h, c => /\d%/.test(c[1] || '')).slice(0, 14).join('\n').slice(0, 1500)}`]);
    }
    for (const [items, reader] of [[fd, readDepositTables], [loans, readLoanTables]]) {
      const { out, failed: f } = await reader(ask, items); for (const [key, v] of out) ai.set(key, v);
      if (f) flagged.push(`Gemini could not read ${f} of ${items.length} tables, so only the fixed rules were used there`);
    }
    // Where the two readings differ, ask again about those alone before treating it as a real difference.
    data.ai = { at: now, tables: fd.length + loans.length }; pre.fd = new Map(fd); pre.loans = new Map(loans);
  }
  async function second(kind, id, fields) { // fields: { y1: 6.5, ... } as read by the rules
    const key = kind === 'fd' ? id : `${kind}:${id}`, src = kind === 'fd' ? pre.fd : pre.loans; if (!src?.has(key)) return {};
    const off = Object.keys(fields).filter(f => ai.has(`${key}/${f}`) && ai.get(`${key}/${f}`) !== fields[f]);
    if (off.length) { const { out } = await (kind === 'fd' ? readDepositTables : readLoanTables)(ask, [[key, src.get(key)]]); for (const f of off) if (out.has(`${key}/${f}`)) ai.set(`${key}/${f}`, out.get(`${key}/${f}`)); }
    const v = {}; for (const f of Object.keys(fields)) if (ai.has(`${key}/${f}`)) { v[f] = ai.get(`${key}/${f}`); asked++; if (v[f] === fields[f]) confirmed++; else { questioned++; flagged.push(`${kind}/${id}/${f}: rules read ${fields[f]}, Gemini read ${v[f]}`); } }
    return v;
  }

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
    let missed = false; const two = got ? await second('fd', id, Object.fromEntries(['g', 's'].flatMap(m => [0, 1, 2, 3].filter(k => got[m][k] != null).map(k => [(m === 's' ? 's_' : '') + FIELD[k], got[m][k]])))) : {};
    e.v = { g: [], s: [] };
    for (const [m, V, W] of [['g', got?.g || [], g2], ['s', got?.s || [], s2]]) for (let k = 0; k < 4; k++) {
      const v = V[k] ?? (m === 'g' || !got || g2[k] === got.g[k] ? W[k] : undefined), both = V[k] != null && W[k] != null;
      if (typeof v !== 'number') { missed = true; e.c[m][k] = 0; e.a[m][k] = W[k] ?? null; continue; }
      e[m][k] = apply('fd', id, (m === 's' ? 's_' : '') + FIELD[k], WHAT[k] + (m === 's' ? ' senior' : ''), e[m][k], v, W[k], quiet, two[(m === 's' ? 's_' : '') + FIELD[k]]);
      { const w = two[(m === 's' ? 's_' : '') + FIELD[k]]; e.v[m][k] = w == null ? 0 : w === v ? 1 : -1; }
      e.c[m][k] = e[m][k] !== v ? 0 : both && V[k] === W[k] ? 2 : 1; e.a[m][k] = both && V[k] !== W[k] ? W[k] : null;
      both ? (V[k] === W[k] ? agree++ : differ++) : single++;
    }
    // The full list of tenures is shown only if it contains the best rate that was accepted above.
    if (got) { if (got.rows.some(r => r[1] === e.g[0])) e.rows = got.rows; else delete e.rows; }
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
      e.rows = Object.entries(r).map(([y, v]) => [y + (y === '1' ? ' year' : ' years'), v, v]);
      Object.assign(e, { src: url, seen: now, ver: now, c: { g: [1, 1, 1, 1], s: [1, 1, 1, 1] }, a: { g: [], s: [] } });
      if (checkDeposit(e).length) failed.push('fd/post-office'); else data.fd['post-office'] = e;
    } else failed.push('fd/post-office');
  }
  if (read >= 30) { data.checked.fd = now; data.sources.fd = [RS + '/fixed-deposit/', PB + '/fixed-deposit/']; }

  // ---- Loans: lowest published rate, and the full published range ----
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
      const rd = special(k, id) ? undefined : (await second(k, id, { min: got.min })).min; e.v = rd == null ? 0 : rd === got.min ? 1 : -1;
      e.r = apply(k, id, 'min', '', e.r, got.min, w, quiet, rd); e.m = e.r === got.min ? max : e.m;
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
  if (ask) log(`Gemini: ${confirmed} of ${asked} figures confirmed, ${questioned} questioned`);
  data.runs = [{ at: now, read, gemini: { confirmed, questioned }, agree, differ, single, failed, flagged }, ...data.runs].slice(0, 30);
  return { data, failed, flagged, read };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = new URL('./rates.json', import.meta.url);
  const { data, failed, flagged, read } = await refresh(JSON.parse(await readFile(file, 'utf8')), { ask: process.env.GEMINI_API_KEY ? askGemini(process.env.GEMINI_API_KEY) : null });
  await writeFile(file, JSON.stringify(data, null, 1) + '\n');
  for (const f of failed) console.log('Kept the earlier snapshot: ' + f);
  for (const f of flagged) console.log('For review: ' + f);
  const total = Object.keys(data.fd).length + Object.values(data.loans).reduce((a, l) => a + Object.keys(l).length, 0);
  console.log(`Saved. ${total - failed.length} of ${total} entries are live, ${failed.length} are cached snapshots.`);
  if (read < 30 || failed.length > total * 0.2) { console.error('Too many lenders could not be read. A source may have changed its layout.'); process.exitCode = 1; }
}
