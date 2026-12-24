import type { Journey, JourneySummary } from '@qoodish/api-contract';
import { apiFetch, apiFetchList, assertApiAvailable } from './api.ts';

export function getMyJourneys(
  lang: string,
  token?: string
): Promise<JourneySummary[]> {
  if (!token) {
    return Promise.resolve([]);
  }

  return apiFetchList<JourneySummary>('/me/journeys', {
    lang
  });
}

export async function getOpenJourneys(): Promise<Journey[] | null> {
  const { data, error } = await apiFetch<JourneySummary[]>('/me/journeys');

  if (error || !data) {
    return null;
  }

  const open = data.filter(
    (journey) => journey.started_at && !journey.finished_at
  );
  const details = await Promise.all(
    open.map((journey) => apiFetch<Journey>(`/me/journeys/${journey.id}`))
  );

  if (details.some(({ error, status }) => error && status !== 404)) {
    return null;
  }

  return details.flatMap(({ data: journey }) =>
    journey?.started_at && !journey.finished_at ? [journey] : []
  );
}

export async function getMyJourney(
  journeyId: string,
  lang: string,
  token?: string
): Promise<Journey | null> {
  if (!token) {
    return null;
  }

  const path = `/me/journeys/${journeyId}`;
  const { data, status } = await apiFetch<Journey>(path, {
    lang
  });
  assertApiAvailable(status, path);
  return data;
}
