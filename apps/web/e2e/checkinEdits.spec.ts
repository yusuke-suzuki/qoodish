import { expect, test } from './fixtures.ts';
import { waitForMap } from './forms.ts';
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
  await waitForMap(page);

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

  const clear = dialog.getByRole('button', { name: 'Clear search' });

  await clear.click();
  await expect(pin).toHaveValue('');
  await expect(pin).toBeFocused();
  await expect(clear).toBeHidden();
  await expect(save).toBeDisabled();

  await pin.fill('E2E');
  await pin.press('Escape');
  await expect(pin).toHaveValue('E2E');
  await pin.press('Escape');
  await expect(pin).toHaveValue('');

  await pin.fill(second);
  await pin.press('Enter');
  await expect(dialog).toBeVisible();
  await pin.press('ArrowDown');
  await pin.press('Enter');
  await expect(save).toBeEnabled();

  await pin.fill('');
  await expect(save).toBeDisabled();

  await pin.fill(second);
  await pin.press('ArrowDown');
  await pin.press('Enter');
  await save.click();

  await expect(dialog).toBeHidden();
  await expect(checkins).toHaveText([second, third, second]);

  await page.reload();
  await expect(checkins).toHaveText([second, third, second]);
});
