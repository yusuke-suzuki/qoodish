import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { recordJourney } from './recordedJourney.ts';

const UNSAVED_CHANGES = 'You have unsaved changes.';
const TYPED_TITLE = 'Written without a signal';

test.use({
  geolocation: { latitude: 35.6812, longitude: 139.7671 },
  permissions: ['geolocation']
});

const titleField = (page: Page) =>
  page.getByRole('textbox', { name: 'Title your journey' });

const saveStatus = (page: Page, name: string) =>
  page.getByRole('img', { name, exact: true });

async function writeChapter(page: Page): Promise<string> {
  const { journeyPath } = await recordJourney(
    page,
    {
      startedAt: '2026-05-03T01:00:00.000Z',
      finishedAt: '2026-05-03T05:00:00.000Z'
    },
    ['2026-05-03T02:00:00.000Z']
  );

  await page.goto(journeyPath);
  await page.getByRole('button', { name: 'Write a chapter' }).click();
  await expect(page).toHaveURL(/\/en\/chapters\/\d+\/edit$/);

  return new URL(page.url()).pathname;
}

async function refuseSaves(page: Page, editPath: string) {
  const isEditor = (url: URL) => url.pathname === editPath;

  await page.route(isEditor, (route) =>
    route.request().method() === 'POST' ? route.abort() : route.fallback()
  );

  return () => page.unroute(isEditor);
}

const keptDrafts = (page: Page) =>
  page.evaluate(
    () =>
      Object.keys(window.localStorage).filter((key) =>
        key.startsWith('qoodish.chapterDraft')
      ).length
  );

test('saves edits that failed to save once back online', async ({
  page,
  signIn
}) => {
  await signIn('/en');

  const editPath = await writeChapter(page);
  const acceptSaves = await refuseSaves(page, editPath);

  await expect(saveStatus(page, 'Saved')).toBeVisible();

  await titleField(page).fill(TYPED_TITLE);
  await expect(saveStatus(page, 'Saving')).toBeVisible();
  await expect(saveStatus(page, "Couldn't save")).toBeVisible();

  await acceptSaves();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(saveStatus(page, 'Saved')).toBeVisible();
  expect(await keptDrafts(page)).toBe(0);

  await page.goto(editPath);
  await expect(titleField(page)).toHaveValue(TYPED_TITLE);
});

test('offers the edits kept on the device when reopened', async ({
  page,
  signIn
}) => {
  await signIn('/en');

  const editPath = await writeChapter(page);
  const savedTitle = await titleField(page).inputValue();
  const acceptSaves = await refuseSaves(page, editPath);

  await titleField(page).fill(TYPED_TITLE);
  await expect(saveStatus(page, "Couldn't save")).toBeVisible();

  await page.goto(editPath);
  await expect(page.getByText(UNSAVED_CHANGES)).toBeVisible();
  await expect(titleField(page)).toHaveValue(savedTitle);

  await acceptSaves();
  await page.getByRole('button', { name: 'Restore changes' }).click();
  await expect(titleField(page)).toHaveValue(TYPED_TITLE);
  await expect.poll(() => keptDrafts(page)).toBe(0);

  await page.goto(editPath);
  await expect(titleField(page)).toHaveValue(TYPED_TITLE);
});

test('drops the edits kept on the device when discarded', async ({
  page,
  signIn
}) => {
  await signIn('/en');

  const editPath = await writeChapter(page);
  const savedTitle = await titleField(page).inputValue();
  const acceptSaves = await refuseSaves(page, editPath);

  await titleField(page).fill(TYPED_TITLE);
  await expect(saveStatus(page, "Couldn't save")).toBeVisible();

  await page.goto(editPath);
  await acceptSaves();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await page
    .getByRole('dialog', { name: 'Discard changes' })
    .getByRole('button', { name: 'Discard changes' })
    .click();
  await expect(page.getByText(UNSAVED_CHANGES)).toBeHidden();
  await expect.poll(() => keptDrafts(page)).toBe(0);

  await page.goto(editPath);
  await expect(titleField(page)).toHaveValue(savedTitle);
});
