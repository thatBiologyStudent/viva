import test from 'node:test';
import assert from 'node:assert/strict';
import { isNewer } from './update';

test('versions are compared as numbers, not as text', () => {
  assert.ok(isNewer('0.10.0', '0.9.9'));
  assert.ok(isNewer('v1.0.0', '0.9.9'));
  assert.ok(isNewer('0.1.1', '0.1'));
  assert.ok(!isNewer('0.1.0', '0.1'));
  assert.ok(!isNewer('0.1.0', '0.1.0'));
  assert.ok(!isNewer('0.1.9', '0.2.0'));
});
