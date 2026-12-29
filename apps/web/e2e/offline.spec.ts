import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { createPrivateMap, shown, waitForMap } from './forms.ts';
import { destroy, post, recordJourney } from './recordedJourney.ts';

test.use({
  geolocation: { latitude: 35.6812, longitude: 139.7671 },
  permissions: ['geolocation'],
  serviceWorkers: 'allow'
});

const HOUR_MS = 60 * 60 * 1000;

async function recordPastJourney(page: Page) {
  const now = Date.now();

  return recordJourney(
    page,
    {
      startedAt: new Date(now - 3 * HOUR_MS).toISOString(),
      finishedAt: new Date(now - HOUR_MS).toISOString()
    },
    [new Date(now - 2 * HOUR_MS).toISOString()]
  );
}

const keptPage = (page: Page, path: string) =>
  page.evaluate(async (url) => {
    const kept = await caches.match(url, { ignoreVary: true });

    return kept?.text();
  }, path);

const requestPage = (page: Page, path: string) =>
  page.evaluate(async (url) => {
    const response = await fetch(url, { headers: { accept: 'text/html' } });

    await response.text();
  }, path);

async function visitJourney(page: Page) {
  const { journeyPath, pinNames } = await recordPastJourney(page);
  const pinName = pinNames[0];

  await page.goto('/en/journeys');
  await expect.poll(() => keptPage(page, '/en/journeys')).toBeTruthy();
  await page.locator(`a[href="${journeyPath}"]`).first().click();
  await expect(shown(page, pinName)).toBeVisible();
  await expect.poll(() => keptPage(page, journeyPath)).toContain(pinName);

  return { journeyPath, pinName };
}

test('opens a visited journey without a connection', async ({
  page,
  context,
  signIn
}) => {
  await signIn('/en');

  const { journeyPath, pinName } = await visitJourney(page);
  const written = 'Written before the signal was gone.';
  const note = page.getByRole('textbox', {
    name: 'Leave a note about this place.'
  });

  await note.fill(written);
  await expect(
    page.getByRole('img', { name: 'Saved', exact: true })
  ).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => keptPage(page, journeyPath)).toContain(written);

  await context.setOffline(true);
  await page.goto(journeyPath);
  await expect(shown(page, pinName)).toBeVisible();
  await expect(note).toHaveValue(written);

  await page.goto('/en/notifications');
  await expect(page.getByText("You're offline", { exact: true })).toBeVisible();
});

test('follows a link to a visited journey without a connection', async ({
  page,
  context,
  signIn
}) => {
  await signIn('/en');

  const { journeyPath, pinName } = await visitJourney(page);

  await context.setOffline(true);
  await page.goto('/en/journeys');
  await page.locator(`a[href="${journeyPath}"]`).first().click();

  await expect(shown(page, pinName)).toBeVisible();
});

test('takes no note on a kept journey whose scripts are gone', async ({
  page,
  context,
  signIn
}) => {
  await signIn('/en');

  const { journeyPath, pinName } = await visitJourney(page);
  const browser = await context.newCDPSession(page);

  await page.evaluate(async () => {
    const names = await caches.keys();

    await Promise.all(
      names
        .filter((name) => name.includes('precache'))
        .map((name) => caches.delete(name))
    );
  });
  await browser.send('Network.clearBrowserCache');
  await context.setOffline(true);
  await page.goto(journeyPath);

  await expect(shown(page, pinName)).toBeVisible();
  await expect(
    page.getByRole('textbox', { name: 'Leave a note about this place.' })
  ).not.toBeEditable();
});

test('lists a journey as ended without a connection', async ({
  page,
  context,
  signIn
}) => {
  await signIn('/en');
  await createPrivateMap(page, `E2E map ${Date.now()}`);

  const mapPath = new URL(page.url()).pathname.replace('/en', '');
  const { id } = await post<{ id: number }>(page, `${mapPath}/journeys`, {});

  await post(page, `/me/journeys/${id}/start`, {});

  const journeyLink = page.locator(`a[href="/en/journeys/${id}"]`).first();
  const inProgress = page.getByText('In progress', { exact: true });

  await page.goto('/en/journeys');
  await expect(inProgress).toBeVisible();
  await expect
    .poll(() => keptPage(page, '/en/journeys'))
    .toContain('In progress</');
  await journeyLink.click();
  await page.getByRole('button', { name: 'End the journey' }).click();
  await page
    .getByRole('dialog', { name: 'End the journey' })
    .getByRole('button', { name: 'End the journey' })
    .click();
  await expect
    .poll(() => keptPage(page, '/en/journeys'))
    .toContain('Write a chapter</');

  await context.setOffline(true);
  await page.goto('/en/journeys');
  await expect(journeyLink).toBeVisible();
  await expect(inProgress).toBeHidden();
});

test('opens a visited chapter until it is reverted to a draft', async ({
  page,
  context,
  signIn
}) => {
  await signIn('/en');

  const { journeyPath } = await recordPastJourney(page);
  const title = `E2E chapter ${Date.now()}`;
  const saveStatus = (name: string) =>
    page.getByRole('img', { name, exact: true });

  await page.goto(journeyPath);
  await waitForMap(page);
  await page.getByRole('button', { name: 'Write a chapter' }).click();
  await expect(page).toHaveURL(/\/en\/chapters\/\d+\/edit$/);
  await waitForMap(page);
  await page.getByRole('textbox', { name: 'Title your journey' }).fill(title);
  await expect(saveStatus('Saving')).toBeVisible();
  await expect(saveStatus('Saved')).toBeVisible();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Publish', exact: true })
    .click();
  await expect(page).toHaveURL(/\/en\/chapters\/\d+$/);

  const chapterPath = new URL(page.url()).pathname;

  await expect.poll(() => keptPage(page, chapterPath)).toContain(title);
  await context.setOffline(true);
  await page.goto(chapterPath);
  await expect(
    page.getByRole('heading', { name: title, exact: true })
  ).toBeVisible();

  await context.setOffline(false);
  await page.goto(`${chapterPath}/edit`);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Revert to draft' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Revert to draft' })
    .click();
  await expect.poll(() => keptPage(page, chapterPath)).toBeFalsy();
});

test('forgets visited journeys on sign-out', async ({
  page,
  signIn,
  isMobile
}) => {
  test.skip(isMobile, 'the menu that signs out differs on a phone');

  await signIn('/en');

  const { journeyPath, pinName } = await visitJourney(page);

  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Sign Out' }).click();

  await expect
    .poll(async () => (await keptPage(page, journeyPath)) ?? '')
    .not.toContain(pinName);
});

test('forgets visited journeys before the sign-out completes', async ({
  page,
  signIn,
  isMobile
}) => {
  test.skip(isMobile, 'the menu that signs out differs on a phone');

  await signIn('/en');

  const { journeyPath } = await visitJourney(page);

  await page.evaluate(() => {
    IDBObjectStore.prototype.delete = () => new EventTarget() as IDBRequest;
  });
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Sign Out' }).click();

  await expect.poll(() => keptPage(page, journeyPath)).toBeFalsy();
});

test('reads a visited journey whose scripts an update removed', async ({
  page,
  context,
  signIn
}) => {
  await signIn('/en');

  const { journeyPath, pinName } = await visitJourney(page);

  await page.evaluate(async () => {
    const names = await caches.keys();

    await Promise.all(
      names
        .filter((name) => name.includes('precache'))
        .map((name) => caches.delete(name))
    );
  });
  await context.setOffline(true);
  await page.goto(journeyPath);

  await expect(shown(page, pinName)).toBeVisible();
});

test('keeps a visited journey when a later answer lacks it', async ({
  page,
  context,
  signIn
}) => {
  await signIn('/en');

  const { journeyPath, pinName } = await visitJourney(page);

  await context.clearCookies();
  await requestPage(page, journeyPath);
  await context.setOffline(true);
  await page.goto(journeyPath);

  await expect(shown(page, pinName)).toBeVisible();
});

test('does not keep a journey that arrives after the sign-out', async ({
  page,
  context,
  signIn,
  isMobile
}) => {
  test.skip(isMobile, 'the menu that signs out differs on a phone');

  await signIn('/en');

  const { journeyPath, pinName } = await visitJourney(page);
  const signedOut = Promise.withResolvers<void>();
  const requested = Promise.withResolvers<void>();

  await context.route(`**${journeyPath}`, async (route) => {
    const response = await route.fetch();

    requested.resolve();
    await signedOut.promise;
    await route.fulfill({ response });
  });

  const late = requestPage(page, journeyPath);

  await requested.promise;
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Sign Out' }).click();
  await expect.poll(() => keptPage(page, journeyPath)).toBeFalsy();
  signedOut.resolve();
  await late;

  await expect
    .poll(async () => (await keptPage(page, journeyPath)) ?? '')
    .not.toContain(pinName);
  await context.unrouteAll({ behavior: 'ignoreErrors' });
});

test('forgets a journey that a sign-out finds being stored', async ({
  page,
  context,
  signIn,
  isMobile
}) => {
  test.skip(isMobile, 'the menu that signs out differs on a phone');

  await signIn('/en');

  const { journeyPath } = await visitJourney(page);
  const [worker] = context.serviceWorkers();
  const store = await worker.evaluateHandle(() => {
    const { put } = Cache.prototype;
    const signedOut = Promise.withResolvers<void>();
    const progress = {
      started: false,
      finished: false,
      finish: () => signedOut.resolve()
    };

    Cache.prototype.put = async function (...args) {
      progress.started = true;
      await signedOut.promise;
      await put.apply(this, args);
      progress.finished = true;
    };

    return progress;
  });

  await requestPage(page, journeyPath);
  await expect.poll(() => store.evaluate(({ started }) => started)).toBe(true);
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Sign Out' }).click();
  await expect.poll(() => keptPage(page, journeyPath)).toBeFalsy();
  await store.evaluate((progress) => progress.finish());
  await expect
    .poll(() => store.evaluate(({ finished }) => finished))
    .toBe(true);

  await expect.poll(() => keptPage(page, journeyPath)).toBeFalsy();
});

test('forgets a deleted journey', async ({ page, signIn }) => {
  await signIn('/en');

  const { journeyPath } = await visitJourney(page);

  await page.getByRole('main').getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();

  const confirm = page.getByRole('dialog', { name: 'Delete this journey?' });

  await confirm.getByRole('checkbox').check();
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Journey deleted.')).toBeVisible();
  await expect.poll(() => keptPage(page, journeyPath)).toBeFalsy();
});

test('forgets a journey that another device deleted', async ({
  page,
  signIn
}) => {
  await signIn('/en');

  const { journeyPath } = await visitJourney(page);

  await destroy(page, `/me${journeyPath.replace('/en', '')}`);
  await page.goto(journeyPath);

  await expect(page.getByText('Page Not Found')).toBeVisible();
  await expect.poll(() => keptPage(page, journeyPath)).toBeFalsy();
});
