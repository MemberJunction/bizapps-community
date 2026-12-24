import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkUILayering } from './check-ui-layering.mjs';

describe('check-ui-layering guard', () => {
  it('verifies mjUILayer declarations and zero forbidden router/Explorer/server imports', () => {
    const violations = checkUILayering();
    assert.deepEqual(violations, []);
  });
});
