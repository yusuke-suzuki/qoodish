import assert from 'node:assert/strict';
import { beforeEach, describe, it, mock } from 'node:test';
import type { SerializedEditorState } from 'lexical';
import type { CursorPage } from '../lib/api.ts';
import type { Chapter, ChapterDraft } from '../lib/chapters.ts';
import { buildCheckin, buildJourney } from '../test/journeys.ts';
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
import { createChapterContent } from '../utils/chapterContent.ts';
import { createMapFeatures } from '../utils/mapFeatures.ts';

const getChapterFeed =
  mock.fn<(lang: string, cursor: string) => Promise<CursorPage<Chapter>>>();

mock.module(new URL('../lib/chapters.ts', import.meta.url).href, {
  namedExports: { getChapterFeed }
});

const actions = () => import('./chapters.ts');

const content = { root: { children: [] } } as unknown as SerializedEditorState;

function chapter(overrides: Partial<Chapter> = {}): Chapter {
  return {
    id: 5,
    map_id: 2,
    author: { id: 9 },
    ...overrides
  } as Chapter;
}

function chapterDraft(overrides: Partial<ChapterDraft> = {}): ChapterDraft {
  return { ...chapter(), unpublished_changes: true, ...overrides };
}

function respondToStaleSave(): ChapterDraft {
  const current = chapterDraft({ title: 'From the laptop' });

  apiFetch.mock.mockImplementation(async (_path, options) =>
    options?.method === 'PUT'
      ? { data: null, error: 'Changed', status: 412 }
      : { data: current, error: null, status: 200, etag: '"8"' }
  );

  return current;
}

beforeEach(() => {
  resetServerActionMocks();
  getChapterFeed.mock.resetCalls();
});

describe('fetchMoreChapterFeed', () => {
  it('pages the chapter feed from the cursor', async () => {
    const { fetchMoreChapterFeed } = await actions();
    const page = { items: [chapter()], nextCursor: 'c2' };
    getChapterFeed.mock.mockImplementation(async () => page);

    const result = await fetchMoreChapterFeed('ja', 'c1');

    assert.equal(result, page);
    assert.deepEqual(getChapterFeed.mock.calls[0].arguments, ['ja', 'c1']);
  });
});

describe('createChapter', () => {
  it('creates the chapter on the map and records it', async () => {
    const { createChapter } = await actions();
    const created = chapter();
    respondWith(created, 201);

    const result = await createChapter(2, {
      title: 'Day one',
      content,
      journey_id: 11
    });

    assert.deepEqual(result, { success: true, data: created });
    assert.deepEqual(apiRequests(), [
      {
        path: '/maps/2/chapters',
        method: 'POST',
        body: { title: 'Day one', content, journey_id: 11 }
      }
    ]);
    assert.deepEqual(revalidatedTags(), ['chapters', 'map:2', 'user:9']);
    assert.deepEqual(recordedEvents(), [
      { name: 'create_chapter', params: { map_id: 2 } }
    ]);
  });

  it('reports the API error without side effects', async () => {
    const { createChapter } = await actions();
    failWith('Title is required', 422);

    const result = await createChapter(2, { title: '', content });

    assert.deepEqual(result, { success: false, error: 'Title is required' });
    assert.deepEqual(revalidatedTags(), []);
    assert.deepEqual(recordedEvents(), []);
  });
});

describe('writeJourneyChapter', () => {
  const journey = buildJourney([
    buildCheckin(1, '2026-08-01T01:00:00Z', { note: 'Slurped' })
  ]);

  function respondByPath(responses: Record<string, unknown>): void {
    apiFetch.mock.mockImplementation(async (path) => ({
      data: responses[path] ?? null,
      error: null,
      status: 200
    }));
  }

  it('creates a chapter on the journey map from its check-ins', async () => {
    const { writeJourneyChapter } = await actions();
    const created = chapter({ map_id: 10 });
    respondByPath({ '/me/journeys/1': journey, '/maps/10/chapters': created });

    const result = await writeJourneyChapter(1, 'Untitled');

    assert.deepEqual(result, { success: true, data: created });
    assert.deepEqual(apiRequests(), [
      { path: '/me/journeys/1', method: undefined, body: undefined },
      {
        path: '/maps/10/chapters',
        method: 'POST',
        body: JSON.parse(
          JSON.stringify({
            title: 'Untitled',
            content: createChapterContent(journey),
            map_features: createMapFeatures(journey),
            journey_id: 1
          })
        )
      }
    ]);
  });

  it('writes nothing for a journey whose map was deleted', async () => {
    const { writeJourneyChapter } = await actions();
    respondByPath({ '/me/journeys/1': { ...journey, map_id: null } });

    const result = await writeJourneyChapter(1, 'Untitled');

    assert.deepEqual(result, { success: false, error: undefined });
    assert.equal(apiRequests().length, 1);
  });

  it('reports a journey it cannot read', async () => {
    const { writeJourneyChapter } = await actions();
    failWith('Not Found', 404);

    const result = await writeJourneyChapter(1, 'Untitled');

    assert.deepEqual(result, { success: false, error: 'Not Found' });
    assert.equal(apiRequests().length, 1);
  });
});

describe('saveChapterDraft', () => {
  it('saves the draft and leaves what guests are served', async () => {
    const { saveChapterDraft } = await actions();
    const saved = chapterDraft({ status: 'published' });
    respondWith(saved);

    const result = await saveChapterDraft(5, { title: 'Renamed' });

    assert.deepEqual(result, {
      success: true,
      data: saved,
      status: 200,
      etag: undefined
    });
    assert.deepEqual(apiRequests(), [
      {
        path: '/me/chapters/5/draft',
        method: 'PUT',
        body: { title: 'Renamed' }
      }
    ]);
    assert.deepEqual(expiredTags(), []);
    assert.deepEqual(recordedEvents(), []);
  });

  it('reports the API error', async () => {
    const { saveChapterDraft } = await actions();
    failWith('Title is required', 422);

    assert.deepEqual(await saveChapterDraft(5, { title: '' }), {
      success: false,
      error: 'Title is required',
      status: 422
    });
  });

  it('answers the current draft when the version it edited was replaced', async () => {
    const { saveChapterDraft } = await actions();
    const current = respondToStaleSave();

    const result = await saveChapterDraft(5, { title: 'From here' }, '"7"');

    assert.deepEqual(result, {
      success: false,
      data: current,
      status: 200,
      etag: '"8"'
    });
    assert.deepEqual(apiFetch.mock.calls[0].arguments[1]?.headers, {
      'If-Match': '"7"'
    });
    assert.deepEqual(
      apiRequests().map(({ path, method }) => [path, method]),
      [
        ['/me/chapters/5/draft', 'PUT'],
        ['/me/chapters/5/draft', undefined]
      ]
    );
    assert.deepEqual(expiredTags(), [
      'chapter:5',
      'chapters',
      'map:2',
      'user:9'
    ]);
  });
});

describe('restoreChapterRevision', () => {
  it('answers the draft that holds the restored version', async () => {
    const { restoreChapterRevision } = await actions();
    const restored = chapterDraft({ title: 'First edition' });
    respondWith(restored);

    assert.deepEqual(await restoreChapterRevision(5, 7, '"8"'), {
      success: true,
      data: restored,
      status: 200,
      etag: undefined
    });
    assert.deepEqual(apiRequests(), [
      {
        path: '/me/chapters/5/revisions/7/restore',
        method: 'POST',
        body: undefined
      }
    ]);
    assert.deepEqual(apiFetch.mock.calls[0].arguments[1]?.headers, {
      'If-Match': '"8"'
    });
  });
});

describe('undoChapterRestore', () => {
  it('restores the version that the restore replaced', async () => {
    const { undoChapterRestore } = await actions();
    const answers = [
      [{ id: 9 }, { id: 8 }, { id: 7 }],
      chapterDraft({ title: 'Second edition' })
    ];
    apiFetch.mock.mockImplementation(async () => ({
      data: answers.shift(),
      error: null,
      status: 200,
      etag: '"10"'
    }));

    const { success, data } = await undoChapterRestore(5, '"9"');

    assert.equal(success, true);
    assert.equal(data?.title, 'Second edition');
    assert.deepEqual(
      apiRequests().map(({ path }) => path),
      ['/me/chapters/5/revisions', '/me/chapters/5/revisions/8/restore']
    );
    assert.deepEqual(apiFetch.mock.calls[1].arguments[1]?.headers, {
      'If-Match': '"9"'
    });
  });
});

describe('updateChapter', () => {
  it('turns a chapter back into a draft without recording a publish', async () => {
    const { updateChapter } = await actions();
    const updated = chapter({ status: 'draft' });
    respondWith(updated);

    const result = await updateChapter(
      5,
      { title: 'Renamed', status: 'draft' },
      undefined,
      'published'
    );

    assert.deepEqual(result, {
      success: true,
      data: { ...updated, unpublished_changes: false },
      status: 200,
      etag: undefined
    });
    assert.deepEqual(apiRequests(), [
      {
        path: '/me/chapters/5',
        method: 'PUT',
        body: { title: 'Renamed', status: 'draft' }
      }
    ]);
    assert.deepEqual(expiredTags(), [
      'chapter:5',
      'chapters',
      'map:2',
      'user:9'
    ]);
    assert.deepEqual(revalidatedTags(), []);
    assert.deepEqual(recordedEvents(), []);
  });

  it('records a publish when the status becomes published', async () => {
    const { updateChapter } = await actions();
    respondWith(chapter({ status: 'published' }));

    await updateChapter(5, { status: 'published' }, undefined, 'draft');

    assert.deepEqual(recordedEvents(), [
      { name: 'publish_chapter', params: { chapter_id: 5 } }
    ]);
  });

  it('does not record a publish for an update of a published chapter', async () => {
    const { updateChapter } = await actions();
    respondWith(chapter({ status: 'published' }));

    await updateChapter(5, { status: 'published' }, undefined, 'published');

    assert.deepEqual(recordedEvents(), []);
  });

  it('skips the map tag for a chapter outside any map', async () => {
    const { updateChapter } = await actions();
    respondWith(chapter({ map_id: null }));

    await updateChapter(5, { status: 'published' });

    assert.deepEqual(expiredTags(), ['chapter:5', 'chapters', 'user:9']);

    assert.deepEqual(revalidatedTags(), []);
  });

  it('reports a refused publish without side effects', async () => {
    const { updateChapter } = await actions();
    failWith('Forbidden', 403);

    const result = await updateChapter(5, { status: 'published' });

    assert.deepEqual(result, {
      success: false,
      error: 'Forbidden',
      status: 403
    });
    assert.deepEqual(expiredTags(), []);
    assert.deepEqual(recordedEvents(), []);
  });

  it('answers the current draft when the version it edited was replaced', async () => {
    const { updateChapter } = await actions();
    const current = respondToStaleSave();

    const result = await updateChapter(5, { status: 'published' }, '"7"');

    assert.deepEqual(result, {
      success: false,
      data: current,
      status: 200,
      etag: '"8"'
    });
    assert.deepEqual(apiFetch.mock.calls[0].arguments[1]?.headers, {
      'If-Match': '"7"'
    });
    assert.deepEqual(
      apiRequests().map(({ path, method }) => [path, method]),
      [
        ['/me/chapters/5', 'PUT'],
        ['/me/chapters/5/draft', undefined]
      ]
    );
    assert.deepEqual(expiredTags(), [
      'chapter:5',
      'chapters',
      'map:2',
      'user:9'
    ]);
  });
});

describe('deleteChapter', () => {
  it('deletes the chapter and refreshes every list it appeared in', async () => {
    const { deleteChapter } = await actions();

    const result = await deleteChapter(5, 2, 9);

    assert.deepEqual(result, { success: true });
    assert.deepEqual(apiRequests(), [
      { path: '/me/chapters/5', method: 'DELETE', body: undefined }
    ]);
    assert.deepEqual(expiredTags(), [
      'chapter:5',
      'chapters',
      'map:2',
      'user:9'
    ]);
    assert.deepEqual(revalidatedTags(), []);
  });

  it('skips the map when the chapter has lost its map', async () => {
    const { deleteChapter } = await actions();

    await deleteChapter(5, null, 9);

    assert.deepEqual(expiredTags(), ['chapter:5', 'chapters', 'user:9']);

    assert.deepEqual(revalidatedTags(), []);
  });

  it('reports the API error without refreshing', async () => {
    const { deleteChapter } = await actions();
    failWith();

    const result = await deleteChapter(5, 2, 9);

    assert.deepEqual(result, { success: false, error: 'Forbidden' });
    assert.deepEqual(expiredTags(), []);
  });
});

describe('restoreChapter', () => {
  it('brings the chapter back and refreshes every list it appears in', async () => {
    const { restoreChapter } = await actions();
    const chapter = { id: 5 };
    respondWith(chapter);

    const result = await restoreChapter(5, 2, 9);

    assert.deepEqual(result, { success: true, data: chapter });
    assert.deepEqual(apiRequests(), [
      { path: '/me/chapters/5/restore', method: 'POST', body: undefined }
    ]);
    assert.deepEqual(revalidatedTags(), [
      'chapter:5',
      'chapters',
      'map:2',
      'user:9'
    ]);
    assert.deepEqual(expiredTags(), []);
  });

  it('reports the API error without refreshing', async () => {
    const { restoreChapter } = await actions();
    failWith('Not found', 404);

    assert.deepEqual(await restoreChapter(5, null, 9), {
      success: false,
      error: 'Not found'
    });
    assert.deepEqual(revalidatedTags(), []);
  });
});
