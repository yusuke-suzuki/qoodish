import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { waitForMap } from './forms.ts';
import { LOCAL_API_URL } from './localApi.ts';
import { recordJourney } from './recordedJourney.ts';

test.use({
  geolocation: { latitude: 35.6812, longitude: 139.7671 },
  permissions: ['geolocation']
});

const PERIOD = {
  startedAt: '2026-05-03T01:00:00.000Z',
  finishedAt: '2026-05-03T05:00:00.000Z'
};

const noteField = (page: Page) =>
  page.getByRole('textbox', { name: 'Leave a note about this place.' });

const saveStatus = (page: Page, name: string) =>
  page.getByRole('img', { name, exact: true });

const isPage = (path: string) => (url: URL) => url.pathname === path;

async function blockSaves(page: Page, path: string) {
  await page.route(isPage(path), (route) =>
    route.request().method() === 'POST' ? route.abort() : route.fallback()
  );
}

async function changeNoteElsewhere(page: Page, path: string, note: string) {
  const cookies = await page.context().cookies();
  const session = cookies.find((cookie) => cookie.name === '__session');
  const checkinId = await page.evaluate(() =>
    Object.keys(window.localStorage)
      .find((key) => key.startsWith('qoodish.checkinNote.v1:'))
      ?.split(':')
      .at(-1)
  );
  const journeyPath = path.replace('/en', '');
  const response = await page.request.put(
    `${LOCAL_API_URL}/me${journeyPath}/checkins/${checkinId}`,
    {
      data: { note },
      headers: { Authorization: `Bearer ${session?.value}` }
    }
  );

  expect(response.ok()).toBe(true);
}

test('keeps an unsaved note on the device until it is saved', async ({
  page,
  signIn
}) => {
  const written = 'Written without a signal.';

  await signIn('/en');

  const { journeyPath } = await recordJourney(page, PERIOD, [
    '2026-05-03T02:00:00.000Z'
  ]);

  await page.goto(journeyPath);
  await waitForMap(page);

  const note = noteField(page);

  await blockSaves(page, journeyPath);
  await note.fill(written);
  await expect(saveStatus(page, 'Saving')).toBeVisible();
  await expect(saveStatus(page, "Couldn't save")).toBeVisible();

  await page.reload();
  await expect(note).toHaveValue(written);
  await expect(saveStatus(page, "Couldn't save")).toBeVisible();

  await page.unrouteAll();
  await expect(saveStatus(page, 'Saved')).toBeVisible({ timeout: 25_000 });

  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await expect(note).toHaveValue(written);
});

test('keeps a note changed on another device', async ({ page, signIn }) => {
  const elsewhere = 'Written on another device.';

  await signIn('/en');

  const { journeyPath } = await recordJourney(page, PERIOD, [
    '2026-05-03T02:00:00.000Z'
  ]);

  await page.goto(journeyPath);
  await waitForMap(page);

  const note = noteField(page);

  await blockSaves(page, journeyPath);
  await note.fill('Written without a signal.');
  await expect(saveStatus(page, "Couldn't save")).toBeVisible();
  await changeNoteElsewhere(page, journeyPath, elsewhere);

  await page.reload();
  await expect(note).toHaveValue(elsewhere);
  await expect
    .poll(() => page.evaluate(() => JSON.stringify(window.localStorage)))
    .not.toContain('qoodish.checkinNote.v1:');

  await page.unrouteAll();
  await page.reload();
  await expect(note).toHaveValue(elsewhere);
});
