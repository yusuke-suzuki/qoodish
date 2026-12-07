import assert from 'node:assert/strict';
import { beforeEach, describe, it, mock } from 'node:test';
import type { CursorPage, PostWithPin } from '../../types/index.ts';
import {
  apiRequests,
  failWith,
  recordedEvents,
  resetServerActionMocks,
  respondWith,
  revalidatedTags
} from '../test/serverActionMocks.ts';

const page: CursorPage<PostWithPin> = {
  items: [{ id: 12 }] as PostWithPin[],
  nextCursor: 'c2'
};

const getTimelinePosts = mock.fn<
  (cursor: string) => Promise<CursorPage<PostWithPin>>
>(async () => page);

const getUserPosts = mock.fn<
  (
    userId: string,
    lang?: string,
    cursor?: string
  ) => Promise<CursorPage<PostWithPin>>
>(async () => page);
const getMyPosts = mock.fn<
  (lang?: string, cursor?: string) => Promise<CursorPage<PostWithPin>>
>(async () => page);

mock.module(new URL('../lib/posts.ts', import.meta.url).href, {
  namedExports: { getTimelinePosts, getUserPosts, getMyPosts }
});

const actions = () => import('./posts.ts');

const pin = {
  id: 3,
  map: { id: 7 },
  posts: [
    { id: 12, author: { id: 5 } },
    { id: 20, author: { id: 9 } },
    { id: 15, author: { id: 5 } }
  ]
};

beforeEach(resetServerActionMocks);

describe('post pagination', () => {
  it('pages the timeline from the cursor', async () => {
    const { fetchMoreTimelinePosts } = await actions();

    assert.equal(await fetchMoreTimelinePosts('c1'), page);
    assert.deepEqual(getTimelinePosts.mock.calls.at(-1)?.arguments, ['c1']);
  });

  it('pages a user’s posts by their id', async () => {
    const { fetchMoreUserPosts } = await actions();

    assert.equal(await fetchMoreUserPosts(9, 'c1'), page);
    assert.deepEqual(getUserPosts.mock.calls.at(-1)?.arguments, [
      '9',
      undefined,
      'c1'
    ]);
  });

  it('pages the signed-in user’s posts', async () => {
    const { fetchMoreMyPosts } = await actions();

    assert.equal(await fetchMoreMyPosts('c1'), page);
    assert.deepEqual(getMyPosts.mock.calls.at(-1)?.arguments, [
      undefined,
      'c1'
    ]);
  });
});

describe('createPost', () => {
  it('posts on the pin, refreshes it and its author and records the post', async () => {
    const { createPost } = await actions();
    respondWith(pin);

    const result = await createPost(3, { body: 'Again', image_ids: [4] });

    assert.deepEqual(result, { success: true, data: pin });
    assert.deepEqual(apiRequests(), [
      {
        path: '/pins/3/posts',
        method: 'POST',
        body: { body: 'Again', image_ids: [4] }
      }
    ]);
    assert.deepEqual(revalidatedTags(), ['pin:3', 'pins', 'map:7', 'user:9']);
    assert.deepEqual(recordedEvents(), [
      { name: 'create_post', params: { map_id: 7 } }
    ]);
  });

  it('reports the API error without side effects', async () => {
    const { createPost } = await actions();
    failWith('Forbidden', 403);

    const result = await createPost(3, { body: 'Again', image_ids: [] });

    assert.deepEqual(result, { success: false, error: 'Forbidden' });
    assert.deepEqual(revalidatedTags(), []);
    assert.deepEqual(recordedEvents(), []);
  });
});

describe('updatePost', () => {
  it('revises the post and refreshes its pin', async () => {
    const { updatePost } = await actions();
    respondWith(pin);

    const result = await updatePost(3, 12, { body: 'Edited', image_ids: [] });

    assert.deepEqual(result, { success: true, data: pin });
    assert.deepEqual(apiRequests(), [
      {
        path: '/pins/3/posts/12',
        method: 'PATCH',
        body: { body: 'Edited', image_ids: [] }
      }
    ]);
    assert.deepEqual(revalidatedTags(), ['pin:3', 'pins', 'map:7']);
  });

  it('reports the API error without refreshing', async () => {
    const { updatePost } = await actions();
    failWith();

    assert.equal(
      (await updatePost(3, 12, { body: 'Edited', image_ids: [] })).success,
      false
    );
    assert.deepEqual(revalidatedTags(), []);
  });
});

describe('deletePost', () => {
  it('withdraws the post and refreshes its pin, map and author', async () => {
    const { deletePost } = await actions();

    const result = await deletePost(3, 12, 7, 5);

    assert.deepEqual(result, { success: true });
    assert.deepEqual(apiRequests(), [
      { path: '/pins/3/posts/12', method: 'DELETE', body: undefined }
    ]);
    assert.deepEqual(revalidatedTags(), ['pin:3', 'pins', 'map:7', 'user:5']);
  });

  it('reports the API error without refreshing', async () => {
    const { deletePost } = await actions();
    failWith();

    assert.equal((await deletePost(3, 12, 7, 5)).success, false);
    assert.deepEqual(revalidatedTags(), []);
  });
});

describe('likePost and unlikePost', () => {
  it('likes the post, refreshes its pin and records the like', async () => {
    const { likePost } = await actions();

    assert.deepEqual(await likePost(3, 12), { success: true });
    assert.deepEqual(apiRequests(), [
      { path: '/pins/3/posts/12/like', method: 'POST', body: undefined }
    ]);
    assert.deepEqual(revalidatedTags(), ['pin:3']);
    assert.deepEqual(recordedEvents(), [
      { name: 'like', params: { content_type: 'post', item_id: 12 } }
    ]);
  });

  it('removes the like without an event', async () => {
    const { unlikePost } = await actions();

    assert.deepEqual(await unlikePost(3, 12), { success: true });
    assert.deepEqual(apiRequests(), [
      { path: '/pins/3/posts/12/like', method: 'DELETE', body: undefined }
    ]);
    assert.deepEqual(revalidatedTags(), ['pin:3']);
    assert.deepEqual(recordedEvents(), []);
  });

  it('reports the API error without side effects', async () => {
    const { likePost, unlikePost } = await actions();
    failWith();

    assert.equal((await likePost(3, 12)).success, false);
    assert.equal((await unlikePost(3, 12)).success, false);
    assert.deepEqual(revalidatedTags(), []);
    assert.deepEqual(recordedEvents(), []);
  });
});
