import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pinTitle } from './pinTitle.ts';

describe('pinTitle', () => {
  it('names the place and its map', () => {
    assert.equal(
      pinTitle({ name: 'Kinkaku-ji', map: { name: 'Kyoto' } }),
      'Kinkaku-ji - Kyoto | Qoodish'
    );
  });
});
