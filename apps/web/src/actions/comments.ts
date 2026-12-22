'use server';

import { apiFetch } from '../lib/api.ts';
import type { ContentRef } from '../lib/contentRefs.ts';
import { cacheTagFor, commentsPath } from '../lib/contentRefs.ts';
import { recordEvent } from '../lib/events.ts';
import { expireTags, revalidateTags } from '../lib/revalidate.ts';

type ActionResult = {
  success: boolean;
  error?: string;
};

export async function createComment(
  subject: ContentRef,
  comment: string
): Promise<ActionResult> {
  const { error } = await apiFetch(commentsPath(subject), {
    method: 'POST',
    body: JSON.stringify({ comment })
  });

  if (error) {
    return { success: false, error };
  }

  revalidateTags([cacheTagFor(subject)]);
  recordEvent({
    name: 'add_comment',
    params: { content_type: subject.type, item_id: subject.id }
  });

  return { success: true };
}

export async function updateComment(
  subject: ContentRef,
  commentId: number,
  comment: string
): Promise<ActionResult> {
  const { error } = await apiFetch(`${commentsPath(subject)}/${commentId}`, {
    method: 'PATCH',
    body: JSON.stringify({ comment })
  });

  if (error) {
    return { success: false, error };
  }

  expireTags([cacheTagFor(subject)]);

  return { success: true };
}

export async function deleteComment(
  subject: ContentRef,
  commentId: number
): Promise<ActionResult> {
  const { error } = await apiFetch(`${commentsPath(subject)}/${commentId}`, {
    method: 'DELETE'
  });

  if (error) {
    return { success: false, error };
  }

  expireTags([cacheTagFor(subject)]);

  return { success: true };
}

export async function restoreComment(
  subject: ContentRef,
  commentId: number
): Promise<ActionResult> {
  const { error } = await apiFetch(
    `${commentsPath(subject)}/${commentId}/restore`,
    { method: 'POST' }
  );

  if (error) {
    return { success: false, error };
  }

  revalidateTags([cacheTagFor(subject)]);

  return { success: true };
}
