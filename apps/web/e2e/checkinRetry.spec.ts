import { expect, test } from './fixtures.ts';
import { waitForMap } from './forms.ts';
import { recordJourney } from './recordedJourney.ts';

test.use({
  geolocation: { latitude: 35.6812, longitude: 139.7671 },
  permissions: ['geolocation']
});

test('records the time chosen after an answer was lost', async ({
  page,
  signIn
}) => {
  await signIn('/en');

  const { journeyPath, pinNames } = await recordJourney(
    page,
    {
      startedAt: '2026-05-03T01:00:00.000Z',
      finishedAt: '2026-05-03T05:00:00.000Z'
    },
    ['2026-05-03T02:00:00.000Z', '2026-05-03T03:00:00.000Z']
  );
  const [first, second] = pinNames;

  await page.goto(journeyPath);
  await waitForMap(page);

  const chooseFirstPin = async () => {
    await page.getByRole('button', { name: 'Add a check-in' }).click();
    await page
      .getByRole('dialog', { name: 'Select a pin' })
      .getByRole('button', { name: first })
      .click();
  };

  await chooseFirstPin();

  const dialog = page.getByRole('dialog', { name: 'Add a check-in' });
  const time = dialog.getByLabel('Date and time');
  const add = dialog.getByRole('button', { name: 'Add' });
  let lost = false;

  await page.route(
    (url) => url.pathname === journeyPath,
    async (route) => {
      if (lost || route.request().method() !== 'POST') {
        await route.fallback();
        return;
      }

      lost = true;
      await route.fetch();
      await route.abort();
    }
  );

  await add.click();
  await expect(page.getByText('An error occurred.')).toBeVisible();

  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await chooseFirstPin();
  await time.fill((await time.getAttribute('min')) ?? '');
  await add.click();
  await expect(dialog).toBeHidden();

  const checkins = page.getByRole('heading', { name: /^E2E pin/ });

  await expect(checkins).toHaveText([first, first, second]);
  await expect(async () => {
    await page.reload();
    await expect(checkins).toHaveText([first, first, second], {
      timeout: 5_000
    });
  }).toPass();
});
