import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { createPrivateMap } from './forms.ts';
import { LOCAL_API_URL } from './localApi.ts';

const BUILD = process.env.SHOTS_BUILD;
const DIR = 'shots';
const PLACE = { latitude: 35.0037, longitude: 135.7709 };

test.use({
  hasTouch: true,
  geolocation: PLACE,
  timezoneId: 'Asia/Tokyo',
  permissions: ['geolocation']
});

async function post(page: Page, path: string, data: object) {
  const cookies = await page.context().cookies();
  const token = cookies.find(({ name }) => name === '__session')?.value;
  const response = await page.request.post(`${LOCAL_API_URL}${path}`, {
    data,
    headers: { Authorization: `Bearer ${token}` }
  });

  expect(response.ok(), `${path} ${response.status()}`).toBe(true);

  return (await response.json()) as { id: number };
}

let bakery = '';

async function recordJourney(page: Page): Promise<string> {
  await createPrivateMap(page, '京都さんぽ');

  const mapPath = new URL(page.url()).pathname.replace('/en', '');
  const journey = await post(page, `/v2${mapPath}/journeys`, {
    started_at: '2026-05-03T01:00:00.000Z',
    finished_at: '2026-05-03T05:00:00.000Z'
  });
  const pin = await post(page, `${mapPath}/pins`, {
    name: '川沿いの喫茶店',
    comment: '窓際の席から川が見える。',
    ...PLACE
  });

  await post(page, `/me/journeys/${journey.id}/checkins`, {
    pin_id: pin.id,
    checked_in_at: '2026-05-03T02:00:00.000Z'
  });

  const walk = await post(page, `${mapPath}/pins`, {
    name: '橋のたもとのパン屋',
    comment: '朝八時から開いている。',
    latitude: 35.0052,
    longitude: 135.7716
  });

  bakery = `${mapPath}/pins/${walk.id}`;
  await post(page, `/me/journeys/${journey.id}/checkins`, {
    pin_id: walk.id,
    checked_in_at: '2026-05-03T03:30:00.000Z'
  });

  return `/ja/journeys/${journey.id}`;
}

const settle = (page: Page) => page.waitForTimeout(2500);

test('edit', async ({ page, signIn }) => {
  await signIn('/en');

  const path = await recordJourney(page);

  await page.goto(path);

  const shoot = async (name: string) => {
    await settle(page);
    await page.screenshot({ path: `${DIR}/${name}.png` });
  };

  await settle(page);
  await page.getByRole('button', { name: '編集', exact: true }).first().click();

  const dialog = page.getByRole('dialog', { name: 'チェックインを編集' });
  const pin = dialog.getByRole('combobox', { name: 'ピンを選択' });

  await settle(page);
  await pin.fill('橋の');
  await shoot('5-typing');
  await dialog.getByRole('button', { name: 'クリア' }).tap();
  await shoot('6-cleared');
  await expect(dialog.getByRole('button', { name: '保存' })).toBeDisabled();

  await page.goto('/ja/journeys');
  await settle(page);
  await shoot('7-journeys');
  await page.getByRole('button', { name: '過去の旅を記録' }).first().click();

  const past = page.getByRole('dialog', { name: '過去の旅を記録' });
  const map = past.getByRole('combobox');
  const next = past.getByRole('button', { name: '次へ' });

  await map.fill('京都');
  await page.getByRole('option').first().click();
  await expect(next).toBeEnabled();
  await map.click();
  await shoot('8-map');
  await past.getByRole('button', { name: 'クリア' }).tap();
  await shoot('9-map-cleared');
  await expect(next).toBeDisabled();
  await map.fill('京都');
  await page.getByRole('option').first().click();
  await expect(next).toBeEnabled();
});
