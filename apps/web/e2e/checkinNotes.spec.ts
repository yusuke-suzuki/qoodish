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

const unsavedNoteKeys = (page: Page) =>
  page.evaluate(() =>
    Object.keys(window.localStorage).filter((key) =>
      key.startsWith('qoodish.checkinNote.v1:')
    )
  );

const isPage = (path: string) => (url: URL) => url.pathname === path;

async function blockSaves(page: Page, path: string) {
  await page.route(isPage(path), (route) =>
    route.request().method() === 'POST' ? route.abort() : route.fallback()
  );
}

async function changeNoteElsewhere(
  page: Page,
  { journeyPath, checkinIds }: { journeyPath: string; checkinIds: number[] },
  note: string
) {
  const cookies = await page.context().cookies();
  const session = cookies.find((cookie) => cookie.name === '__session');
  const response = await page.request.put(
    `${LOCAL_API_URL}/me${journeyPath.replace('/en', '')}/checkins/${checkinIds[0]}`,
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

test('keeps a note changed on another device along with an unsaved one', async ({
  page,
  signIn
}) => {
  const elsewhere = 'Written on another device.';
  const written = 'Written without a signal.';

  await signIn('/en');

  const journey = await recordJourney(page, PERIOD, [
    '2026-05-03T02:00:00.000Z'
  ]);

  await page.goto(journey.journeyPath);
  await waitForMap(page);

  const note = noteField(page);

  await blockSaves(page, journey.journeyPath);
  await note.fill(written);
  await expect(saveStatus(page, "Couldn't save")).toBeVisible();
  await changeNoteElsewhere(page, journey, elsewhere);

  await page.unrouteAll();
  await page.reload();
  await expect(note).toHaveValue(`${elsewhere}\n${written}`);
  await expect(saveStatus(page, 'Saved')).toBeVisible();
  await expect.poll(() => unsavedNoteKeys(page)).toEqual([]);

  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await expect(note).toHaveValue(`${elsewhere}\n${written}`);
});

test('adds to a note changed on another device since the page opened', async ({
  page,
  signIn
}) => {
  const elsewhere = 'Written on another device.';
  const written = 'Written on an older copy.';

  await signIn('/en');

  const journey = await recordJourney(page, PERIOD, [
    '2026-05-03T02:00:00.000Z'
  ]);

  await page.goto(journey.journeyPath);
  await waitForMap(page);

  const note = noteField(page);

  await changeNoteElsewhere(page, journey, elsewhere);
  await note.fill(written);
  await note.press('ControlOrMeta+Home');
  await expect(note).toHaveValue(`${elsewhere}\n${written}`);

  await note.pressSequentially('Quietly. ');
  await expect(note).toHaveValue(`${elsewhere}\nQuietly. ${written}`);

  await note.fill(`${elsewhere}\nShortened.`);
  await expect(saveStatus(page, 'Saving')).toBeVisible();
  await expect(saveStatus(page, 'Saved')).toBeVisible();

  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await expect(note).toHaveValue(`${elsewhere}\nShortened.`);

  await waitForMap(page);
  await changeNoteElsewhere(page, journey, elsewhere);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'Edit check-in' });
  const time = dialog.getByLabel('Date and time');

  await time.fill((await time.getAttribute('max')) ?? '');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(note).toHaveValue(elsewhere);
});
