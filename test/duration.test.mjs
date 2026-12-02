import test from 'node:test';
import assert from 'node:assert';
import { parseDuration } from '../ui/duration.mjs';
test('parseDuration', () => {
  assert.strictEqual(parseDuration('1:30'), 5400);
  assert.strictEqual(parseDuration('1,5'), 5400);
  assert.strictEqual(parseDuration('90m'), 5400);
  assert.strictEqual(parseDuration('1h 30m'), 5400);
  assert.strictEqual(parseDuration('2h'), 7200);
  assert.strictEqual(parseDuration('abc'), 0);
});
