import { expect, test } from './fixtures.ts';
import { recordJourney } from './recordedJourney.ts';

test.use({
  geolocation: { latitude: 35.6812, longitude: 139.7671 },
  permissions: ['geolocation']
});

const PERIOD = {
  startedAt: '2026-05-03T01:00:00.000Z',
  finishedAt: '2026-05-03T05:00:00.000Z'
};

test('edits the pin and the time of a check-in added by hand', async ({
  page,
  signIn
}) => {
  await signIn('/en');

  const { journeyPath, pinNames } = await recordJourney(page, PERIOD, [
    '2026-05-03T02:00:00.000Z',
    '2026-05-03T03:00:00.000Z',
    '2026-05-03T04:00:00.000Z'
  ]);
  const [first, second, third] = pinNames;

  await page.goto(journeyPath);

  const checkins = page.getByRole('heading', { name: /^E2E pin/ });

  await expect(checkins).toHaveText([first, second, third]);

  await page.getByRole('button', { name: 'Edit', exact: true }).first().click();

  const dialog = page.getByRole('dialog', { name: 'Edit check-in' });
  const time = dialog.getByLabel('Date and time');
  const save = dialog.getByRole('button', { name: 'Save' });

  await time.fill('2026-05-02T00:00');
  await expect(save).toBeDisabled();

  await time.fill((await time.getAttribute('max')) ?? '');

  const pin = dialog.getByRole('combobox', { name: 'Select a pin' });

  await pin.fill('');
  await expect(save).toBeDisabled();

  await pin.fill(second);
  await pin.press('Enter');
  await expect(dialog).toBeVisible();
  await save.click();

  await expect(dialog).toBeHidden();
  await expect(checkins).toHaveText([second, third, second]);

  await page.reload();
  await expect(checkins).toHaveText([second, third, second]);
});
