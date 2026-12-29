import { expect, test } from './fixtures.ts';
import { waitForMap } from './forms.ts';
import { recordJourney } from './recordedJourney.ts';

test.use({
  geolocation: { latitude: 35.6812, longitude: 139.7671 },
  permissions: ['geolocation'],
  timezoneId: 'UTC'
});

test('corrects the end of a journey ended the next morning', async ({
  page,
  signIn
}) => {
  await signIn('/en');

  const { journeyPath } = await recordJourney(
    page,
    {
      startedAt: '2026-05-03T01:00:20.000Z',
      finishedAt: '2026-05-04T00:00:00.000Z'
    },
    ['2026-05-03T02:00:30.000Z']
  );

  await page.goto(journeyPath);
  await waitForMap(page);
  await page.getByRole('main').getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();

  const dialog = page.getByRole('dialog', { name: 'Edit the journey' });
  const start = dialog.getByLabel('Start');
  const end = dialog.getByLabel('End');
  const save = dialog.getByRole('button', { name: 'Save' });

  await expect(start).toHaveValue('2026-05-03T01:00');
  await expect(end).toHaveValue('2026-05-04T00:00');

  await end.fill('2026-05-03T01:59');
  await expect(save).toBeDisabled();
  await start.fill('2026-05-03T02:01');
  await end.fill('2026-05-03T02:00');
  await expect(save).toBeDisabled();

  await start.fill('2026-05-03T01:30');
  await save.click();
  await expect(dialog).toBeHidden();

  const period = page.getByText(/May 3, 01:30.* – May 3, 02:00/);

  await expect(period).toBeVisible();
  await page.reload();
  await expect(period).toBeVisible();
});
