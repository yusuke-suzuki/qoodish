import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mapTitle } from './mapTitle.ts';

describe('mapTitle', () => {
  it('names the map and the site', () => {
    assert.equal(mapTitle({ name: 'Kyoto' }), 'Kyoto | Qoodish');
  });
});
