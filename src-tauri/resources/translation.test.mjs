import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { normalize, valid, sameDraft } = createRequire(import.meta.url)('./translation.js');
test('message validation counts Unicode characters and rejects empty or oversized text', () => {
  assert.equal(normalize('  hello\u00a0world  '), 'hello world');
  assert.equal(valid(' \n '), false);
  assert.equal(valid('你'.repeat(5000)), true);
  assert.equal(valid('😀'.repeat(5000)), true);
  assert.equal(valid('😀'.repeat(5001)), false);
});
test('draft replacement requires the same conversation, editor and original text', () => {
  const editor = {};
  const original = { chat: 'alice', editor, text: 'hello' };
  assert.equal(sameDraft(original, { ...original }), true);
  for (const changed of [{ chat: 'bob' }, { editor: {} }, { text: 'edited' }]) {
    assert.equal(sameDraft(original, { ...original, ...changed }), false);
  }
});
