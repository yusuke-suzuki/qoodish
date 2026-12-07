'use server';

import type {
  CursorPage,
  Pin,
  PostItem,
  PostWithPin
} from '../../types/index.ts';
import { apiFetch } from '../lib/api.ts';
import { mapTag, PINS_TAG, pinTag, userTag } from '../lib/cacheTags.ts';
import { recordEvent } from '../lib/events.ts';
import { getMyPosts, getTimelinePosts, getUserPosts } from '../lib/posts.ts';
import { revalidateTags } from '../lib/revalidate.ts';

type PostParams = {
  body: string;
  image_ids: number[];
};

type ActionResult<T = null> = {
  success: boolean;
  data?: T | null;
  error?: string;
};

export async function fetchMoreTimelinePosts(
  cursor: string
): Promise<CursorPage<PostWithPin>> {
  return getTimelinePosts(cursor);
}

export async function fetchMoreUserPosts(
  userId: number,
  cursor: string
): Promise<CursorPage<PostItem>> {
  return getUserPosts(String(userId), undefined, cursor);
}

export async function fetchMoreMyPosts(
  cursor: string
): Promise<CursorPage<PostItem>> {
  return getMyPosts(undefined, cursor);
}

function pinTags(pinId: number, pin: Pin | null): (string | null)[] {
  return [pinTag(pinId), PINS_TAG, pin && mapTag(pin.map.id)];
}

function newestPost(pin: Pin): Pin['posts'][number] | undefined {
  return pin.posts.reduce<Pin['posts'][number] | undefined>(
    (newest, post) => (newest && newest.id > post.id ? newest : post),
    undefined
  );
}

export async function createPost(
  pinId: number,
  params: PostParams
): Promise<ActionResult<Pin>> {
  const { data, error } = await apiFetch<Pin>(`/pins/${pinId}/posts`, {
    method: 'POST',
    body: JSON.stringify(params)
  });

  if (error) {
    return { success: false, error };
  }

  const author = data && newestPost(data)?.author;

  revalidateTags([...pinTags(pinId, data), author && userTag(author.id)]);
  if (data) {
    recordEvent({ name: 'create_post', params: { map_id: data.map.id } });
  }

  return { success: true, data };
}

export async function updatePost(
  pinId: number,
  postId: number,
  params: PostParams
): Promise<ActionResult<Pin>> {
  const { data, error } = await apiFetch<Pin>(
    `/pins/${pinId}/posts/${postId}`,
    { method: 'PATCH', body: JSON.stringify(params) }
  );

  if (error) {
    return { success: false, error };
  }

  revalidateTags(pinTags(pinId, data));

  return { success: true, data };
}

export async function deletePost(
  pinId: number,
  postId: number,
  mapId: number,
  authorId: number
): Promise<ActionResult> {
  const { error } = await apiFetch(`/pins/${pinId}/posts/${postId}`, {
    method: 'DELETE'
  });

  if (error) {
    return { success: false, error };
  }

  revalidateTags([pinTag(pinId), PINS_TAG, mapTag(mapId), userTag(authorId)]);

  return { success: true };
}

export async function likePost(
  pinId: number,
  postId: number
): Promise<ActionResult> {
  const { error } = await apiFetch(`/pins/${pinId}/posts/${postId}/like`, {
    method: 'POST'
  });

  if (error) {
    return { success: false, error };
  }

  revalidateTags([pinTag(pinId)]);
  recordEvent({
    name: 'like',
    params: { content_type: 'post', item_id: postId }
  });

  return { success: true };
}

export async function unlikePost(
  pinId: number,
  postId: number
): Promise<ActionResult> {
  const { error } = await apiFetch(`/pins/${pinId}/posts/${postId}/like`, {
    method: 'DELETE'
  });

  if (error) {
    return { success: false, error };
  }

  revalidateTags([pinTag(pinId)]);

  return { success: true };
}
