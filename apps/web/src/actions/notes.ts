'use server';

import type { GuestNoteWithPin, NoteWithPin, Pin } from '@qoodish/api-contract';
import type { CursorPage } from '../lib/api.ts';
import { apiFetch } from '../lib/api.ts';
import { mapTag, PINS_TAG, pinTag, userTag } from '../lib/cacheTags.ts';
import { recordEvent } from '../lib/events.ts';
import type { NoteItem } from '../lib/notes.ts';
import {
  getMyNotes,
  getNoteFeed,
  getTimelineNotes,
  getUserNotes
} from '../lib/notes.ts';
import { expireTags, revalidateTags } from '../lib/revalidate.ts';

type NoteParams = {
  body: string;
  image_ids: number[];
};

type ActionResult<T = null> = {
  success: boolean;
  data?: T | null;
  error?: string;
};

export async function fetchMoreTimelineNotes(
  cursor: string
): Promise<CursorPage<NoteWithPin>> {
  return getTimelineNotes(cursor);
}

export async function fetchMoreNoteFeed(
  lang: string,
  cursor: string
): Promise<CursorPage<GuestNoteWithPin>> {
  return getNoteFeed(lang, cursor);
}

export async function fetchMoreUserNotes(
  userId: number,
  cursor: string
): Promise<CursorPage<NoteItem>> {
  return getUserNotes(String(userId), undefined, cursor);
}

export async function fetchMoreMyNotes(
  cursor: string
): Promise<CursorPage<NoteItem>> {
  return getMyNotes(undefined, cursor);
}

function pinTags(pinId: number, pin: Pin | null): (string | null)[] {
  return [pinTag(pinId), PINS_TAG, pin && mapTag(pin.map.id)];
}

export async function createNote(
  pinId: number,
  params: NoteParams
): Promise<ActionResult<Pin>> {
  const { data, error } = await apiFetch<Pin>(`/pins/${pinId}/notes`, {
    method: 'POST',
    body: JSON.stringify(params)
  });

  if (error) {
    return { success: false, error };
  }

  const author = data?.notes.find((note) => note.editable)?.author;

  revalidateTags([...pinTags(pinId, data), author && userTag(author.id)]);
  if (data) {
    recordEvent({ name: 'create_note', params: { map_id: data.map.id } });
  }

  return { success: true, data };
}

export async function updateNote(
  pinId: number,
  noteId: number,
  params: NoteParams,
  etag?: string
): Promise<ActionResult<Pin>> {
  const { data, error } = await apiFetch<Pin>(
    `/pins/${pinId}/notes/${noteId}`,
    {
      method: 'PATCH',
      headers: etag ? { 'If-Match': etag } : undefined,
      body: JSON.stringify(params)
    }
  );

  if (error) {
    return { success: false, error };
  }

  expireTags(pinTags(pinId, data));

  return { success: true, data };
}

export async function deleteNote(
  pinId: number,
  noteId: number,
  mapId: number,
  authorId: number
): Promise<ActionResult> {
  const { error } = await apiFetch(`/pins/${pinId}/notes/${noteId}`, {
    method: 'DELETE'
  });

  if (error) {
    return { success: false, error };
  }

  expireTags([pinTag(pinId), PINS_TAG, mapTag(mapId), userTag(authorId)]);

  return { success: true };
}

export async function restoreNote(
  pinId: number,
  noteId: number,
  mapId: number,
  authorId: number
): Promise<ActionResult<Pin>> {
  const { data, error } = await apiFetch<Pin>(
    `/pins/${pinId}/notes/${noteId}/restore`,
    { method: 'POST' }
  );

  if (error) {
    return { success: false, error };
  }

  revalidateTags([pinTag(pinId), PINS_TAG, mapTag(mapId), userTag(authorId)]);

  return { success: true, data };
}

export async function likeNote(
  pinId: number,
  noteId: number
): Promise<ActionResult> {
  const { error } = await apiFetch(`/pins/${pinId}/notes/${noteId}/like`, {
    method: 'POST'
  });

  if (error) {
    return { success: false, error };
  }

  revalidateTags([pinTag(pinId)]);
  recordEvent({
    name: 'like',
    params: { content_type: 'note', item_id: noteId }
  });

  return { success: true };
}

export async function unlikeNote(
  pinId: number,
  noteId: number
): Promise<ActionResult> {
  const { error } = await apiFetch(`/pins/${pinId}/notes/${noteId}/like`, {
    method: 'DELETE'
  });

  if (error) {
    return { success: false, error };
  }

  revalidateTags([pinTag(pinId)]);

  return { success: true };
}
