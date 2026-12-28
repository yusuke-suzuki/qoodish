import type {
  BrowserContext,
  Geolocation,
  Page,
  Request
} from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { createPrivateMap, shown } from './forms.ts';
import { LOCAL_API_URL } from './localApi.ts';
import { leaveJourneyFor, returnToMapLater } from './quietJourney.ts';

const NINE_HOURS_MS = 9 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;
const CACHED_FIX_MAX_AGE_MS = 10_000;
const PAUSED_AFTER_A_BREAK =
  'Recording was paused after a long break. Resume it when you set off again.';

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

  await context.setOffline(true);
  await end.click();

  await expect(page.getByText('An error occurred.')).toBeVisible();
  await expect(end).toBeEnabled();

  await context.setOffline(false);
  await end.click();

  await expect(page).toHaveURL(/\/en\/journeys\/\d+$/);
});

const recordedJourneyId = (page: Page) =>
  page.evaluate(() =>
    Object.keys(window.localStorage)
      .find((key) => key.startsWith('qoodish.journeyTrail.v1:'))
      ?.split(':')
      .at(-1)
  );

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

  const journeyId = await recordedJourneyId(page);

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

async function addPin(
  page: Page,
  name: string,
  position: { latitude: number; longitude: number }
) {
  const cookies = await page.context().cookies();
  const session = cookies.find((cookie) => cookie.name === '__session');
  const mapPath = new URL(page.url()).pathname.replace('/en', '');
  const response = await page.request.post(`${LOCAL_API_URL}${mapPath}/pins`, {
    data: { name, comment: 'Noted by the end-to-end tests.', ...position },
    headers: { Authorization: `Bearer ${session?.value}` }
  });

  expect(response.ok()).toBe(true);
}

const changeVisibility = (page: Page, state: DocumentVisibilityState) =>
  page.evaluate((visibilityState) => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibilityState
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);

type WatchProbe = { accuracies: number[]; watches: number };

async function probeWatch(page: Page) {
  await page.addInitScript(() => {
    const { geolocation } = navigator;
    const watch = geolocation.watchPosition.bind(geolocation);
    const clear = geolocation.clearWatch.bind(geolocation);
    const watchProbe: WatchProbe = { accuracies: [], watches: 0 };

    geolocation.watchPosition = (onFix, onError, options) => {
      watchProbe.watches += 1;

      return watch(
        (fix) => {
          onFix(fix);
          watchProbe.accuracies.push(fix.coords.accuracy);
        },
        onError,
        options
      );
    };
    geolocation.clearWatch = (watchId) => {
      watchProbe.watches -= 1;
      clear(watchId);
    };
    Object.assign(window, { watchProbe });
  });
}

const watched = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { watchProbe: WatchProbe }).watchProbe
  );

async function expectFix(page: Page, accuracy: number) {
  await expect
    .poll(async () => (await watched(page)).accuracies)
    .toContain(accuracy);
}

async function startOnMapWithPin(
  page: Page,
  name: string,
  position: { latitude: number; longitude: number }
) {
  await createPrivateMap(page, `E2E map ${Date.now()}`);
  await addPin(page, name, position);
  await page.reload();
  await page.getByRole('button', { name: 'Start your journey' }).click();
  await page
    .getByRole('dialog', { name: 'Start your journey' })
    .getByRole('button', { name: 'Start your journey' })
    .click();
  await expect(
    page.getByRole('button', { name: 'On a journey' })
  ).toBeVisible();
}

async function walkWithMapHidden(
  page: Page,
  context: BrowserContext,
  firstFix: Geolocation
) {
  await changeVisibility(page, 'hidden');
  await context.setGeolocation(firstFix);
  await page.waitForTimeout(CACHED_FIX_MAX_AGE_MS + 1_000);
}

const farPin = { latitude: 35.7101, longitude: 139.8107 };

test('checks in as soon as the map is opened at a pin', async ({
  page,
  context,
  signIn,
  isMobile
}) => {
  test.skip(!isMobile, 'only a phone records a journey');

  const pinName = `E2E pin ${Date.now()}`;

  await probeWatch(page);
  await signIn('/en');
  await startOnMapWithPin(page, pinName, farPin);

  await walkWithMapHidden(page, context, {
    ...farPin,
    latitude: 35.7164,
    accuracy: 1500
  });
  await changeVisibility(page, 'visible');
  await expectFix(page, 1500);
  await context.setGeolocation({ ...farPin, accuracy: 10 });

  await expect(page.getByText(`Checked in at ${pinName}!`)).toBeVisible();
});

const isCheckin = (request: Request) =>
  request.method() === 'POST' &&
  Boolean(request.postData()?.includes('arrivedAt'));

async function reachPinWithoutSignal(
  page: Page,
  context: BrowserContext,
  pinName: string
) {
  await probeWatch(page);
  await startOnMapWithPin(page, pinName, farPin);
  await walkWithMapHidden(page, context, {
    ...farPin,
    latitude: 35.7164,
    accuracy: 1500
  });

  await page.route('**/*', (route, request) =>
    isCheckin(request) ? route.abort('internetdisconnected') : route.fallback()
  );

  await changeVisibility(page, 'visible');
  await expectFix(page, 1500);

  const unsent = page.waitForEvent('requestfailed', isCheckin);

  await context.setGeolocation({ ...farPin, accuracy: 10 });
  await unsent;
}

test('checks in at a pin reached without a signal after a reload', async ({
  page,
  context,
  signIn,
  isMobile
}) => {
  test.skip(!isMobile, 'only a phone records a journey');

  const pinName = `E2E pin ${Date.now()}`;

  await signIn('/en');
  await reachPinWithoutSignal(page, context, pinName);

  await context.setGeolocation({ latitude: 35.6812, longitude: 139.7671 });
  await page.waitForTimeout(CACHED_FIX_MAX_AGE_MS + 1_000);
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'On a journey' })
  ).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });

  await expect(page.getByText(`Checked in at ${pinName}!`)).toBeVisible();
});

test('lists a pin reached without a signal on the journey page', async ({
  page,
  context,
  signIn,
  isMobile
}) => {
  test.skip(!isMobile, 'only a phone records a journey');

  const pinName = `E2E pin ${Date.now()}`;

  await signIn('/en');
  await reachPinWithoutSignal(page, context, pinName);

  const journeyId = await recordedJourneyId(page);
  const unsent = page.getByRole('img', { name: "Couldn't save" });

  await page.goto(`/en/journeys/${journeyId}`);

  await expect(shown(page, pinName)).toBeVisible();
  await expect(unsent).toBeVisible();

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.evaluate(() => window.dispatchEvent(new Event('online')));

  await expect(
    page.getByRole('button', { name: 'Delete', exact: true })
  ).toBeVisible();
  await expect(unsent).toBeHidden();
  await expect(shown(page, pinName)).toBeVisible();
});

test('records only the precise position where the map is opened', async ({
  page,
  context,
  signIn,
  isMobile
}) => {
  test.skip(!isMobile, 'only a phone records a journey');

  await probeWatch(page);
  await context.setGeolocation({
    latitude: 35.6812,
    longitude: 139.7671,
    accuracy: 400
  });
  await signIn('/en');
  await startJourney(page, `E2E map ${Date.now()}`);

  await walkWithMapHidden(page, context, {
    latitude: 35.71,
    longitude: 139.8,
    accuracy: 1500
  });
  await changeVisibility(page, 'visible');
  await expectFix(page, 1500);
  await context.setGeolocation({
    latitude: 35.71,
    longitude: 139.7671,
    accuracy: 10
  });
  await expectFix(page, 10);

  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.startsWith('/en/maps/')
  );

  await changeVisibility(page, 'hidden');
  await saved;

  const journeyId = await page.evaluate(() =>
    Object.keys(window.localStorage)
      .find((key) => key.startsWith('qoodish.journeyTrail.v1:'))
      ?.split(':')
      .at(-1)
  );

  await page.goto(`/en/journeys/${journeyId}`);

  await expect(
    page.getByRole('heading', { name: '3.2', exact: true })
  ).toBeVisible();
});

test('stops watching when no precise position comes', async ({
  page,
  context,
  signIn,
  isMobile
}) => {
  test.skip(!isMobile, 'only a phone records a journey');

  await probeWatch(page);
  await signIn('/en');
  await startOnMapWithPin(page, `E2E pin ${Date.now()}`, farPin);

  await walkWithMapHidden(page, context, {
    ...farPin,
    latitude: 35.6831,
    accuracy: 3000
  });
  await page.clock.install();
  await changeVisibility(page, 'visible');
  await expectFix(page, 3000);

  await page.clock.fastForward(MINUTE_MS + 1_000);

  await expect.poll(async () => (await watched(page)).watches).toBe(0);
});
