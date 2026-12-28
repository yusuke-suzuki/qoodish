import assert from 'node:assert/strict';
import { beforeEach, describe, it, mock } from 'node:test';
import type { NoteWithPin } from '@qoodish/api-contract';
import type { CursorPage } from '../lib/api.ts';
import {
  apiFetch,
  apiRequests,
  expiredTags,
  failWith,
  recordedEvents,
  resetServerActionMocks,
  respondWith,
  revalidatedTags
} from '../test/serverActionMocks.ts';

const page: CursorPage<NoteWithPin> = {
  items: [{ id: 12 }] as NoteWithPin[],
  nextCursor: 'c2'
};

const getTimelineNotes = mock.fn<
  (cursor: string) => Promise<CursorPage<NoteWithPin>>
>(async () => page);

const getUserNotes = mock.fn<
  (
    userId: string,
    lang?: string,
    cursor?: string
  ) => Promise<CursorPage<NoteWithPin>>
>(async () => page);
const getNoteFeed = mock.fn<
  (lang: string, cursor: string) => Promise<CursorPage<NoteWithPin>>
>(async () => page);
const getMyNotes = mock.fn<
  (lang?: string, cursor?: string) => Promise<CursorPage<NoteWithPin>>
>(async () => page);

mock.module(new URL('../lib/notes.ts', import.meta.url).href, {
  namedExports: { getTimelineNotes, getNoteFeed, getUserNotes, getMyNotes }
});

const actions = () => import('./notes.ts');

const pin = {
  id: 3,
  map: { id: 7 },
  notes: [
    { id: 12, author: { id: 5 }, editable: false },
    { id: 20, author: { id: 5 }, editable: false },
    { id: 15, author: { id: 9 }, editable: true }
  ]
};

beforeEach(resetServerActionMocks);

describe('note pagination', () => {
  it('pages the timeline from the cursor', async () => {
    const { fetchMoreTimelineNotes } = await actions();

    assert.equal(await fetchMoreTimelineNotes('c1'), page);
    assert.deepEqual(getTimelineNotes.mock.calls.at(-1)?.arguments, ['c1']);
  });

  it('pages the public note feed in the reader’s language', async () => {
    const { fetchMoreNoteFeed } = await actions();

    assert.equal(await fetchMoreNoteFeed('ja', 'c1'), page);
    assert.deepEqual(getNoteFeed.mock.calls.at(-1)?.arguments, ['ja', 'c1']);
  });

  it('pages a user’s notes by their id', async () => {
    const { fetchMoreUserNotes } = await actions();

    assert.equal(await fetchMoreUserNotes(9, 'c1'), page);
    assert.deepEqual(getUserNotes.mock.calls.at(-1)?.arguments, [
      '9',
      undefined,
      'c1'
    ]);
  });

  it('pages the signed-in user’s notes', async () => {
    const { fetchMoreMyNotes } = await actions();

    assert.equal(await fetchMoreMyNotes('c1'), page);
    assert.deepEqual(getMyNotes.mock.calls.at(-1)?.arguments, [
      undefined,
      'c1'
    ]);
  });
});

describe('createNote', () => {
  it('notes on the pin, refreshes it and the writer, not a newer note’s writer, and records the note', async () => {
    const { createNote } = await actions();
    respondWith(pin);

    const result = await createNote(3, { body: 'Again', image_ids: [4] });

    assert.deepEqual(result, { success: true, data: pin });
    assert.deepEqual(apiRequests(), [
      {
        path: '/pins/3/notes',
        method: 'POST',
        body: { body: 'Again', image_ids: [4] }
      }
    ]);
    assert.deepEqual(revalidatedTags(), ['pin:3', 'pins', 'map:7', 'user:9']);
    assert.deepEqual(recordedEvents(), [
      { name: 'create_note', params: { map_id: 7 } }
    ]);
  });

  it('reports the API error without side effects', async () => {
    const { createNote } = await actions();
    failWith('Forbidden', 403);

    const result = await createNote(3, { body: 'Again', image_ids: [] });

    assert.deepEqual(result, { success: false, error: 'Forbidden' });
    assert.deepEqual(revalidatedTags(), []);
    assert.deepEqual(recordedEvents(), []);
  });
});

describe('updateNote', () => {
  it('revises the note and refreshes its pin', async () => {
    const { updateNote } = await actions();
    respondWith(pin);

    const result = await updateNote(3, 12, { body: 'Edited', image_ids: [] });

    assert.deepEqual(result, { success: true, data: pin });
    assert.deepEqual(apiRequests(), [
      {
        path: '/pins/3/notes/12',
        method: 'PATCH',
        body: { body: 'Edited', image_ids: [] }
      }
    ]);
    assert.deepEqual(expiredTags(), ['pin:3', 'pins', 'map:7']);
    assert.deepEqual(revalidatedTags(), []);
  });

  it('names the revision that was edited', async () => {
    const { updateNote } = await actions();
    respondWith(pin);

    await updateNote(3, 12, { body: 'Edited', image_ids: [] }, '"8"');

    assert.deepEqual(apiFetch.mock.calls[0].arguments[1]?.headers, {
      'If-Match': '"8"'
    });
  });

  it('reports the API error without refreshing', async () => {
    const { updateNote } = await actions();
    failWith();

    assert.equal(
      (await updateNote(3, 12, { body: 'Edited', image_ids: [] })).success,
      false
    );
    assert.deepEqual(expiredTags(), []);
  });
});

describe('deleteNote', () => {
  it('withdraws the note and refreshes its pin, map and author', async () => {
    const { deleteNote } = await actions();

    const result = await deleteNote(3, 12, 7, 5);

    assert.deepEqual(result, { success: true });
    assert.deepEqual(apiRequests(), [
      { path: '/pins/3/notes/12', method: 'DELETE', body: undefined }
    ]);
    assert.deepEqual(expiredTags(), ['pin:3', 'pins', 'map:7', 'user:5']);
    assert.deepEqual(revalidatedTags(), []);
  });

  it('reports the API error without refreshing', async () => {
    const { deleteNote } = await actions();
    failWith();

    assert.equal((await deleteNote(3, 12, 7, 5)).success, false);
    assert.deepEqual(expiredTags(), []);
  });
});

describe('restoreNote', () => {
  it('brings the note back and refreshes its pin, map and author', async () => {
    const { restoreNote } = await actions();
    respondWith(pin);

    const result = await restoreNote(3, 12, 7, 5);

    assert.deepEqual(result, { success: true, data: pin });
    assert.deepEqual(apiRequests(), [
      { path: '/pins/3/notes/12/restore', method: 'POST', body: undefined }
    ]);
    assert.deepEqual(revalidatedTags(), ['pin:3', 'pins', 'map:7', 'user:5']);
    assert.deepEqual(expiredTags(), []);
  });

  it('reports the API error without refreshing', async () => {
    const { restoreNote } = await actions();
    failWith();

    assert.equal((await restoreNote(3, 12, 7, 5)).success, false);
    assert.deepEqual(revalidatedTags(), []);
  });
});

describe('likeNote and unlikeNote', () => {
  it('likes the note, refreshes its pin and records the like', async () => {
    const { likeNote } = await actions();

    assert.deepEqual(await likeNote(3, 12), { success: true });
    assert.deepEqual(apiRequests(), [
      { path: '/pins/3/notes/12/like', method: 'POST', body: undefined }
    ]);
    assert.deepEqual(revalidatedTags(), ['pin:3']);
    assert.deepEqual(recordedEvents(), [
      { name: 'like', params: { content_type: 'note', item_id: 12 } }
    ]);
  });

  it('removes the like without an event', async () => {
    const { unlikeNote } = await actions();

    assert.deepEqual(await unlikeNote(3, 12), { success: true });
    assert.deepEqual(apiRequests(), [
      { path: '/pins/3/notes/12/like', method: 'DELETE', body: undefined }
    ]);
    assert.deepEqual(revalidatedTags(), ['pin:3']);
    assert.deepEqual(recordedEvents(), []);
  });

  it('reports the API error without side effects', async () => {
    const { likeNote, unlikeNote } = await actions();
    failWith();

    assert.equal((await likeNote(3, 12)).success, false);
    assert.equal((await unlikeNote(3, 12)).success, false);
    assert.deepEqual(revalidatedTags(), []);
    assert.deepEqual(recordedEvents(), []);
  });
});
