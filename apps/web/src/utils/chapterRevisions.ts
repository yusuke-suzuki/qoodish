import type {
  ChapterRevisionDetail as ApiChapterRevisionDetail,
  ChapterRevision
} from '@qoodish/api-contract';
import type { SerializedEditorState } from 'lexical';
import fetchApiList, { fetchApiJson } from './fetchApiList.ts';

export type ChapterRevisionDetail =
  ApiChapterRevisionDetail<SerializedEditorState>;

export function fetchChapterRevisions(
  chapterId: number,
  signal: AbortSignal
): Promise<ChapterRevision[]> {
  return fetchApiList<ChapterRevision>(
    `me/chapters/${chapterId}/revisions`,
    signal
  );
}

export function fetchChapterRevision(
  chapterId: number,
  revisionId: number,
  signal: AbortSignal
): Promise<ChapterRevisionDetail> {
  return fetchApiJson<ChapterRevisionDetail>(
    `me/chapters/${chapterId}/revisions/${revisionId}`,
    signal
  );
}
