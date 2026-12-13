import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  apiRequests,
  expiredTags,
  failWith,
  recordedEvents,
  resetServerActionMocks,
  revalidatedTags
} from '../test/serverActionMocks.ts';

const actions = () => import('./comments.ts');

beforeEach(resetServerActionMocks);

describe('createComment', () => {
  it('comments on a note, refreshes its pin and records the comment', async () => {
    const { createComment } = await actions();

    const result = await createComment(
      { type: 'note', id: 12, pinId: 3 },
      'Nice spot'
    );

    assert.deepEqual(result, { success: true });
    assert.deepEqual(apiRequests(), [
      {
        path: '/pins/3/notes/12/comments',
        method: 'POST',
        body: { comment: 'Nice spot' }
      }
    ]);
    assert.deepEqual(revalidatedTags(), ['pin:3']);
    assert.deepEqual(recordedEvents(), [
      { name: 'add_comment', params: { content_type: 'note', item_id: 12 } }
    ]);
  });

  it('comments on a chapter through the chapter endpoint', async () => {
    const { createComment } = await actions();

    await createComment({ type: 'chapter', id: 8 }, 'Lovely read');

    assert.equal(apiRequests()[0].path, '/chapters/8/comments');
    assert.deepEqual(revalidatedTags(), ['chapter:8']);
    assert.deepEqual(recordedEvents(), [
      { name: 'add_comment', params: { content_type: 'chapter', item_id: 8 } }
    ]);
  });

  it('reports the API error without side effects', async () => {
    const { createComment } = await actions();
    failWith('Comment is too long', 422);

    const result = await createComment({ type: 'note', id: 12, pinId: 3 }, 'x');

    assert.deepEqual(result, { success: false, error: 'Comment is too long' });
    assert.deepEqual(revalidatedTags(), []);
    assert.deepEqual(recordedEvents(), []);
  });
});

describe('updateComment', () => {
  it('revises a note comment and refreshes its pin', async () => {
    const { updateComment } = await actions();

    const result = await updateComment(
      { type: 'note', id: 12, pinId: 3 },
      40,
      'Same here, again'
    );

    assert.deepEqual(result, { success: true });
    assert.deepEqual(apiRequests(), [
      {
        path: '/pins/3/notes/12/comments/40',
        method: 'PATCH',
        body: { comment: 'Same here, again' }
      }
    ]);
    assert.deepEqual(expiredTags(), ['pin:3']);
  });

  it('revises a chapter comment through the chapter endpoint', async () => {
    const { updateComment } = await actions();

    await updateComment({ type: 'chapter', id: 8 }, 41, 'Lovely read!');

    assert.equal(apiRequests()[0].path, '/chapters/8/comments/41');
    assert.deepEqual(expiredTags(), ['chapter:8']);
  });

  it('reports the API error without refreshing', async () => {
    const { updateComment } = await actions();
    failWith('Comment is too long', 422);

    const result = await updateComment(
      { type: 'note', id: 12, pinId: 3 },
      40,
      'x'
    );

    assert.deepEqual(result, { success: false, error: 'Comment is too long' });
    assert.deepEqual(expiredTags(), []);
  });
});

describe('comments on a note', () => {
  it('comments under the note and refreshes its pin', async () => {
    const { createComment, deleteComment } = await actions();
    const note = { type: 'note', id: 12, pinId: 3 } as const;

    await createComment(note, 'Same here');
    await deleteComment(note, 40);

    assert.deepEqual(apiRequests(), [
      {
        path: '/pins/3/notes/12/comments',
        method: 'POST',
        body: { comment: 'Same here' }
      },
      {
        path: '/pins/3/notes/12/comments/40',
        method: 'DELETE',
        body: undefined
      }
    ]);
    assert.deepEqual(revalidatedTags(), ['pin:3']);
    assert.deepEqual(expiredTags(), ['pin:3']);
    assert.deepEqual(recordedEvents(), [
      { name: 'add_comment', params: { content_type: 'note', item_id: 12 } }
    ]);
  });
});

describe('deleteComment', () => {
  it('deletes the comment and refreshes its subject', async () => {
    const { deleteComment } = await actions();

    const result = await deleteComment({ type: 'chapter', id: 8 }, 21);

    assert.deepEqual(result, { success: true });
    assert.deepEqual(apiRequests(), [
      { path: '/chapters/8/comments/21', method: 'DELETE', body: undefined }
    ]);
    assert.deepEqual(expiredTags(), ['chapter:8']);
    assert.deepEqual(revalidatedTags(), []);
    assert.deepEqual(recordedEvents(), []);
  });

  it('reports the API error without refreshing', async () => {
    const { deleteComment } = await actions();
    failWith();

    const result = await deleteComment({ type: 'note', id: 12, pinId: 3 }, 21);

    assert.deepEqual(result, { success: false, error: 'Forbidden' });
    assert.deepEqual(expiredTags(), []);
  });
});

describe('restoreComment', () => {
  it('brings the comment back and refreshes its subject', async () => {
    const { restoreComment } = await actions();

    const result = await restoreComment({ type: 'note', id: 12, pinId: 3 }, 21);

    assert.deepEqual(result, { success: true });
    assert.deepEqual(apiRequests(), [
      {
        path: '/pins/3/notes/12/comments/21/restore',
        method: 'POST',
        body: undefined
      }
    ]);
    assert.deepEqual(revalidatedTags(), ['pin:3']);
    assert.deepEqual(expiredTags(), []);
  });

  it('reports the API error without refreshing', async () => {
    const { restoreComment } = await actions();
    failWith();

    const result = await restoreComment({ type: 'chapter', id: 8 }, 21);

    assert.deepEqual(result, { success: false, error: 'Forbidden' });
    assert.deepEqual(revalidatedTags(), []);
  });
});
