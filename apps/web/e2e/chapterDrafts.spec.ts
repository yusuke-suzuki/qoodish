import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { waitForMap } from './forms.ts';
import { recordJourney } from './recordedJourney.ts';

const TYPED_TITLE = 'Written without a signal';
const TYPED_TEXT = 'Rain all morning.';

test.use({
  geolocation: { latitude: 35.6812, longitude: 139.7671 },
  permissions: ['geolocation']
});

const titleField = (page: Page) =>
  page.getByRole('textbox', { name: 'Title your journey' });

const textField = (page: Page) => page.locator('[contenteditable="true"]');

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
  await waitForMap(page);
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

test('restores the edits kept on the device when reopened', async ({
  page,
  signIn
}) => {
  await signIn('/en');

  const editPath = await writeChapter(page);
  const acceptSaves = await refuseSaves(page, editPath);

  await titleField(page).fill(TYPED_TITLE);
  await expect(saveStatus(page, "Couldn't save")).toBeVisible();
  await textField(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await textField(page).pressSequentially(TYPED_TEXT);

  await page.goto(editPath);
  await expect(titleField(page)).toHaveValue(TYPED_TITLE);
  await expect(textField(page)).toContainText(TYPED_TEXT);
  await expect(saveStatus(page, "Couldn't save")).toBeVisible();

  await acceptSaves();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(saveStatus(page, 'Saved')).toBeVisible();
  expect(await keptDrafts(page)).toBe(0);

  await page.goto(editPath);
  await expect(titleField(page)).toHaveValue(TYPED_TITLE);
  await expect(textField(page)).toContainText(TYPED_TEXT);
});

test('restores edits typed after a save whose answer was lost', async ({
  page,
  signIn
}) => {
  await signIn('/en');

  const editPath = await writeChapter(page);
  const isEditor = (url: URL) => url.pathname === editPath;

  await page.route(isEditor, async (route) => {
    if (route.request().method() !== 'POST') {
      return route.fallback();
    }

    await route.fetch();
    await route.abort();
  });
  await titleField(page).fill('Saved without an answer');
  await expect(saveStatus(page, "Couldn't save")).toBeVisible();
  await page.unroute(isEditor);

  const acceptSaves = await refuseSaves(page, editPath);

  await titleField(page).fill(TYPED_TITLE);
  await page.goto(editPath);
  await expect(titleField(page)).toHaveValue(TYPED_TITLE);
  await expect(saveStatus(page, "Couldn't save")).toBeVisible();

  await acceptSaves();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(saveStatus(page, 'Saved')).toBeVisible();
  expect(await keptDrafts(page)).toBe(0);
});

test('keeps a chapter published elsewhere published', async ({
  page,
  context,
  signIn
}) => {
  await signIn('/en');

  const editPath = await writeChapter(page);
  const otherPage = await context.newPage();

  await otherPage.goto(editPath);
  await waitForMap(otherPage);

  const acceptSaves = await refuseSaves(page, editPath);

  await titleField(page).fill(TYPED_TITLE);
  await expect(saveStatus(page, "Couldn't save")).toBeVisible();

  await otherPage.getByRole('button', { name: 'Publish', exact: true }).click();
  await otherPage
    .getByRole('dialog')
    .getByRole('button', { name: 'Publish', exact: true })
    .click();
  await expect(otherPage).toHaveURL(/\/en\/chapters\/\d+$/);

  const published = page.getByRole('button', { name: 'Published' });

  await acceptSaves();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(saveStatus(page, 'Saved')).toBeVisible();
  await expect(published).toBeVisible();

  await page.goto(editPath);
  await expect(titleField(page)).toHaveValue(TYPED_TITLE);
  await expect(published).toBeVisible();
});

test('shows an edit saved elsewhere instead of overwriting it', async ({
  page,
  context,
  signIn
}) => {
  await signIn('/en');

  const editPath = await writeChapter(page);
  const otherPage = await context.newPage();

  await otherPage.goto(editPath);
  await waitForMap(otherPage);
  await titleField(otherPage).fill('Written elsewhere');
  await expect(saveStatus(otherPage, 'Saving')).toBeVisible();
  await expect(saveStatus(otherPage, 'Saved')).toBeVisible();

  await titleField(page).fill(TYPED_TITLE);
  await expect(titleField(page)).toHaveValue('Written elsewhere');
  await expect(saveStatus(page, 'Saved')).toBeVisible();
  expect(await keptDrafts(page)).toBe(0);

  await titleField(page).fill(TYPED_TITLE);
  await expect(saveStatus(page, 'Saving')).toBeVisible();
  await expect(saveStatus(page, 'Saved')).toBeVisible();

  await page.goto(editPath);
  await expect(titleField(page)).toHaveValue(TYPED_TITLE);
});

test('goes back from the preview to the edits that were saved', async ({
  page,
  signIn
}) => {
  await signIn('/en');

  const editPath = await writeChapter(page);

  await waitForMap(page);
  await titleField(page).fill('Saved before the preview');
  await expect(saveStatus(page, 'Saving')).toBeVisible();
  await expect(saveStatus(page, 'Saved')).toBeVisible();

  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Preview' }).click();
  await expect(page).toHaveURL(editPath.replace(/\/edit$/, ''));

  await page.goBack();
  await expect(titleField(page)).toHaveValue('Saved before the preview');

  await titleField(page).fill(TYPED_TITLE);
  await expect(saveStatus(page, 'Saving')).toBeVisible();
  await expect(saveStatus(page, 'Saved')).toBeVisible();
  await expect(titleField(page)).toHaveValue(TYPED_TITLE);
});
