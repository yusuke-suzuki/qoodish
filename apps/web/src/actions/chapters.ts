'use server';

import type { Journey, MapFeatureCollection } from '@qoodish/api-contract';
import type { SerializedEditorState } from 'lexical';
import type { CursorPage } from '../lib/api.ts';
import { apiFetch } from '../lib/api.ts';
import { CHAPTERS_TAG, chapterTag, mapTag, userTag } from '../lib/cacheTags.ts';
import type { Chapter } from '../lib/chapters.ts';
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

type UpdateChapterParams = {
  title?: string;
  status?: 'draft' | 'published';
  content?: SerializedEditorState;
  map_features?: MapFeatureCollection;
  image_ids?: number[];
};

export type UpdateChapterResult = ActionResult<Chapter> & {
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

export async function updateChapter(
  chapterId: number,
  params: UpdateChapterParams,
  ifMatch?: string
): Promise<UpdateChapterResult> {
  const path = `/me/chapters/${chapterId}`;
  const { data, error, status, etag } = await apiFetch<Chapter>(path, {
    method: 'PUT',
    headers: ifMatch ? { 'If-Match': ifMatch } : undefined,
    body: JSON.stringify(params)
  });

  if (status === 412) {
    const current = await apiFetch<Chapter>(path);

    return {
      success: false,
      data: current.data,
      status: current.status,
      etag: current.etag
    };
  }

  if (error) {
    return { success: false, error, status };
  }

  expireTags([
    chapterTag(chapterId),
    CHAPTERS_TAG,
    data?.map_id && mapTag(data.map_id),
    data && userTag(data.author.id)
  ]);

  if (params.status === 'published') {
    recordEvent({ name: 'publish_chapter', params: { chapter_id: chapterId } });
  }

  return { success: true, data, status, etag };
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
