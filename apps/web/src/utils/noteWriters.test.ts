import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { noteWriters } from './noteWriters.ts';

const alice = { id: 1, name: 'Alice' };
const bob = { id: 2, name: 'Bob' };

describe('noteWriters', () => {
  it('lists each writer once, in the order of their first note', () => {
    assert.deepEqual(
      noteWriters({
        notes: [{ author: bob }, { author: alice }, { author: bob }]
      }),
      [bob, alice]
    );
  });

  it('lists no one for a pin without notes', () => {
    assert.deepEqual(noteWriters({ notes: [] }), []);
  });
});
