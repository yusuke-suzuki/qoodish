import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pinDescription } from './pinDescription.ts';

describe('pinDescription', () => {
  it('describes the pin by its name, its map and its notes', () => {
    const pin = { name: 'Kinkaku-ji', map: { name: 'Kyoto' }, notes: [{}] };

    assert.equal(
      pinDescription(pin, 'en'),
      'Kinkaku-ji is a pin on Kyoto, with 1 note.'
    );
  });

  it('keeps braces in a name as they are', () => {
    const pin = { name: '{map} Cafe', map: { name: '{notes}' }, notes: [] };

    assert.equal(
      pinDescription(pin, 'en'),
      '{map} Cafe is a pin on {notes}, with 0 notes.'
    );
  });
});
