import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { textProblem } from './textProblem.ts';

describe('textProblem', () => {
  it('reads text of only spaces as blank', () => {
    assert.equal(textProblem(' 　', 30), 'blank');
  });

  it('reads text of only invisible characters as blank', () => {
    assert.equal(textProblem('\u2800\u3164\u200b', 30), 'blank');
  });

  it('reads text past the limit as too long', () => {
    assert.equal(textProblem('a'.repeat(31), 30), 'too long');
  });

  it('accepts text at the limit', () => {
    assert.equal(textProblem('🍜'.repeat(30), 30), null);
  });
});
