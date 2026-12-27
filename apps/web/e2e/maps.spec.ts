import { expect, test } from './fixtures.ts';
import { createPrivateMap, shown, submit, waitForMap } from './forms.ts';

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

  await page.reload();

  await expect(shown(page, name)).toBeVisible();
});

test('edits and deletes a map', async ({ page, signIn, isMobile }) => {
  const name = `E2E map ${Date.now()}`;
  const renamed = `${name} renamed`;

  const openMapMenu = async () => {
    await waitForMap(page);

    if (isMobile) {
      await page.getByRole('button', { name: 'Show map details' }).tap();
    }

    await page.getByRole('button', { name: 'More' }).first().click();
  };

  await signIn('/en');
  await createPrivateMap(page, name);

  await openMapMenu();
  await page.getByRole('menuitem', { name: 'Edit' }).click();

  const edit = page.getByRole('dialog', { name: 'Edit Map' });

  await edit.getByLabel('Map name').fill(renamed);
  await submit(edit);

  await expect(page.getByText('Map updated.')).toBeVisible();

  const mapPath = new URL(page.url()).pathname;

  await page.reload();
  await expect(shown(page, renamed)).toBeVisible();

  await openMapMenu();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page
    .getByRole('dialog', { name: 'Delete this map?' })
    .getByRole('button', { name: 'Delete' })
    .click();

  await expect(page.getByText('Map deleted.')).toBeVisible();

  // A signed-in page streams, so it commits to 200 before the map is looked up.
  await page.goto(mapPath);
  await expect(page.getByText('Page Not Found')).toBeVisible();
});
