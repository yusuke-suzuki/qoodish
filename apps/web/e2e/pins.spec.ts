import { expect, test } from './fixtures.ts';
import { createPrivateMap, shown, submit } from './forms.ts';

// Choosing a map's position starts from where the device is.
test.use({
  geolocation: { latitude: 35.6812, longitude: 139.7671 },
  permissions: ['geolocation']
});

test('adds a pin with a note to a map', async ({ page, signIn, isMobile }) => {
  test.skip(isMobile, 'a phone has no right-click to drop a pin with');

  const mapName = `E2E map ${Date.now()}`;
  const pinName = `E2E pin ${Date.now()}`;
  const note = 'Noted by the end-to-end tests.';

  await signIn('/en');
  await createPrivateMap(page, mapName);

  const mapPath = new URL(page.url()).pathname;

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
  await createPrivateMap(page, `E2E map ${Date.now()}`);

  const mapPath = new URL(page.url()).pathname;
  const map = page.locator('.gm-style').first();
  const popups = page.locator('.gm-style [role="dialog"]');
  const addToMap = popups.getByRole('button', { name: 'Add to this map' });
  const pinPopup = popups.and(
    page.getByRole('dialog', { name: pinName, exact: true })
  );

  await page.waitForTimeout(6000);
  for (const [x, y] of [[250, 420], [250, 435], [250, 450], [250, 465], [428, 328], [640, 480], [640, 495], [640, 510]]) {
    await map.click({ button: 'right', position: { x, y } });
    await page.waitForTimeout(900);
    console.log('DIAG', x, y, await page.evaluate(() => ({
      gm: [...document.querySelectorAll('.gm-style')].map((e) => [e.querySelectorAll('.gm-style').length, e.querySelectorAll('[role=dialog]').length]),
      dialogs: [...document.querySelectorAll('[role=dialog]')].map((e) => [e.getAttribute('aria-label'), Boolean(e.closest('.gm-style'))])
    })).then(JSON.stringify));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }

  const rightClick = async (x: number, y: number) => {
    let row = 0;

    // The map ignores clicks until its first idle, which nothing announces,
    // and a place's icon may lie under any one point.
    await expect(async () => {
      row = (row + 1) % 4;
      await map.click({ button: 'right', position: { x, y: y + row * 15 } });
      await expect(addToMap).toBeVisible({ timeout: 1000 });
    }).toPass();
  };

  await rightClick(250, 420);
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
    await rightClick(640, 480);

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
    await rightClick(640, 480);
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
  await createPrivateMap(page, mapName);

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
