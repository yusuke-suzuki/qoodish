import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { directionsUrl } from './directionsUrl.ts';

const position = { lat: 35.681236, lng: 139.767125 };

describe('directionsUrl', () => {
  it('routes to the coordinates and leaves origin and travel mode out', () => {
    const url = new URL(directionsUrl(position));

    assert.equal(url.origin + url.pathname, 'https://www.google.com/maps/dir/');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      api: '1',
      destination: '35.681236,139.767125'
    });
  });

  it('names the place by its ID and keeps the coordinates as the fallback', () => {
    const url = new URL(directionsUrl(position, 'ChIJC3Cf2PuLGGAROO00ukl8JwA'));

    assert.deepEqual(Object.fromEntries(url.searchParams), {
      api: '1',
      destination: '35.681236,139.767125',
      destination_place_id: 'ChIJC3Cf2PuLGGAROO00ukl8JwA'
    });
  });
});
