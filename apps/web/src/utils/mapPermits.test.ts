import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mapPermits } from './mapPermits.ts';

describe('mapPermits', () => {
  it('permits what the map lists for the viewer', () => {
    const map = { permissions: ['edit_map' as const] };

    assert.equal(mapPermits(map, 'edit_map'), true);
    assert.equal(mapPermits(map, 'invite_coauthors'), false);
  });

  it('permits nothing without a map', () => {
    assert.equal(mapPermits(null, 'edit_map'), false);
    assert.equal(mapPermits(undefined, 'edit_map'), false);
  });
});
