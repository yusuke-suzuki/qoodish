import type {
  CursorPage,
  GuestPostWithPin,
  PostItem,
  PostWithPin
} from '../../types/index.ts';
import { apiFetch, apiFetchPage, assertApiAvailable } from './api.ts';
import { CONTENT_TAG, mapTag, PINS_TAG, pinTag } from './cacheTags.ts';
import { cachePublic } from './publicCache.ts';

export function getTimelinePosts(
  cursor?: string
): Promise<CursorPage<PostWithPin>> {
  return apiFetchPage<PostWithPin>('/posts', { cursor });
}

export async function getPostFeed(
  lang: string,
  cursor?: string
): Promise<CursorPage<GuestPostWithPin>> {
  'use cache';
  await cachePublic(cursor ? 300 : 900, [PINS_TAG]);
  return apiFetchPage<GuestPostWithPin>('/posts', {
    lang,
    guest: true,
    cursor
  });
}

async function fetchPost(
  postId: string,
  lang: string,
  guest: boolean
): Promise<PostItem | null> {
  const path = `/posts/${postId}`;
  const { data, status } = await apiFetch<PostItem>(path, { lang, guest });
  assertApiAvailable(status, path);
  return data;
}

async function getPublicPost(
  postId: string,
  lang: string
): Promise<PostItem | null> {
  'use cache';
  await cachePublic(300, [CONTENT_TAG]);
  const post = await fetchPost(postId, lang, true);

  if (post) {
    await cachePublic(300, [pinTag(post.pin.id), mapTag(post.pin.map.id)]);
  }

  return post;
}

export function getPost(
  postId: string,
  lang: string,
  token?: string
): Promise<PostItem | null> {
  return token ? fetchPost(postId, lang, false) : getPublicPost(postId, lang);
}
