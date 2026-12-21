import { expect, test } from './fixtures.ts';
import { createPrivateMap, shown, submit } from './forms.ts';

// Choosing a map's position starts from where the device is.
test.use({
  geolocation: { latitude: 35.6812, longitude: 139.7671 },
  permissions: ['geolocation']
});

test('creates a private map', async ({ page, signIn }) => {
  const name = `E2E map ${Date.now()}`;

  await signIn('/en');
  await createPrivateMap(page, name);

  await expect(shown(page, name)).toBeVisible();

  const response = await page.reload();

  expect(response?.status()).toBe(200);
  await expect(shown(page, name)).toBeVisible();
});

test('edits and deletes a map', async ({ page, signIn, isMobile }) => {
  test.skip(isMobile, 'a phone opens the map sheet only by a swipe');

  const name = `E2E map ${Date.now()}`;
  const renamed = `${name} renamed`;

  await signIn('/en');
  await createPrivateMap(page, name);

  await page.getByRole('button', { name: 'More' }).first().click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();

  const edit = page.getByRole('dialog', { name: 'Edit Map' });

  await edit.getByLabel('Map name').fill(renamed);
  await submit(edit);

  await expect(page.getByText('Map updated.')).toBeVisible();

  const mapPath = new URL(page.url()).pathname;

  await page.reload();
  await expect(shown(page, renamed)).toBeVisible();

  await page.getByRole('button', { name: 'More' }).first().click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page
    .getByRole('dialog', { name: 'Delete this map?' })
    .getByRole('button', { name: 'Delete' })
    .click();

  await expect(page.getByText('Map deleted.')).toBeVisible();

  const response = await page.goto(mapPath);

  expect(response?.status()).toBe(404);
  await expect(page.getByText('Page Not Found')).toBeVisible();
});
