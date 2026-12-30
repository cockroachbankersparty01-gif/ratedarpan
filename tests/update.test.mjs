import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { refresh, SLUG, RS } from '../update.mjs';
import { bankPage } from './bank-page.mjs';

const start = JSON.parse(await readFile(new URL('../rates.json', import.meta.url)));
start.rules = 3; start.held = {}; start.changes = [];
for (const [id, e] of Object.entries(start.fd)) { e.seen = 1; e.ver = 1; e.src = 'https://example.com/'; if (id !== 'post-office') { e.g = [7.5, 6.9, 7.25, 7]; e.s = [8, 7.5, 7.75, 7.75]; } }
for (const l of Object.values(start.loans)) for (const e of Object.values(l)) { e.seen = 1; e.src = 'https://example.com/'; }
const now = Date.UTC(2026, 11, 31), quiet = { now, pause: 0, log() {} };
const site = (special = {}) => async url => {
  for (const [k, f] of Object.entries(special)) if (url.includes(k)) return f();
  if (url.endsWith('/robots.txt')) return new Response('User-agent: *\nDisallow: /private');
  return new Response(url.includes('/fixed-deposit-interest-rates/') ? bankPage() : '<p>nothing</p>');
};

test('a good run updates rates, logs the change and marks the bank live', async () => {
  const { data, read } = await refresh(start, { ...quiet, fetch: site() });
  assert.equal(read, Object.keys(SLUG).length); assert.equal(data.fd['hdfc-bank'].g[1], 7); assert.equal(data.fd['hdfc-bank'].seen, now); assert.equal(data.updated, now);
  assert.ok(data.changes.some(c => c.bank === 'hdfc-bank' && c.old === 6.9 && c.now === 7));
});
test('one bank timing out, erroring or going blank keeps its snapshot and does not stop the rest', async () => {
  for (const bad of [() => { throw new Error('timeout'); }, () => new Response('', { status: 503 }), () => new Response('<h1>Maintenance</h1>')]) {
    const { data, failed } = await refresh(start, { ...quiet, fetch: site({ '/bank/hdfc/': bad }) });
    assert.deepEqual(data.fd['hdfc-bank'], start.fd['hdfc-bank']); assert.ok(failed.includes('fd/hdfc-bank'));
    assert.equal(data.fd['state-bank-of-india'].seen, now); assert.ok(data.runs[0].failed.includes('fd/hdfc-bank'));
  }
});
test('a sudden spike is held, flagged and shown as a cached snapshot, then accepted if it is still there next time', async () => {
  const old = structuredClone(start); old.fd['hdfc-bank'].g[1] = 4.5; const f = site();
  const a = await refresh(old, { ...quiet, fetch: f });
  assert.equal(a.data.fd['hdfc-bank'].g[1], 4.5); assert.ok(a.flagged.some(x => /hdfc-bank.*jump/.test(x))); assert.notEqual(a.data.fd['hdfc-bank'].seen, now);
  const b = await refresh(a.data, { ...quiet, now: now + 864e5, fetch: f }); assert.equal(b.data.fd['hdfc-bank'].g[1], 7);
});
test('a senior rate below the general rate is refused', async () => {
  const { data, failed } = await refresh(start, { ...quiet, fetch: site({ '/bank/hdfc/': () => new Response(bankPage({ senior3: '6.00' })) }) });
  assert.deepEqual(data.fd['hdfc-bank'].s, start.fd['hdfc-bank'].s); assert.ok(failed.includes('fd/hdfc-bank'));
});
test('every site being down changes no rate at all', async () => {
  const { data } = await refresh(start, { ...quiet, fetch: async () => { throw new Error('offline'); } });
  assert.deepEqual(data.fd, start.fd); assert.deepEqual(data.loans, start.loans);
});
test('pages closed by robots.txt are not opened', async () => {
  const seen = [], f = site({ 'ratescan.in/robots.txt': () => new Response('User-agent: *\nDisallow: /bank/') });
  await refresh(start, { ...quiet, fetch: u => { seen.push(u); return f(u); } }); assert.equal(seen.some(u => u.startsWith(RS + '/bank/')), false);
});
