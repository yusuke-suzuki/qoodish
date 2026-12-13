import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import en from '../dictionaries/en.json' with { type: 'json' };
import ja from '../dictionaries/ja.json' with { type: 'json' };
import { notePageTitle, noteTitle } from './noteTitle.ts';

describe('noteTitle', () => {
  it('names the place and the writer in English', () => {
    assert.equal(
      noteTitle(en, 'Soba Nakamura', 'suzukyu'),
      "Soba Nakamura - suzukyu's note"
    );
  });

  it('names the place and the writer in Japanese', () => {
    assert.equal(
      noteTitle(ja, 'そば処 中村', 'suzukyu'),
      'そば処 中村 - suzukyuさんのノート'
    );
  });

  it('inserts names as they are written', () => {
    assert.equal(
      noteTitle(en, '$$ Diner {name}', "$&'s"),
      "$$ Diner {name} - $&'s's note"
    );
  });

  it('falls back to the place alone on a missing key', () => {
    assert.equal(noteTitle({}, 'Soba Nakamura', 'suzukyu'), 'Soba Nakamura');
  });
});

describe('notePageTitle', () => {
  it('adds the map and the site to the note title', () => {
    assert.equal(
      notePageTitle(en, {
        author: { name: 'suzukyu' },
        pin: { name: 'Soba Nakamura', map: { name: 'Kyoto' } }
      }),
      "Soba Nakamura - suzukyu's note - Kyoto | Qoodish"
    );
  });
});
