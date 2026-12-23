import { expect, test } from './fixtures.ts';
import { createPrivateMap } from './forms.ts';

// A journey records where the device is, from the moment it starts.
test.use({
  geolocation: { latitude: 35.6812, longitude: 139.7671 },
  permissions: ['geolocation']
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
