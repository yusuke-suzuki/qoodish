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
  isEditedElsewhere,
  keepChapterDraft,
  loadChapterDraft
} from './chapterDraftStorage.ts';

function chapter(id: number, authorId: number, title: string): Chapter {
  return {
    title,
    content: createChapterContent({ checkins: [] } as never),
    map_features: { type: 'FeatureCollection', features: [] },
    id,
    author: { id: authorId },
    status: 'published',
    updated_at: '2026-05-03T06:00:00.000Z'
  } as unknown as Chapter;
}

const saved = chapter(1, 9, 'Saved');
const sent = chapter(1, 9, 'Sent');
const typed = chapter(1, 9, 'Typed');

function editsOf({ title, content, map_features }: Chapter) {
  return { title, content, map_features };
}

describe('chapterDraftStorage', () => {
  let storage: ReturnType<typeof memoryStorage>;

  beforeEach(() => {
    storage = memoryStorage();
    installLocalStorage(storage);
  });

  it('keeps the edits per author and chapter, without the status', () => {
    keepChapterDraft(typed, { saved, unanswered: sent });

    assert.deepEqual(loadChapterDraft(chapter(1, 9, 'Saved')), {
      edits: editsOf(typed),
      keptAt: typed.updated_at,
      saved: editsOf(saved),
      unanswered: editsOf(sent)
    });
    assert.equal(loadChapterDraft(chapter(2, 9, 'Saved')), null);
    assert.equal(loadChapterDraft(chapter(1, 8, 'Saved')), null);
  });

  it('forgets only the addressed chapter', () => {
    const other = chapter(2, 9, 'Typed');

    keepChapterDraft(typed, { saved, unanswered: null });
    keepChapterDraft(other, { saved, unanswered: null });
    forgetChapterDraft(typed);

    assert.equal(loadChapterDraft(typed), null);
    assert.notEqual(loadChapterDraft(other), null);
  });

  it('recovers from a corrupted entry', () => {
    storage.store.set('qoodish.chapterDraft.v1:9:1', '{not json');

    assert.equal(loadChapterDraft(saved), null);
  });

  it('stays silent when the store is unavailable', () => {
    installLocalStorage(throwingStorage());

    assert.doesNotThrow(() =>
      keepChapterDraft(typed, { saved, unanswered: null })
    );
    assert.equal(loadChapterDraft(saved), null);
    assert.doesNotThrow(() => forgetChapterDraft(typed));
  });
});

describe('isEditedElsewhere', () => {
  beforeEach(() => installLocalStorage(memoryStorage()));

  it('takes the last saved text, whatever the status, for the text of this device', () => {
    const unpublished: Chapter = { ...saved, status: 'draft' };

    assert.equal(
      isEditedElsewhere(unpublished, { saved, unanswered: null }),
      false
    );
  });

  it('takes a text sent without an answer for the text of this device', () => {
    assert.equal(isEditedElsewhere(sent, { saved, unanswered: sent }), false);
  });

  it('takes the version of a restore without an answer for the text of this device', () => {
    keepChapterDraft(typed, {
      saved,
      unanswered: null,
      restored: { ...sent, image: null },
      etag: '"7"'
    });

    const kept = loadChapterDraft(saved);

    assert.ok(kept);
    assert.deepEqual(kept.restored, { ...editsOf(sent), image: null });
    assert.equal(kept.etag, '"7"');
    assert.equal(isEditedElsewhere(sent, kept), false);
    assert.equal(isEditedElsewhere(typed, kept), true);
  });

  it('takes any other text for an edit made elsewhere', () => {
    assert.equal(isEditedElsewhere(typed, { saved, unanswered: null }), true);
    assert.equal(isEditedElsewhere(typed, { saved, unanswered: sent }), true);
  });
});
