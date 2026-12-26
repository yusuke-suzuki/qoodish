import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Chapter } from '../lib/chapters.ts';
import {
  installLocalStorage,
  memoryStorage,
  throwingStorage
} from '../test/localStorage.ts';
import { createChapterContent } from './chapterContent.ts';
import {
  forgetChapterDraft,
  keepChapterDraft,
  loadChapterDraft,
  sameEdits
} from './chapterDraftStorage.ts';

const KEPT_AT = '2026-05-03T06:00:00.000Z';
const EDITS = {
  title: 'Day one',
  content: createChapterContent({ checkins: [] } as never),
  map_features: { type: 'FeatureCollection' as const, features: [] }
};

function chapter(id: number, authorId: number): Chapter {
  return {
    ...EDITS,
    id,
    author: { id: authorId },
    status: 'published',
    updated_at: KEPT_AT
  } as unknown as Chapter;
}

describe('chapterDraftStorage', () => {
  let storage: ReturnType<typeof memoryStorage>;

  beforeEach(() => {
    storage = memoryStorage();
    installLocalStorage(storage);
  });

  it('keeps the edits per author and chapter, without the status', () => {
    keepChapterDraft(chapter(1, 9));

    assert.deepEqual(loadChapterDraft(chapter(1, 9)), {
      ...EDITS,
      keptAt: KEPT_AT
    });
    assert.equal(loadChapterDraft(chapter(2, 9)), null);
    assert.equal(loadChapterDraft(chapter(1, 8)), null);
  });

  it('forgets only the addressed chapter', () => {
    keepChapterDraft(chapter(1, 9));
    keepChapterDraft(chapter(2, 9));
    forgetChapterDraft(chapter(1, 9));

    assert.equal(loadChapterDraft(chapter(1, 9)), null);
    assert.notEqual(loadChapterDraft(chapter(2, 9)), null);
  });

  it('recovers from a corrupted entry', () => {
    storage.store.set('qoodish.chapterDraft.v1:9:1', '{not json');

    assert.equal(loadChapterDraft(chapter(1, 9)), null);
  });

  it('stays silent when the store is unavailable', () => {
    installLocalStorage(throwingStorage());

    assert.doesNotThrow(() => keepChapterDraft(chapter(1, 9)));
    assert.equal(loadChapterDraft(chapter(1, 9)), null);
    assert.doesNotThrow(() => forgetChapterDraft(chapter(1, 9)));
  });
});

describe('sameEdits', () => {
  it('compares the title, the text and the markers', () => {
    assert.equal(sameEdits(EDITS, structuredClone(EDITS)), true);
    assert.equal(sameEdits(EDITS, { ...EDITS, title: 'Day two' }), false);
  });

  it('ignores the order of keys', () => {
    const { type, features } = EDITS.map_features;

    assert.equal(
      sameEdits(EDITS, { ...EDITS, map_features: { features, type } }),
      true
    );
  });
});
