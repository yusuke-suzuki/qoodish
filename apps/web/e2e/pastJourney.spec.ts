import { expect, test } from './fixtures.ts';
import { recordJourney } from './recordedJourney.ts';

test.use({
  geolocation: { latitude: 35.6812, longitude: 139.7671 },
  permissions: ['geolocation']
});

test('chooses the map of a past journey again after clearing it', async ({
  page,
  signIn
}) => {
  await signIn('/en');
  await recordJourney(
    page,
    {
      startedAt: '2026-05-03T01:00:00.000Z',
      finishedAt: '2026-05-03T05:00:00.000Z'
    },
    ['2026-05-03T02:00:00.000Z']
  );

  await page.goto('/en/journeys');

  const dialog = page.getByRole('dialog', { name: 'Record a past journey' });

  // A click before the page hydrates is lost.
  await expect(async () => {
    if (!(await dialog.isVisible())) {
      await page
        .getByRole('button', { name: 'Record a past journey' })
        .click({ timeout: 1000 });
    }

    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass();

  const map = dialog.getByRole('combobox', { name: 'Map' });
  const next = dialog.getByRole('button', { name: 'Next' });

  const chooseMap = async () => {
    await map.fill('E2E map');
    await page.getByRole('option', { name: 'E2E map' }).click();
  };

  await chooseMap();
  await expect(next).toBeEnabled();

  await dialog.getByRole('button', { name: 'Clear search' }).click();
  await expect(next).toBeDisabled();

  await chooseMap();
  await expect(next).toBeEnabled();

  await map.fill('');
  await expect(next).toBeDisabled();
});
