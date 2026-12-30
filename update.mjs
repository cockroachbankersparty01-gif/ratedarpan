// Asks Gemini (with Google Search) for current rates and updates rates.json.
// Needs the GEMINI_API_KEY environment variable. No packages to install.
import { readFile, writeFile } from 'node:fs/promises';

const KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const BASE = process.env.GEMINI_BASE || 'https://generativelanguage.googleapis.com';
const FILE = new URL('./rates.json', import.meta.url);
const BIG = 1; // a jump of more than 1 point must be seen on two runs before it is accepted
if (!KEY) { console.error('GEMINI_API_KEY is missing.'); process.exit(1); }

const data = JSON.parse(await readFile(FILE, 'utf8'));
const now = Date.now();
const today = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', dateStyle: 'long' }).format(now);
const num = { type: ['number', 'null'] };
const schema = props => ({
  type: 'object', required: ['rates'],
  properties: { rates: { type: 'array', items: {
    type: 'object', required: ['id', 'source_url', ...Object.keys(props)],
    properties: { id: { type: 'string' }, source_url: { type: ['string', 'null'] }, ...props } } } },
});
const RULES = `Today is ${today}. Use Google Search. Prefer each lender's own website, then a comparison page dated this month.
Give rates as % a year, as plain numbers such as 7.25. If you cannot find a current figure, return null. Never guess or use memory.
Return one entry per id, with source_url set to the https page you read the figures on.`;

let quota = false; // once Google says the quota is used up, stop asking
async function ask(prompt, props) {
  for (let n = 1; ; n++) {
    const res = await fetch(`${BASE}/v1beta/interactions`, {
      method: 'POST',
      headers: { 'x-goog-api-key': KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL, input: `${RULES}\n\n${prompt}`, tools: [{ type: 'google_search' }],
        response_format: { type: 'text', mime_type: 'application/json', schema: schema(props) },
      }),
      signal: AbortSignal.timeout(300000),
    });
    if (res.ok) {
      const { steps = [] } = await res.json();
      if (!steps.some(s => String(s.type).startsWith('google_search'))) throw new Error('Gemini answered without searching');
      const text = steps.filter(s => s.type === 'model_output').flatMap(s => s.content || []).map(c => c.text || '').join('');
      return JSON.parse(text).rates;
    }
    const body = (await res.text()).slice(0, 1500);
    if (res.status === 429 && /exceeded your current quota/i.test(body)) quota = true;
    if (n < 3 && !quota && (res.status === 429 || res.status >= 500)) { await new Promise(r => setTimeout(r, n * 20000)); continue; }
    throw new Error(`Gemini returned ${res.status}: ${body}`);
  }
}

data.changes ||= []; data.held ||= {}; data.checked ||= {}; data.sources ||= {};
// Returns the value to store: the new one if it is believable, otherwise the old one.
function settle(prod, bank, field, what, old, val, lo, hi) {
  const key = `${prod}/${bank}/${field}`;
  if (typeof val !== 'number' || val < lo || val > hi) return old;
  val = Math.round(val * 100) / 100;
  if (val === old) { delete data.held[key]; return old; }
  if (Math.abs(val - old) > BIG && data.held[key] !== val) {
    data.held[key] = val; console.log(`Held for a second look: ${key} ${old} to ${val}`); return old;
  }
  delete data.held[key];
  data.changes.unshift({ prod, bank, what, old, now: val, at: now });
  console.log(`Changed: ${key} ${old} to ${val}`);
  return val;
}
const https = u => typeof u === 'string' && /^https:\/\//.test(u);

let good = 0, bad = 0;
async function job(prod, names, prompt, props, apply) {
  if (quota) { bad++; return; }
  try {
    const rows = (await ask(`${prompt}\n\nLenders (id: name):\n${names.map(([id, n]) => `${id}: ${n}`).join('\n')}`, props))
      .filter(x => names.some(([id]) => id === x.id) && https(x.source_url) && Object.keys(props).some(k => typeof x[k] === 'number'));
    if (!rows.length) throw new Error('no usable rows');
    rows.forEach(apply);
    const count = {}; for (const x of rows) count[x.source_url] = (count[x.source_url] || 0) + 1;
    const urls = Object.keys(count).sort((a, b) => count[b] - count[a]);
    data.sources[prod] = data.checked[prod] === now ? [...new Set([...data.sources[prod], ...urls])] : urls;
    data.checked[prod] = now; good++;
    console.log(`${prod}: read ${rows.length} of ${names.length} lenders`);
  } catch (e) { bad++; console.error(`${prod}: ${e.message}. Old rates kept.`); }
}

const FD = ['best', 'y1', 'y3', 'y5'], WHAT = ['best rate', '1 year', '3 years', '5 years'];
const fdIds = Object.entries(data.fd).map(([id, e]) => [id, e.n]);
for (let i = 0; i < fdIds.length; i += 12) {
  await job('fd', fdIds.slice(i, i + 12),
    'Find fixed deposit rates in India for deposits below 3 crore rupees. best = highest on any tenure, y1, y3, y5 = 1, 3 and 5 year deposits, for general customers. The s_ fields are the same for senior citizens.',
    Object.fromEntries([...FD, ...FD.map(f => 's_' + f)].map(f => [f, num])),
    x => {
      const e = data.fd[x.id], before = JSON.stringify([e.g, e.s]);
      FD.forEach((f, k) => {
        e.g[k] = settle('fd', x.id, f, WHAT[k], e.g[k], x[f], 2, 12);
        e.s[k] = settle('fd', x.id, 's_' + f, WHAT[k] + ' senior', e.s[k], x['s_' + f], 2, 12);
      });
      if (JSON.stringify([e.g, e.s]) !== before) e.at = now;
    });
}
const LOANS = {
  home: ['home loans (new floating-rate loans)', 5, 20], car: ['new car loans', 5, 25], personal: ['personal loans', 6, 40],
  edu: ['education loans (standard schemes, not ones only for students with disabilities)', 4, 25], lap: ['loans against property', 5, 30],
};
for (const [k, [label, lo, hi]] of Object.entries(LOANS)) {
  const all = data.loans[k];
  await job(k, Object.entries(all).map(([id, e]) => [id, e.n]),
    `Find interest rates in India for ${label}. min = lowest published starting rate, max = highest published rate, or null if none is given.`,
    { min: num, max: num },
    x => {
      const e = all[x.id], r = settle(k, x.id, 'min', '', e.r, x.min, lo, hi);
      if (r !== e.r) { e.r = r; e.at = now; }
      if (typeof x.max === 'number' && x.max >= e.r && x.max <= 40) e.m = x.max;
      else if (e.m < e.r) e.m = 0;
    });
}

if (!good) { console.error('Every check failed, so nothing was saved.'); process.exit(1); }
data.by = MODEL; data.updated = now; data.changes = data.changes.slice(0, 500);
await writeFile(FILE, JSON.stringify(data, null, 1) + '\n');
console.log(`Done: ${good} checks worked, ${bad} failed.`);
