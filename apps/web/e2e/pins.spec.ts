import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { shown, submit } from './forms.ts';
import { post } from './recordedJourney.ts';

test.use({
  realMaps: true,
  geolocation: { latitude: 35.6812, longitude: 139.7671 },
  permissions: ['geolocation']
});

// Made through the API, because the dialog that creates a map shows one more.
async function openNewMap(page: Page, name: string): Promise<string> {
  await expect(page.getByRole('link', { name: 'Notifications' })).toBeVisible();

  const { id } = await post<{ id: number }>(page, '/maps', {
    name,
    description: 'Written by the end-to-end tests.',
    private: true,
    latitude: 35.6812,
    longitude: 139.7671
  });
  const mapPath = `/en/maps/${id}`;

  await page.goto(mapPath);

  return mapPath;
}

test('adds a pin with a note to a map', async ({ page, signIn, isMobile }) => {
  test.skip(isMobile, 'a phone has no right-click to drop a pin with');

  const mapName = `E2E map ${Date.now()}`;
  const pinName = `E2E pin ${Date.now()}`;
  const note = 'Noted by the end-to-end tests.';

  await signIn('/en');

  const mapPath = await openNewMap(page, mapName);

  const addToMap = page.getByRole('button', { name: 'Add to this map' });
  const map = page.locator('.gm-style').first();

  // The map ignores clicks until its first idle, which nothing announces.
  await expect(async () => {
    await map.click({ button: 'right' });
    await expect(addToMap).toBeVisible({ timeout: 1000 });
  }).toPass();
  await addToMap.click();

  const dialog = page.getByRole('dialog', { name: 'Add Pin' });

  await dialog.getByLabel('Name').fill(pinName);
  await dialog
    .getByRole('textbox', { name: 'Leave what makes this place special' })
    .fill(note);
  await submit(dialog);

  await expect(page.getByText('Pin added.')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`^[^?]*${mapPath}/pins/\\d+$`));
  await expect(shown(page, pinName)).toBeVisible();
  await expect(shown(page, note)).toBeVisible();

  await page.reload();

  await expect(shown(page, pinName)).toBeVisible();
  await expect(shown(page, note)).toBeVisible();

  await page.goto(mapPath);

  await expect(
    page.getByRole('link', { name: `${pinName} 1 note` })
  ).toBeVisible();
});

test('shows one popup at a time', async ({ page, signIn, isMobile }) => {
  test.skip(isMobile, 'a phone shows a pin in a sheet that covers the map');

  const pinName = `E2E pin ${Date.now()}`;

  await signIn('/en');

  const mapPath = await openNewMap(page, `E2E map ${Date.now()}`);
  const map = page.locator('.gm-style').first();
  const popups = page.locator('.gm-style [role="dialog"]');
  const addToMap = popups.getByRole('button', { name: 'Add to this map' });
  const pinPopup = popups.and(
    page.getByRole('dialog', { name: pinName, exact: true })
  );

  // The map ignores clicks until its first idle, which nothing announces, and
  // a right-click may land on a place's icon, so one point is not enough.
  const rightClickOneOf = async (points: { x: number; y: number }[]) => {
    let attempt = 0;

    await expect(async () => {
      const position = points[attempt % points.length];

      attempt += 1;
      await map.click({ button: 'right', position });
      await expect(addToMap).toBeVisible({ timeout: 1000 });
    }).toPass();
  };
  const grid = (columns: number[]) =>
    [480, 300, 400].flatMap((y) => columns.map((x) => ({ x, y })));

  await rightClickOneOf(grid([640, 700, 580]));
  await addToMap.click();

  const dialog = page.getByRole('dialog', { name: 'Add Pin' });

  await dialog.getByLabel('Name').fill(pinName);
  await dialog
    .getByRole('textbox', { name: 'Leave what makes this place special' })
    .fill('Noted by the end-to-end tests.');
  await submit(dialog);

  await expect(pinPopup).toBeVisible();
  await expect(page).toHaveURL(/\/pins\/\d+$/);

  await test.step('right-click with a pin open', async () => {
    await rightClickOneOf(grid([230, 180, 120]));

    await expect(popups).toHaveCount(1);
    await expect(page).toHaveURL(new RegExp(`${mapPath}$`));
  });

  await test.step('open the current position with a popup open', async () => {
    await map.getByRole('img', { name: 'You are here' }).click();

    await expect(page.locator('#current-position')).toBeVisible();
    await expect(popups).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expect(page.locator('#current-position')).toBeHidden();
  });

  await test.step('open a pin with a popup open', async () => {
    await rightClickOneOf(grid([230, 180, 120]));
    await map.getByRole('img', { name: pinName }).first().click();

    await expect(pinPopup).toBeVisible();
    await expect(popups).toHaveCount(1);
  });

  await test.step('search for a place with a pin open', async () => {
    await page
      .getByRole('combobox', { name: 'Search places to add' })
      .fill('Tokyo Tower');
    await page.getByRole('option').first().click();

    await expect(addToMap).toBeVisible();
    await expect(popups).toHaveCount(1);
    await expect(page).toHaveURL(new RegExp(`${mapPath}\\?lat=`));
  });
});

test('adds a place clicked on the map', async ({ page, signIn }) => {
  const mapName = `E2E map ${Date.now()}`;
  const lookupHeld = Promise.withResolvers<void>();

  await page.route('**/*.places.v1.Places/GetPlace', async (route) => {
    await lookupHeld.promise;
    await route.continue();
  });

  await signIn('/en');
  await openNewMap(page, mapName);

  const addToMap = page.getByRole('button', { name: 'Add to this map' });
  const map = page.locator('.gm-style').first();
  const box = await map.boundingBox();

  if (!box) {
    throw new Error('The map takes no room on the page.');
  }

  const points = [1, 2, 3, 4].flatMap((row) =>
    [1, 2, 3, 4].map((column) => ({
      x: (box.width * column) / 5,
      y: (box.height * row) / 5
    }))
  );

  // The map ignores clicks until its first idle, which nothing announces.
  await expect(async () => {
    for (const position of points) {
      const clicked = await map
        .click({ position, timeout: 2000 })
        .then(() => true)
        .catch(() => false);

      if (!clicked) {
        continue;
      }

      const opened = await addToMap
        .waitFor({ state: 'visible', timeout: 2000 })
        .then(() => true)
        .catch(() => false);

      if (opened) {
        return;
      }
    }

    throw new Error('No point of the grid landed on a place.');
  }).toPass({ timeout: 45_000 });

  await test.step('open before the lookup answers', async () => {
    await expect(addToMap).toBeDisabled();
    lookupHeld.resolve();
    await expect(addToMap).toBeEnabled();
  });

  await test.step('add the place', async () => {
    await addToMap.click({ timeout: 15_000 });

    const dialog = page.getByRole('dialog', { name: 'Add Pin' });
    const name = dialog.getByLabel('Name');

    await expect(name).not.toHaveValue('');
    // Google's name for a place can run past the 30 characters a pin allows.
    await name.fill(`E2E place ${Date.now()}`);
    await dialog
      .getByRole('textbox', { name: 'Leave what makes this place special' })
      .fill('Clicked on the map by the end-to-end tests.');
    await submit(dialog);

    await expect(page.getByText('Pin added.')).toBeVisible();
  });
});

test.describe('on a blank map', () => {
  test.use({ realMaps: false });

  for (const close of ['swipe', 'tap outside'] as const) {
    test(`closes a pin's sheet with a ${close}`, async ({
      page,
      request,
      isMobile
    }) => {
      test.skip(!isMobile, 'only a phone shows a pin in a sheet');

      const pins: { id: number; map: { id: number; private: boolean } }[] =
        await (await request.get('/api/v1/guest/pins?recent=true')).json();
      const pin = pins.find((pin) => !pin.map.private);

      test.skip(!pin, 'the API has no pin on a public map');

      const mapPath = `/en/maps/${pin?.map.id}`;

      await page.goto(`${mapPath}?pin=${pin?.id}`);

      const milestone = page.getByRole('button', { name: 'Milestone' });
      const sheet = page.locator('.MuiDrawer-paper').filter({ has: milestone });

      await expect(milestone).toBeVisible();

      if (close === 'tap outside') {
        await page.touchscreen.tap(200, 200);
      } else {
        const box = await sheet.boundingBox();
        const x = (box?.width ?? 0) / 2;
        const y = (box?.y ?? 0) + 8;
        const cdp = await page.context().newCDPSession(page);
        const touch = (
          type: 'touchStart' | 'touchMove' | 'touchEnd',
          dy: number
        ) =>
          cdp.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + dy }]
          });

        await touch('touchStart', 0);
        for (let dy = 25; dy <= 300; dy += 25) {
          await touch('touchMove', dy);
        }
        await touch('touchEnd', 300);
      }

      await expect(milestone).toBeHidden();
      await expect(page).toHaveURL(new RegExp(`${mapPath}$`));
    });
  }
});
