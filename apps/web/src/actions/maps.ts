'use server';

import type { AppMap } from '@qoodish/api-contract';
import { apiFetch } from '../lib/api.ts';
import {
  CHAPTERS_TAG,
  MAPS_TAG,
  mapTag,
  PINS_TAG,
  userTag
} from '../lib/cacheTags.ts';
import { recordEvent } from '../lib/events.ts';
import { expireTags, revalidateTags } from '../lib/revalidate.ts';

export type MapParams = {
  name: string;
  description: string;
  latitude: number;
  longitude: number;
  private?: boolean;
  image_ids?: number[];
};

type ActionResult<T = null> = {
  success: boolean;
  data?: T | null;
  error?: string;
};

export async function createMap(
  params: MapParams
): Promise<ActionResult<AppMap>> {
  const { data, error } = await apiFetch<AppMap>('/maps', {
    method: 'POST',
    body: JSON.stringify({ ...params, invitable: false })
  });

  if (error) {
    return { success: false, error };
  }

  revalidateTags([MAPS_TAG, data && userTag(data.author.id)]);

  if (data) {
    recordEvent({ name: 'create_map', params: { map_id: data.id } });
  }

  return { success: true, data };
}

export async function updateMap(
  mapId: number,
  params: MapParams
): Promise<ActionResult<AppMap>> {
  const { data, error } = await apiFetch<AppMap>(`/maps/${mapId}`, {
    method: 'PUT',
    body: JSON.stringify({ ...params, invitable: false })
  });

  if (error) {
    return { success: false, error };
  }

  expireTags([
    mapTag(mapId),
    MAPS_TAG,
    PINS_TAG,
    CHAPTERS_TAG,
    data && userTag(data.author.id)
  ]);

  return { success: true, data };
}

export async function deleteMap(
  mapId: number,
  authorId?: number
): Promise<ActionResult> {
  const { error } = await apiFetch(`/maps/${mapId}`, {
    method: 'DELETE'
  });

  if (error) {
    return { success: false, error };
  }

  expireTags([
    mapTag(mapId),
    MAPS_TAG,
    PINS_TAG,
    CHAPTERS_TAG,
    authorId && userTag(authorId)
  ]);

  return { success: true };
}

export async function restoreMap(
  mapId: number,
  authorId?: number
): Promise<ActionResult> {
  const { error } = await apiFetch(`/maps/${mapId}/restore`, {
    method: 'POST'
  });

  if (error) {
    return { success: false, error };
  }

  revalidateTags([
    mapTag(mapId),
    MAPS_TAG,
    PINS_TAG,
    CHAPTERS_TAG,
    authorId && userTag(authorId)
  ]);

  return { success: true };
}
