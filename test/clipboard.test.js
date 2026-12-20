import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plainNumbers } from '../src/clipboard.js';

test('copied numbers can be pasted into other programs', () => {
  assert.equal(plainNumbers('1.711224524×10⁹⁸'), '1.711224524e98');
  assert.equal(plainNumbers('−1.5×10⁻¹²'), '-1.5e-12');
  assert.equal(plainNumbers('2 + 3×10⁵i'), '2 + 3e5i');
  assert.equal(plainNumbers('4/3'), '4/3');
});
