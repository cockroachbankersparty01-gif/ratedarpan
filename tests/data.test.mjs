import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { checkAll } from '../core.mjs';
const d = JSON.parse(await readFile(new URL('../rates.json', import.meta.url)));

test('rates.json passes every check', () => assert.deepEqual(checkAll(d), []));
test('every entry has a name and a type, and no name appears twice in a list', () => {
  for (const l of [d.fd, ...Object.values(d.loans)]) {
    const v = Object.values(l); for (const e of v) assert.ok(e.n && e.t, JSON.stringify(e)); assert.equal(new Set(v.map(e => e.n)).size, v.length);
  }
});
test('all 12 public sector banks are in every list', () => {
  for (const [k, l] of [['fd', d.fd], ...Object.entries(d.loans)]) assert.equal(Object.entries(l).filter(([id, e]) => e.t === 'Public' && id !== 'post-office').length, 12, k);
});
test('the app holds no hardcoded rates', async () => {
  const h = await readFile(new URL('../index.html', import.meta.url), 'utf8'); assert.equal(/\|Public\||\|Private\|/.test(h), false); assert.match(h, /rates\.json/);
});
test('every script in the page can be read by a browser', async () => {
  const h = await readFile(new URL('../index.html', import.meta.url), 'utf8'), all = [...h.matchAll(/<script( type="module")?>([\s\S]*?)<\/script>/g)];
  assert.ok(all.length >= 3);
  for (const [, mod, code] of all) assert.doesNotThrow(() => new vm.Script(mod ? `async()=>{${code.replace(/^import .*$/gm, '')}\n}` : code));
});
