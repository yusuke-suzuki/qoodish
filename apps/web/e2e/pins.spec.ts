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

  // The map ignores a click until its first idle, which nothing on the page
  // announces.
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
  await expect(page.getByRole('link', { name: 'Directions' })).toHaveAttribute(
    'href',
    /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=[-\d.]+%2C[-\d.]+$/
  );

  await page.goto(mapPath);

  await expect(
    page.getByRole('link', { name: `${pinName} 1 note` })
  ).toBeVisible();
});
