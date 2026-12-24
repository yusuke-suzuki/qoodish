import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { createPrivateMap } from './forms.ts';
import { leaveJourneyFor, returnToMapLater } from './quietJourney.ts';

const NINE_HOURS_MS = 9 * 60 * 60 * 1000;
const CACHED_FIX_MAX_AGE_MS = 10_000;
const PAUSED_AFTER_A_BREAK =
  'Recording was paused after a long break. Resume it when you set off again.';

// A journey records where the device is, from the moment it starts.
test.use({
  geolocation: { latitude: 35.6812, longitude: 139.7671 },
  permissions: ['geolocation']
});

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('ends a journey after a failed attempt', async ({
  page,
  context,
  signIn,
  isMobile
}) => {
  test.skip(!isMobile, 'only a phone records a journey');

  await signIn('/en');
  await createPrivateMap(page, `E2E map ${Date.now()}`);

  await page.getByRole('button', { name: 'Start your journey' }).click();
  await page
    .getByRole('dialog', { name: 'Start your journey' })
    .getByRole('button', { name: 'Start your journey' })
    .click();

  await page.getByRole('button', { name: 'On a journey' }).click();
  await page.getByRole('button', { name: 'End the journey' }).click();

  const dialog = page.getByRole('dialog', { name: 'End the journey' });
  const end = dialog.getByRole('button', { name: 'End the journey' });

  // A request that never reaches the server must still say so, and leave the
  // traveller a way to try again.
  await context.setOffline(true);
  await end.click();

  await expect(page.getByText('An error occurred.')).toBeVisible();
  await expect(end).toBeEnabled();

  await context.setOffline(false);
  await end.click();

  await expect(page).toHaveURL(/\/en\/journeys\/\d+$/);
});

test('keeps the route of a journey in progress on the server', async ({
  page,
  context,
  signIn,
  isMobile
}) => {
  test.skip(!isMobile, 'only a phone records a journey');

  await signIn('/en');
  await createPrivateMap(page, `E2E map ${Date.now()}`);

  await page.getByRole('button', { name: 'Start your journey' }).click();
  await page
    .getByRole('dialog', { name: 'Start your journey' })
    .getByRole('button', { name: 'Start your journey' })
    .click();
  await expect(
    page.getByRole('button', { name: 'On a journey' })
  ).toBeVisible();

  await context.setGeolocation({ latitude: 35.683, longitude: 139.7671 });
  await page.waitForTimeout(CACHED_FIX_MAX_AGE_MS + 1_000);
  await page.getByRole('button', { name: 'On a journey' }).click();
  await page.getByRole('button', { name: 'Pause recording' }).click();
  await page.getByRole('button', { name: 'Resume recording' }).click();
  await expect(page.getByText('Recording resumed')).toBeVisible();

  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.startsWith('/en/maps/')
  );

  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden'
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await saved;

  const journeyId = await page.evaluate(() =>
    Object.keys(window.localStorage)
      .find((key) => key.startsWith('qoodish.journeyTrail.v1:'))
      ?.split(':')
      .at(-1)
  );

  await page.goto(`/en/journeys/${journeyId}`);

  // A streamed copy of the page can stay behind, hidden.
  await expect(
    page.getByRole('heading', { name: '0.2', exact: true })
  ).toBeVisible();
});

async function startJourney(page: Page, mapName: string) {
  await createPrivateMap(page, mapName);
  await page.getByRole('button', { name: 'Start your journey' }).click();
  await page
    .getByRole('dialog', { name: 'Start your journey' })
    .getByRole('button', { name: 'Start your journey' })
    .click();
  await expect(
    page.getByRole('button', { name: 'On a journey' })
  ).toBeVisible();
}

const quietDialog = (page: Page) =>
  page.getByRole('dialog', { name: 'Your journey is still open' });

test('keeps a journey left open going from its own map', async ({
  page,
  signIn,
  isMobile
}) => {
  test.skip(!isMobile, 'only a phone records a journey');

  const mapName = `E2E map ${Date.now()}`;

  await signIn('/en');
  await startJourney(page, mapName);
  await returnToMapLater(page, mapName, NINE_HOURS_MS);

  const dialog = quietDialog(page);

  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(mapName);
  await expect(page.getByText(PAUSED_AFTER_A_BREAK)).toBeHidden();

  await dialog.getByRole('button', { name: 'Keep it going' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(PAUSED_AFTER_A_BREAK)).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Recording paused' })
  ).toBeVisible();
});

test('ends a journey left open from its own map', async ({
  page,
  context,
  signIn,
  isMobile
}) => {
  test.skip(!isMobile, 'only a phone records a journey');

  const mapName = `E2E map ${Date.now()}`;

  await signIn('/en');
  await startJourney(page, mapName);

  await context.setGeolocation({ latitude: 35.683, longitude: 139.7671 });
  await page.waitForTimeout(CACHED_FIX_MAX_AGE_MS + 1_000);
  await page.getByRole('button', { name: 'On a journey' }).click();
  await page.getByRole('button', { name: 'Pause recording' }).click();
  await page.getByRole('button', { name: 'Resume recording' }).click();
  await expect(page.getByText('Recording resumed')).toBeVisible();

  await returnToMapLater(page, mapName, NINE_HOURS_MS);

  const dialog = quietDialog(page);

  await dialog.getByRole('button', { name: 'End the journey' }).click();

  await expect(page).toHaveURL(/\/en\/journeys\/\d+$/);
  await expect(
    page.getByRole('heading', { name: '0.2', exact: true })
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'End the journey' })
  ).toBeHidden();
});

test('ignores a device clock set hours ahead', async ({
  page,
  signIn,
  isMobile
}) => {
  test.skip(!isMobile, 'only a phone records a journey');

  const mapName = `E2E map ${Date.now()}`;

  await signIn('/en');
  await createPrivateMap(page, mapName);

  await page.getByRole('button', { name: 'Start your journey' }).click();
  await page
    .getByRole('dialog', { name: 'Start your journey' })
    .getByRole('button', { name: 'Start your journey' })
    .click();
  await expect(
    page.getByRole('button', { name: 'On a journey' })
  ).toBeVisible();

  const mapPath = new URL(page.url()).pathname;

  await page.goto('/en');
  await page.clock.install({ time: Date.now() + NINE_HOURS_MS });
  await page.goto(mapPath);

  const dialog = page.getByRole('dialog', {
    name: 'Your journey is still open'
  });

  await page.waitForTimeout(5_000);
  await expect(
    page.getByRole('button', { name: 'On a journey' })
  ).toBeVisible();
  await expect(dialog).toBeHidden();

  await returnToMapLater(page, mapName, NINE_HOURS_MS);

  await expect(dialog).toBeVisible();
});

test('asks about a journey left open on any other screen', async ({
  page,
  signIn,
  isMobile
}) => {
  test.skip(!isMobile, 'only a phone records a journey');

  const mapName = `E2E map ${Date.now()}`;

  await signIn('/en');
  await createPrivateMap(page, mapName);

  await page.getByRole('button', { name: 'Start your journey' }).click();
  await page
    .getByRole('dialog', { name: 'Start your journey' })
    .getByRole('button', { name: 'Start your journey' })
    .click();
  await expect(
    page.getByRole('button', { name: 'On a journey' })
  ).toBeVisible();

  await page.goto('/en/discover');
  await leaveJourneyFor(page, NINE_HOURS_MS);
  await page.reload();

  const dialog = page.getByRole('dialog', {
    name: 'Your journey is still open'
  });

  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(mapName);

  await dialog.getByRole('button', { name: 'Keep it going' }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await page.waitForTimeout(5_000);
  await expect(dialog).toBeHidden();

  await leaveJourneyFor(page, 2 * NINE_HOURS_MS);
  await page.reload();
  await dialog.getByRole('button', { name: 'End the journey' }).click();

  await expect(page.getByText('The journey has ended')).toBeVisible();
  await expect(dialog).toBeHidden();
});
