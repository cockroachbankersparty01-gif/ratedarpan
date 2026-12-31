import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { askGemini, readDepositTables } from '../gemini.mjs';
import { refresh } from '../update.mjs';
import { bankPage } from './bank-page.mjs';

const answer = rates => new Response(JSON.stringify({ steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ rates }) }] }] }));
const opt = { log() {}, gap: 0 };

test('a number that is not printed in that bank\'s own rows is ignored', async () => {
  const { out } = await readDepositTables(async () => [{ id: 'a', y1: 7, y3: 9.9, y5: null }, { id: 'b', y1: 7 }, { id: 'zzz', y1: 7 }], [['a', '1 year | 7.00% | 7.50%'], ['b', '1 year | 6.50% | 7.00%']]);
  assert.equal(out.get('a/y1'), 7); assert.equal(out.has('a/y3'), false); assert.equal(out.has('zzz/y1'), false);
});
test('a used-up quota moves to the next model, and then gives up quietly', async () => {
  const used = [], a = askGemini('k', { ...opt, models: ['one', 'two'], fetch: async (u, o) => { const m = JSON.parse(o.body).model; used.push(m); return m === 'one' ? new Response('quota', { status: 429 }) : answer([{ id: 'x', min: 8 }]); } });
  assert.deepEqual(await a('p', ['min']), [{ id: 'x', min: 8 }]); assert.deepEqual(used, ['one', 'one', 'one', 'two']);
  assert.equal(await askGemini('k', { ...opt, models: ['one'], fetch: async () => new Response('bad key', { status: 403 }) })('p', ['min']), null);
  assert.equal(await askGemini('k', { ...opt, models: ['one'], fetch: async () => answer('not a list') })('p', ['min']), null);
});

const start = JSON.parse(await readFile(new URL('../rates.json', import.meta.url))); start.rules = 3; start.held = {}; start.changes = [];
for (const [id, e] of Object.entries(start.fd)) if (id !== 'post-office') { e.src = 'https://example.com/'; e.seen = 1; e.g = [7.5, 6.9, 7.25, 7]; e.s = [8, 7.5, 7.75, 7.75]; }
const now = Date.UTC(2026, 11, 31), site = async u => u.endsWith('/robots.txt') ? new Response('') : new Response(u.includes('/fixed-deposit-interest-rates/') ? bankPage() : '<p>nothing</p>');
const run = y1 => refresh(start, { fetch: site, now, pause: 0, log() {}, ask: async p => [...p.matchAll(/### id: (\S+)/g)].map(m => ({ id: m[1], y1: m[1] === 'hdfc-bank' ? y1 : 7, y3: 7.25, y5: 7, s_y1: 7.5, s_y3: 7.75, s_y5: 7.75 })) });

test('both readers agree: the new rate is used and marked as confirmed', async () => {
  const { data } = await run(7); assert.equal(data.fd['hdfc-bank'].g[1], 7); assert.equal(data.fd['hdfc-bank'].v.g[1], 1); assert.ok(data.runs[0].gemini.confirmed > 200);
});
test('the readers disagree: the earlier rate stays, it is flagged, and other banks carry on', async () => {
  const { data, flagged } = await run(7.25); assert.equal(data.fd['hdfc-bank'].g[1], 6.9); assert.ok(flagged.some(f => /hdfc-bank\/y1/.test(f)));
  assert.notEqual(data.fd['hdfc-bank'].seen, now); assert.equal(data.fd['state-bank-of-india'].g[1], 7);
});
test('Gemini being unavailable does not stop the update', async () => {
  const { data } = await refresh(start, { fetch: site, now, pause: 0, log() {}, ask: async () => null }); assert.equal(data.fd['hdfc-bank'].g[1], 7); assert.equal(data.fd['hdfc-bank'].v.g[1], 0);
});
