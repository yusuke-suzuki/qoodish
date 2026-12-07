import type { CursorPage, NoteItem, NoteWithPin } from '../../types/index.ts';
import { apiFetch, apiFetchPage, assertApiAvailable } from './api.ts';
import { CONTENT_TAG, mapTag, pinTag } from './cacheTags.ts';
import { cachePublic } from './publicCache.ts';

export function getTimelineNotes(
  cursor?: string
): Promise<CursorPage<NoteWithPin>> {
  return apiFetchPage<NoteWithPin>('/notes', { cursor });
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
