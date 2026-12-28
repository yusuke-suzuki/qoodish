'use server';

import type {
  ChapterRevision,
  Journey,
  MapFeatureCollection
} from '@qoodish/api-contract';
import type { SerializedEditorState } from 'lexical';
import type { CursorPage } from '../lib/api.ts';
import { apiFetch } from '../lib/api.ts';
import { CHAPTERS_TAG, chapterTag, mapTag, userTag } from '../lib/cacheTags.ts';
import type { Chapter, ChapterDraft } from '../lib/chapters.ts';
import { getChapterFeed } from '../lib/chapters.ts';
import { recordEvent } from '../lib/events.ts';
import { expireTags, revalidateTags } from '../lib/revalidate.ts';
import { createChapterContent } from '../utils/chapterContent.ts';
import { createMapFeatures } from '../utils/mapFeatures.ts';

type ActionResult<T = null> = {
  success: boolean;
  data?: T | null;
  error?: string;
};

type CreateChapterParams = {
  title: string;
  content: SerializedEditorState;
  map_features?: MapFeatureCollection;
  journey_id?: number;
};

type SaveChapterDraftParams = {
  title?: string;
  content?: SerializedEditorState;
  map_features?: MapFeatureCollection;
  image_ids?: number[];
};

type UpdateChapterParams = SaveChapterDraftParams & {
  status: Chapter['status'];
};

export type SaveChapterResult = ActionResult<ChapterDraft> & {
  status: number;
  etag?: string;
};

export async function fetchMoreChapterFeed(
  lang: string,
  cursor: string
): Promise<CursorPage<Chapter>> {
  return getChapterFeed(lang, cursor);
}

export async function createChapter(
  mapId: number,
  params: CreateChapterParams
): Promise<ActionResult<Chapter>> {
  const { data, error } = await apiFetch<Chapter>(`/maps/${mapId}/chapters`, {
    method: 'POST',
    body: JSON.stringify(params)
  });

  if (error) {
    return { success: false, error };
  }

  revalidateTags([
    CHAPTERS_TAG,
    mapTag(mapId),
    data && userTag(data.author.id)
  ]);
  recordEvent({ name: 'create_chapter', params: { map_id: mapId } });

  return { success: true, data };
}

export async function writeJourneyChapter(
  journeyId: number,
  title: string
): Promise<ActionResult<Chapter>> {
  const { data: journey, error } = await apiFetch<Journey>(
    `/me/journeys/${journeyId}`
  );

  if (!journey || journey.map_id === null) {
    return { success: false, error: error ?? undefined };
  }

  return createChapter(journey.map_id, {
    title,
    content: createChapterContent(journey),
    map_features: createMapFeatures(journey),
    journey_id: journey.id
  });
}

function expireChapter(chapterId: number, chapter: Chapter | null): void {
  expireTags([
    chapterTag(chapterId),
    CHAPTERS_TAG,
    chapter?.map_id && mapTag(chapter.map_id),
    chapter && userTag(chapter.author.id)
  ]);
}

async function replacedChapterDraft(
  chapterId: number
): Promise<SaveChapterResult> {
  const { data, status, etag } = await apiFetch<ChapterDraft>(
    `/me/chapters/${chapterId}/draft`
  );

  expireChapter(chapterId, data);

  return { success: false, data, status, etag };
}

async function writeChapterDraft(
  chapterId: number,
  path: string,
  init: RequestInit,
  ifMatch?: string
): Promise<SaveChapterResult> {
  const { data, error, status, etag } = await apiFetch<ChapterDraft>(
    `/me/chapters/${chapterId}${path}`,
    { ...init, headers: ifMatch ? { 'If-Match': ifMatch } : undefined }
  );

  if (status === 412) {
    return replacedChapterDraft(chapterId);
  }

  if (error) {
    return { success: false, error, status };
  }

  return { success: true, data, status, etag };
}

export async function saveChapterDraft(
  chapterId: number,
  params: SaveChapterDraftParams,
  ifMatch?: string
): Promise<SaveChapterResult> {
  return writeChapterDraft(
    chapterId,
    '/draft',
    { method: 'PUT', body: JSON.stringify(params) },
    ifMatch
  );
}

export async function restoreChapterRevision(
  chapterId: number,
  revisionId: number,
  ifMatch?: string
): Promise<SaveChapterResult> {
  return writeChapterDraft(
    chapterId,
    `/revisions/${revisionId}/restore`,
    { method: 'POST' },
    ifMatch
  );
}

export async function undoChapterRestore(
  chapterId: number,
  ifMatch?: string
): Promise<SaveChapterResult> {
  const { data: revisions, status } = await apiFetch<ChapterRevision[]>(
    `/me/chapters/${chapterId}/revisions`
  );
  const replaced = revisions?.[1];

  return replaced
    ? restoreChapterRevision(chapterId, replaced.id, ifMatch)
    : { success: false, status };
}

export async function updateChapter(
  chapterId: number,
  params: UpdateChapterParams,
  ifMatch?: string,
  editedStatus?: Chapter['status']
): Promise<SaveChapterResult> {
  const { data, error, status, etag } = await apiFetch<Chapter>(
    `/me/chapters/${chapterId}`,
    {
      method: 'PUT',
      headers: ifMatch ? { 'If-Match': ifMatch } : undefined,
      body: JSON.stringify(params)
    }
  );

  if (status === 412) {
    return replacedChapterDraft(chapterId);
  }

  if (error) {
    return { success: false, error, status };
  }

  expireChapter(chapterId, data);

  if (params.status === 'published' && editedStatus === 'draft') {
    recordEvent({ name: 'publish_chapter', params: { chapter_id: chapterId } });
  }

  return {
    success: true,
    data: data && { ...data, unpublished_changes: false },
    status,
    etag
  };
}

export async function deleteChapter(
  chapterId: number,
  mapId: number | null,
  authorId: number
): Promise<ActionResult> {
  const { error } = await apiFetch(`/me/chapters/${chapterId}`, {
    method: 'DELETE'
  });

  if (error) {
    return { success: false, error };
  }

  expireTags([
    chapterTag(chapterId),
    CHAPTERS_TAG,
    mapId && mapTag(mapId),
    userTag(authorId)
  ]);

  return { success: true };
}

export async function restoreChapter(
  chapterId: number,
  mapId: number | null,
  authorId: number
): Promise<ActionResult<Chapter>> {
  const { data, error } = await apiFetch<Chapter>(
    `/me/chapters/${chapterId}/restore`,
    { method: 'POST' }
  );

  if (error) {
    return { success: false, error };
  }

  revalidateTags([
    chapterTag(chapterId),
    CHAPTERS_TAG,
    mapId && mapTag(mapId),
    userTag(authorId)
  ]);

  return { success: true, data };
}
