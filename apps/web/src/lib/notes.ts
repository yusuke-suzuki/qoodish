import type {
  GuestNoteWithPin,
  NoteWithPin,
  ViewerRelation
} from '@qoodish/api-contract';
import type { CursorPage } from './api.ts';
import { apiFetch, apiFetchPage, assertApiAvailable } from './api.ts';
import {
  CONTENT_TAG,
  mapTag,
  noteListTags,
  PINS_TAG,
  pinTag,
  userTag
} from './cacheTags.ts';
import { cachePublic } from './publicCache.ts';

export type NoteItem = GuestNoteWithPin &
  Partial<Pick<NoteWithPin, 'liked' | 'editable' | 'deletable' | 'etag'>> & {
    author: Partial<ViewerRelation>;
  };

export function getTimelineNotes(
  cursor?: string
): Promise<CursorPage<NoteWithPin>> {
  return apiFetchPage<NoteWithPin>('/notes', { cursor });
}

export async function getNoteFeed(
  lang: string,
  cursor?: string
): Promise<CursorPage<GuestNoteWithPin>> {
  'use cache';
  await cachePublic(cursor ? 300 : 900, [PINS_TAG]);
  return apiFetchPage<GuestNoteWithPin>('/notes', {
    lang,
    guest: true,
    cursor
  });
}

export function getUserNotes(
  userId: string,
  lang?: string,
  cursor?: string
): Promise<CursorPage<NoteItem>> {
  return apiFetchPage<NoteItem>(`/users/${userId}/notes`, { lang, cursor });
}

export async function getPublicUserNotes(
  userId: string,
  lang: string
): Promise<CursorPage<NoteItem>> {
  'use cache';
  await cachePublic(300, [userTag(userId), PINS_TAG]);
  const page = await apiFetchPage<NoteItem>(`/users/${userId}/notes`, {
    lang,
    guest: true
  });
  await cachePublic(300, noteListTags(page.items));
  return page;
}

export function getMyNotes(
  lang?: string,
  cursor?: string
): Promise<CursorPage<NoteItem>> {
  return apiFetchPage<NoteItem>('/me/notes', { lang, cursor });
}

async function fetchNote(
  noteId: string,
  lang: string,
  guest: boolean
): Promise<NoteItem | null> {
  const path = `/notes/${noteId}`;
  const { data, status } = await apiFetch<NoteItem>(path, { lang, guest });
  assertApiAvailable(status, path);
  return data;
}

async function getPublicNote(
  noteId: string,
  lang: string
): Promise<NoteItem | null> {
  'use cache';
  await cachePublic(300, [CONTENT_TAG]);
  const note = await fetchNote(noteId, lang, true);

  if (note) {
    await cachePublic(300, [pinTag(note.pin.id), mapTag(note.pin.map.id)]);
  }

  return note;
}

export function getNote(
  noteId: string,
  lang: string,
  token?: string
): Promise<NoteItem | null> {
  return token ? fetchNote(noteId, lang, false) : getPublicNote(noteId, lang);
}
