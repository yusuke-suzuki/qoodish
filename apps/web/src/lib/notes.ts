import type { CursorPage, NoteWithPin } from '../../types/index.ts';
import { apiFetchPage } from './api.ts';

export function getTimelineNotes(
  cursor?: string
): Promise<CursorPage<NoteWithPin>> {
  return apiFetchPage<NoteWithPin>('/notes', { cursor });
}
