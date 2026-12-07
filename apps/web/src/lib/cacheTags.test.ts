import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { noteListTags } from './cacheTags.ts';

describe('noteListTags', () => {
  it('tags the pin and the map of each note once', () => {
    const notes = [
      { pin: { id: 1, map: { id: 10 } } },
      { pin: { id: 1, map: { id: 10 } } },
      { pin: { id: 2, map: { id: 10 } } },
      { pin: { id: 3, map: { id: 20 } } }
    ];

    assert.deepEqual(noteListTags(notes), [
      'pin:1',
      'map:10',
      'pin:2',
      'pin:3',
      'map:20'
    ]);
  });
});
