import { expect, type Page } from '@playwright/test';
import { createPrivateMap } from './forms.ts';
import { LOCAL_API_URL } from './localApi.ts';

const SESSION_COOKIE = '__session';

export async function authorization(page: Page) {
  const cookies = await page.context().cookies();
  const token = cookies.find(({ name }) => name === SESSION_COOKIE)?.value;

  return { Authorization: `Bearer ${token}` };
}

export async function post<T>(
  page: Page,
  path: string,
  data: object
): Promise<T> {
  const response = await page.request.post(`${LOCAL_API_URL}${path}`, {
    data,
    headers: await authorization(page)
  });

  expect(response.ok(), `${path} answered ${response.status()}`).toBe(true);

  return response.json();
}

export async function destroy(page: Page, path: string): Promise<void> {
  const response = await page.request.delete(`${LOCAL_API_URL}${path}`, {
    headers: await authorization(page)
  });

  expect(response.ok(), `${path} answered ${response.status()}`).toBe(true);
}

export async function recordJourney(
  page: Page,
  period: { startedAt: string; finishedAt: string },
  checkedInAt: string[]
): Promise<{
  journeyPath: string;
  pinNames: string[];
  checkinIds: number[];
}> {
  await createPrivateMap(page, `E2E map ${Date.now()}`);

  const mapPath = new URL(page.url()).pathname.replace('/en', '');
  const journey = await post<{ id: number }>(page, `/v2${mapPath}/journeys`, {
    started_at: period.startedAt,
    finished_at: period.finishedAt
  });
  const pinNames: string[] = [];
  const checkinIds: number[] = [];

  for (const [index, time] of checkedInAt.entries()) {
    const name = `E2E pin ${index + 1}`;
    const pin = await post<{ id: number }>(page, `${mapPath}/pins`, {
      name,
      comment: 'Noted by the end-to-end tests.',
      latitude: 35.6812,
      longitude: 139.7671
    });

    const checkin = await post<{ id: number }>(
      page,
      `/me/journeys/${journey.id}/checkins`,
      { pin_id: pin.id, checked_in_at: time }
    );

    pinNames.push(name);
    checkinIds.push(checkin.id);
  }

  return { journeyPath: `/en/journeys/${journey.id}`, pinNames, checkinIds };
}
