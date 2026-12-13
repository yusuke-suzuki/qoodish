import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import en from '../dictionaries/en.json' with { type: 'json' };
import { chapterTitle } from './chapterTitle.ts';

describe('chapterTitle', () => {
  it('names the chapter and the site', () => {
    assert.equal(
      chapterTitle(en, { title: 'Autumn in Kyoto' }),
      'Autumn in Kyoto | Qoodish'
    );
  });

  it('names an untitled chapter as such', () => {
    assert.equal(
      chapterTitle(en, { title: '' }),
      `${en['untitled chapter']} | Qoodish`
    );
  });
});
