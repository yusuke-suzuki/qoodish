import type { Page, Request } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { shown, waitForMap } from './forms.ts';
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

async function saveTitle(page: Page, title: string) {
  await titleField(page).fill(title);
  await expect(saveStatus(page, 'Saving')).toBeVisible();
  await expect(saveStatus(page, 'Saved')).toBeVisible();
}

async function publish(page: Page) {
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Publish', exact: true })
    .click();
  await expect(page).toHaveURL(/\/en\/chapters\/\d+$/);
}

const history = (page: Page) =>
  page.getByRole('dialog', { name: 'Revision history' });

const versions = (page: Page) =>
  history(page).getByRole('button', { name: /\d:\d{2}\s[AP]M/ });

const versionTitle = (page: Page, name: string) =>
  history(page).getByRole('heading', { name, exact: true });

async function openHistory(page: Page) {
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Revision history' }).click();
  await expect(versions(page).first()).toBeVisible();
}

const restoreButton = (page: Page) =>
  history(page).getByRole('button', { name: 'Restore', exact: true });

async function restoreFirstEdition(page: Page) {
  await versions(page).last().click();
  await expect(versionTitle(page, 'First edition')).toBeVisible();
  await restoreButton(page).click();
  await expect(history(page)).toBeHidden();
}

async function writeTwoEditions(page: Page): Promise<string> {
  const editPath = await writeChapter(page);

  await waitForMap(page);
  await saveTitle(page, 'First edition');
  await publish(page);

  await page.goto(editPath);
  await waitForMap(page);
  await textField(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await textField(page).pressSequentially(TYPED_TEXT);
  await saveTitle(page, 'Second edition');

  return editPath;
}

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

  await publish(otherPage);

  const update = page.getByRole('button', { name: 'Update', exact: true });

  await acceptSaves();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(saveStatus(page, 'Saved')).toBeVisible();
  await expect(update).toBeVisible();

  await page.goto(editPath);
  await expect(titleField(page)).toHaveValue(TYPED_TITLE);
  await expect(update).toBeVisible();
});

test('shows an edit of a published chapter once it is updated', async ({
  page,
  signIn
}) => {
  await signIn('/en');

  const editPath = await writeChapter(page);
  const readPath = editPath.replace(/\/edit$/, '');
  const update = page.getByRole('button', { name: 'Update', exact: true });
  const heading = (name: string) =>
    page.getByRole('heading', { name, exact: true });

  await waitForMap(page);
  await saveTitle(page, 'First edition');
  await publish(page);
  await expect(heading('First edition')).toBeVisible();

  const saves: string[] = [];

  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname === editPath
    ) {
      saves.push(request.url());
    }
  });

  await page.goto(editPath);
  await waitForMap(page);
  await expect(update).toBeDisabled();
  await page.goto(readPath);
  await page.goto(editPath);
  await waitForMap(page);
  await expect(update).toBeDisabled();
  expect(saves).toEqual([]);

  await saveTitle(page, 'Another edition');
  await expect(update).toBeEnabled();
  await saveTitle(page, 'First edition');
  await expect(update).toBeDisabled();
  await saveTitle(page, 'Second edition');
  await expect(update).toBeEnabled();

  await page.goto(readPath);
  await expect(heading('First edition')).toBeVisible();

  await page.goto(editPath);
  await waitForMap(page);
  await expect(titleField(page)).toHaveValue('Second edition');
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Preview' }).click();
  await expect(heading('Second edition')).toBeVisible();

  await page.goBack();
  await saveTitle(page, 'Third edition');
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Preview' }).click();
  await expect(heading('Third edition')).toBeVisible();

  await page.goBack();
  await update.click();
  await expect(page).toHaveURL(readPath);
  await expect(heading('Third edition')).toBeVisible();

  await page.goBack();
  await expect(titleField(page)).toHaveValue('Third edition');
  await expect(update).toBeDisabled();
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Revert to draft' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Revert to draft' })
    .click();
  await expect(
    page.getByRole('button', { name: 'Publish', exact: true })
  ).toBeVisible();
});

test('stays on the page opened while the chapter is being published', async ({
  page,
  signIn
}) => {
  await signIn('/en');

  const editPath = await writeChapter(page);

  await waitForMap(page);
  await saveTitle(page, 'First edition');

  const isPublishRequest = (request: Request) =>
    request.method() === 'POST' && new URL(request.url()).pathname === editPath;
  let answer = () => {};
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });

  await page.route(
    (url) => url.pathname === editPath,
    async (route) => {
      if (isPublishRequest(route.request())) {
        await answered;
      }

      await route.fallback();
    }
  );

  const requested = page.waitForRequest(isPublishRequest);

  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Publish', exact: true })
    .click();
  await requested;

  await page.goBack();
  await expect(page).toHaveURL(/\/en\/journeys\/\d+$/);

  answer();
  await expect(shown(page, 'Chapter published.')).toBeVisible();
  await expect(page).toHaveURL(/\/en\/journeys\/\d+$/);
});

test('restores an earlier version without leaving the editor', async ({
  page,
  isMobile,
  signIn
}) => {
  await signIn('/en');

  const editPath = await writeTwoEditions(page);

  await openHistory(page);
  await expect(versions(page)).toHaveCount(2);
  await expect(versions(page).last()).toContainText('Published');

  if (isMobile) {
    await versions(page).first().click();
  }

  await expect(versionTitle(page, 'Second edition')).toBeVisible();
  await expect(restoreButton(page)).toBeDisabled();

  if (isMobile) {
    await expect(versions(page)).toHaveCount(0);
    await history(page).getByRole('button', { name: 'Back' }).click();
  }

  await restoreFirstEdition(page);
  await expect(page).toHaveURL(editPath);
  await expect(titleField(page)).toHaveValue('First edition');
  await expect(textField(page)).not.toContainText(TYPED_TEXT);
  await expect(saveStatus(page, 'Saved')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Update', exact: true })
  ).toBeDisabled();

  await saveTitle(page, TYPED_TITLE);
  await openHistory(page);
  await expect(versions(page)).toHaveCount(3);

  await page.goto(editPath);
  await expect(titleField(page)).toHaveValue(TYPED_TITLE);
  await expect(textField(page)).not.toContainText(TYPED_TEXT);
});

test('sends a restore again when its answer is lost', async ({
  page,
  signIn
}) => {
  await signIn('/en');

  const editPath = await writeTwoEditions(page);
  const loseAnswers = (times: number, { reached } = { reached: true }) =>
    page.route(
      (url) => url.pathname === editPath,
      async (route) => {
        if (reached) {
          await route.fetch();
        }

        await route.abort();
      },
      { times }
    );

  await openHistory(page);
  await loseAnswers(1);
  await restoreFirstEdition(page);
  await expect(titleField(page)).toHaveValue('First edition');
  await expect(saveStatus(page, 'Saved')).toBeVisible();

  await saveTitle(page, TYPED_TITLE);
  await openHistory(page);
  await loseAnswers(2);
  await restoreFirstEdition(page);
  await expect(shown(page, 'Failed to restore.')).toBeVisible();
  await expect(titleField(page)).toHaveValue(TYPED_TITLE);
  await expect(saveStatus(page, 'Saved')).toBeVisible();

  await openHistory(page);

  const count = await versions(page).count();

  await loseAnswers(2, { reached: false });
  await restoreFirstEdition(page);
  await expect(titleField(page)).toHaveValue(TYPED_TITLE);
  await expect(saveStatus(page, 'Saved')).toBeVisible();
  await openHistory(page);
  await expect(versions(page)).toHaveCount(count);

  await page.goto(editPath);
  await expect(titleField(page)).toHaveValue(TYPED_TITLE);
});

test('keeps an edit saved elsewhere in the history when restoring', async ({
  page,
  context,
  isMobile,
  signIn
}) => {
  await signIn('/en');

  const editPath = await writeTwoEditions(page);
  const otherPage = await context.newPage();

  await otherPage.goto(editPath);
  await waitForMap(otherPage);
  await saveTitle(otherPage, 'Written elsewhere');

  await openHistory(page);

  if (!isMobile) {
    await expect(versionTitle(page, 'Written elsewhere')).toBeVisible();
    await expect(restoreButton(page)).toBeEnabled();
  }

  await restoreFirstEdition(page);
  await expect(titleField(page)).toHaveValue('First edition');
  await expect(saveStatus(page, 'Saved')).toBeVisible();

  await openHistory(page);
  await versions(page).nth(1).click();
  await expect(versionTitle(page, 'Written elsewhere')).toBeVisible();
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
  await expect(page).toHaveURL(
    `${editPath.replace(/\/edit$/, '')}?preview=true`
  );

  await page.goBack();
  await expect(titleField(page)).toHaveValue('Saved before the preview');

  await titleField(page).fill(TYPED_TITLE);
  await expect(saveStatus(page, 'Saving')).toBeVisible();
  await expect(saveStatus(page, 'Saved')).toBeVisible();
  await expect(titleField(page)).toHaveValue(TYPED_TITLE);
});
