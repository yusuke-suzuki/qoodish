'use server';

import type { Journey, JourneyCheckin, Milestone } from '@qoodish/api-contract';
import { apiFetch } from '../lib/api.ts';
import { getAuthToken } from '../lib/apiRequest.ts';
import { recordEvent } from '../lib/events.ts';

type ActionResult<T = null> = {
  success: boolean;
  data?: T | null;
  error?: string;
  gone?: boolean;
  retry?: boolean;
};

export async function initJourney(
  mapId: number
): Promise<ActionResult<Journey>> {
  const { data, error } = await apiFetch<Journey>(`/maps/${mapId}/journeys`, {
    method: 'POST'
  });

  if (error) {
    return { success: false, error };
  }

  return { success: true, data };
}

export async function recordPastJourney(
  mapId: number,
  startedAt: string,
  finishedAt: string
): Promise<ActionResult<Journey>> {
  const { data, error } = await apiFetch<Journey>(
    `/v2/maps/${mapId}/journeys`,
    {
      method: 'POST',
      body: JSON.stringify({ started_at: startedAt, finished_at: finishedAt })
    }
  );

  if (error) {
    return { success: false, error };
  }

  if (data) {
    recordEvent({
      name: 'record_past_journey',
      params: { map_id: data.map_id }
    });
  }

  return { success: true, data };
}

export async function startJourney(
  journeyId: number
): Promise<ActionResult<Journey>> {
  const { data, error } = await apiFetch<Journey>(
    `/me/journeys/${journeyId}/start`,
    {
      method: 'POST'
    }
  );

  if (error) {
    return { success: false, error };
  }

  if (data) {
    recordEvent({ name: 'start_journey', params: { map_id: data.map_id } });
  }

  return { success: true, data };
}

export async function finishJourney(
  journeyId: number,
  encodedPath: string | null
): Promise<ActionResult<Journey>> {
  const { data, error, status } = await apiFetch<Journey>(
    `/me/journeys/${journeyId}/finish`,
    {
      method: 'POST',
      body: JSON.stringify({ encoded_path: encodedPath })
    }
  );

  if (error) {
    return status === 404
      ? { success: false, error, gone: true }
      : { success: false, error };
  }

  if (data) {
    recordEvent({ name: 'finish_journey', params: { map_id: data.map_id } });
  }

  return { success: true, data };
}

export async function changeJourneyPeriod(
  journeyId: number,
  startedAt: string,
  finishedAt: string
): Promise<ActionResult> {
  const { error } = await apiFetch(`/me/journeys/${journeyId}/period`, {
    method: 'PUT',
    body: JSON.stringify({ started_at: startedAt, finished_at: finishedAt })
  });

  return error ? { success: false, error } : { success: true };
}

const PATH_REFUSED_STATUSES = [404, 422];

export async function saveJourneyPath(
  journeyId: number,
  encodedPath: string
): Promise<ActionResult> {
  const { error, status } = await apiFetch(`/me/journeys/${journeyId}/path`, {
    method: 'PUT',
    body: JSON.stringify({ encoded_path: encodedPath })
  });

  if (error) {
    return {
      success: false,
      error,
      retry: !PATH_REFUSED_STATUSES.includes(status)
    };
  }

  return { success: true };
}

export async function deleteJourney(journeyId: number): Promise<ActionResult> {
  const { error } = await apiFetch(`/me/journeys/${journeyId}`, {
    method: 'DELETE'
  });

  if (error) {
    return { success: false, error };
  }

  return { success: true };
}

export async function restoreJourney(
  journeyId: number
): Promise<ActionResult<Journey>> {
  const { data, error } = await apiFetch<Journey>(
    `/me/journeys/${journeyId}/restore`,
    { method: 'POST' }
  );

  if (error) {
    return { success: false, error };
  }

  return { success: true, data };
}

export async function addMilestone(
  journeyId: number,
  pinId: number
): Promise<ActionResult<Milestone>> {
  const { data, error } = await apiFetch<Milestone>(
    `/me/journeys/${journeyId}/milestones`,
    {
      method: 'POST',
      body: JSON.stringify({ pin_id: pinId })
    }
  );

  if (error) {
    return { success: false, error };
  }

  return { success: true, data };
}

export async function removeMilestone(
  journeyId: number,
  milestoneId: number
): Promise<ActionResult> {
  const { error } = await apiFetch(
    `/me/journeys/${journeyId}/milestones/${milestoneId}`,
    {
      method: 'DELETE'
    }
  );

  if (error) {
    return { success: false, error };
  }

  return { success: true };
}

export async function restoreMilestone(
  journeyId: number,
  milestoneId: number
): Promise<ActionResult<Milestone>> {
  const { data, error } = await apiFetch<Milestone>(
    `/me/journeys/${journeyId}/milestones/${milestoneId}/restore`,
    { method: 'POST' }
  );

  if (error) {
    return { success: false, error };
  }

  return { success: true, data };
}

export async function addCheckin(
  journeyId: number,
  pinId: number,
  {
    checkedInAt,
    arrivedAt,
    imageIds = [],
    requestKey
  }: {
    checkedInAt?: string;
    arrivedAt?: string;
    imageIds?: number[];
    requestKey?: string;
  } = {}
): Promise<
  ActionResult<JourneyCheckin> & { unconfirmed?: boolean; gone?: boolean }
> {
  const { data, error, status } = await apiFetch<JourneyCheckin>(
    `/me/journeys/${journeyId}/checkins`,
    {
      method: 'POST',
      body: JSON.stringify({
        pin_id: pinId,
        ...(checkedInAt ? { checked_in_at: checkedInAt } : {}),
        ...(arrivedAt ? { arrived_at: arrivedAt } : {}),
        ...(imageIds.length > 0 ? { image_ids: imageIds } : {}),
        ...(requestKey ? { request_key: requestKey } : {})
      })
    }
  );

  if (error) {
    if (
      status === 0 ||
      status >= 500 ||
      status === 401 ||
      !(await getAuthToken())
    ) {
      return { success: false, error, unconfirmed: true };
    }

    return status === 404
      ? { success: false, error, gone: true }
      : { success: false, error };
  }

  return { success: true, data };
}

export type CheckinParams = {
  checked_in_at?: string;
  pin_id?: number;
  image_ids?: number[];
  note?: string | null;
};

export async function updateCheckin(
  journeyId: number,
  checkinId: number,
  params: CheckinParams,
  read?: Pick<JourneyCheckin, 'etag' | 'note'>
): Promise<ActionResult<JourneyCheckin>> {
  const { data, error, status } = await apiFetch<JourneyCheckin>(
    `/me/journeys/${journeyId}/checkins/${checkinId}`,
    {
      method: 'PUT',
      headers: read?.etag ? { 'If-Match': read.etag } : undefined,
      body: JSON.stringify(params)
    }
  );

  if (status === 412) {
    const { data: journey, error: readError } = await apiFetch<Journey>(
      `/me/journeys/${journeyId}`
    );
    const current = journey?.checkins.find(({ id }) => id === checkinId);

    if (
      current &&
      params.note !== undefined &&
      current.note === read?.note &&
      current.etag !== read?.etag
    ) {
      return updateCheckin(journeyId, checkinId, params, current);
    }

    return {
      success: false,
      data: current,
      error: readError ?? error ?? undefined
    };
  }

  if (error) {
    return { success: false, error };
  }

  return { success: true, data };
}

export async function removeCheckin(
  journeyId: number,
  checkinId: number
): Promise<ActionResult> {
  const { error } = await apiFetch(
    `/me/journeys/${journeyId}/checkins/${checkinId}`,
    {
      method: 'DELETE'
    }
  );

  if (error) {
    return { success: false, error };
  }

  return { success: true };
}

export async function restoreCheckin(
  journeyId: number,
  checkinId: number
): Promise<ActionResult<JourneyCheckin>> {
  const { data, error } = await apiFetch<JourneyCheckin>(
    `/me/journeys/${journeyId}/checkins/${checkinId}/restore`,
    { method: 'POST' }
  );

  if (error) {
    return { success: false, error };
  }

  return { success: true, data };
}
