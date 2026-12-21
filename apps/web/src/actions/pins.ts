'use server';

import type { Pin } from '../../types/index.ts';
import { apiFetch } from '../lib/api.ts';
import { mapTag, PINS_TAG, pinTag, userTag } from '../lib/cacheTags.ts';
import { recordEvent } from '../lib/events.ts';
import { expireTags, revalidateTags } from '../lib/revalidate.ts';

type CreatePinParams = {
  name: string;
  comment: string;
  latitude: number;
  longitude: number;
  google_place_id: string | null;
  image_ids: number[];
  property_option_ids: number[];
};

type UpdatePinParams = Omit<CreatePinParams, 'comment' | 'image_ids'>;

type ActionResult<T = null> = {
  success: boolean;
  data?: T | null;
  error?: string;
};

function noteAuthorTags(pin: Pin | null | undefined) {
  return (pin?.notes ?? []).map((note) => userTag(note.author.id));
}

export async function createPin(
  mapId: number,
  params: CreatePinParams
): Promise<ActionResult<Pin>> {
  const { data, error } = await apiFetch<Pin>(`/maps/${mapId}/pins`, {
    method: 'POST',
    body: JSON.stringify(params)
  });

  if (error) {
    return { success: false, error };
  }

  revalidateTags([mapTag(mapId), PINS_TAG, ...noteAuthorTags(data)]);
  recordEvent({ name: 'create_pin', params: { map_id: mapId } });

  return { success: true, data };
}

export async function updatePin(
  pinId: number,
  params: UpdatePinParams
): Promise<ActionResult<Pin>> {
  const { data, error } = await apiFetch<Pin>(`/pins/${pinId}`, {
    method: 'PATCH',
    body: JSON.stringify(params)
  });

  if (error) {
    return { success: false, error };
  }

  expireTags([
    pinTag(pinId),
    PINS_TAG,
    data && mapTag(data.map.id),
    ...noteAuthorTags(data)
  ]);

  return { success: true, data };
}

export async function updatePinPropertyOptions(
  mapId: number,
  pinId: number,
  propertyOptionIds: number[]
): Promise<ActionResult<Pin>> {
  const { data, error } = await apiFetch<Pin>(
    `/maps/${mapId}/pins/${pinId}/property_options`,
    {
      method: 'PUT',
      body: JSON.stringify({ property_option_ids: propertyOptionIds })
    }
  );

  if (error) {
    return { success: false, error };
  }

  expireTags([pinTag(pinId), PINS_TAG, mapTag(mapId), ...noteAuthorTags(data)]);

  return { success: true, data };
}

export async function deletePin(
  pinId: number,
  mapId: number,
  authorIds: number[]
): Promise<ActionResult> {
  const { error } = await apiFetch(`/pins/${pinId}`, { method: 'DELETE' });

  if (error) {
    return { success: false, error };
  }

  expireTags([
    pinTag(pinId),
    PINS_TAG,
    mapTag(mapId),
    ...authorIds.map(userTag)
  ]);

  return { success: true };
}

export async function restorePin(
  pinId: number,
  mapId: number,
  authorIds: number[]
): Promise<ActionResult> {
  const { error } = await apiFetch(`/pins/${pinId}/restore`, {
    method: 'POST'
  });

  if (error) {
    return { success: false, error };
  }

  revalidateTags([
    pinTag(pinId),
    PINS_TAG,
    mapTag(mapId),
    ...authorIds.map(userTag)
  ]);

  return { success: true };
}
