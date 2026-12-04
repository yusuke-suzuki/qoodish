import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { characterCount } from './characterCount.ts';

describe('characterCount', () => {
  it('counts a character outside the Basic Multilingual Plane once', () => {
    assert.equal(characterCount('ラーメン🍜'), 5);
  });
});
