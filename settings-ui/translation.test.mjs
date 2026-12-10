import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('./translation.js', import.meta.url), 'utf8');
function harness() {
  const elements = new Map();
  const el = (id) => { if (!elements.has(id)) elements.set(id, { value: '', checked: false, disabled: false, hidden: false, textContent: '', listeners: {}, addEventListener(event, fn) { this.listeners[event] = fn; } }); return elements.get(id); };
  const calls = [];
  const prefs = { enabled: false, engine: 'deepl-free', incoming_target: 'zh', outgoing_target: 'en' };
  vm.runInNewContext(source, {
    document: { getElementById: (id) => el(id.replace('translation_', '')) },
    window: { __TAURI__: { core: { invoke: async (cmd, args) => {
      calls.push({cmd, args});
      return { preferences: args ? args.update.preferences : prefs, deepl_configured: true, volcengine_configured: false };
    } } } },
  });
  return { el, calls };
}
test('credentials remain write-only; blank keeps saved values and success clears entered fields', async () => {
  const { el, calls } = harness();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(el('deepl_key').value, '');
  assert.equal(el('incoming_target').value, 'zh');
  el('enabled').checked = true;
  await el('save').listeners.click();
  let update = calls.at(-1).args.update;
  assert.equal(update.deepl_key, null); assert.equal(update.secret_key, null);
  assert.equal(update.preferences.enabled, true);
  el('deepl_key').value = 'test-only-key';
  await el('save').listeners.click();
  assert.equal(calls.at(-1).args.update.deepl_key, 'test-only-key');
  assert.equal(el('deepl_key').value, '');
});
test('explicit credential clearing removes all provider keys only after save', async () => {
  const { el, calls } = harness(); await new Promise(resolve => setImmediate(resolve));
  const count = calls.length;
  el('clear').listeners.click(); assert.equal(calls.length, count);
  await el('save').listeners.click();
  for (const name of ['deepl_key', 'access_key', 'secret_key']) assert.equal(calls.at(-1).args.update[name], '');
});
