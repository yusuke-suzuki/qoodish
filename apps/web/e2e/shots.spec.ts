import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { createPrivateMap } from './forms.ts';
import { LOCAL_API_URL } from './localApi.ts';

const BUILD = process.env.SHOTS_BUILD;
const DIR = 'shots';
const PLACE = { latitude: 35.0037, longitude: 135.7709 };

test.use({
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
  await page.goto(await recordJourney(page));

  const cards = page.locator('.MuiTimelineItem-root');
  const shoot = async (name: string) => {
    await settle(page);
    await page.screenshot({ path: `${DIR}/${name}.png` });
  };
  const center = () =>
    cards
      .first()
      .evaluate((element) => element.scrollIntoView({ block: 'start' }));

  await expect(cards.first()).toBeVisible();
  await settle(page);
  await center();
  await shoot('1-list');

  await page.getByRole('button', { name: '編集', exact: true }).first().click();

  const dialog = page.getByRole('dialog', { name: 'チェックインを編集' });

  await shoot('2-dialog');
  await dialog.getByRole('combobox', { name: 'ピンを選択' }).click();
  await shoot('3-pins');
  await page.getByRole('option', { name: '橋のたもとのパン屋' }).click();
  await dialog.getByLabel('日時').fill('2026-05-03T13:15');
  await shoot('4-changed');
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(dialog).toBeHidden();
  await center();
  await shoot('5-saved');

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: '編集', exact: true }).last().click();
  await shoot('6-desktop');

  const cookies = await page.context().cookies();
  const token = cookies.find(({ name }) => name === '__session')?.value;

  for (const path of [bakery, bakery.replace(/^.*(?=\/pins)/, '')]) {
    const response = await page.request.delete(`${LOCAL_API_URL}${path}`, {
      headers: { Authorization: `Bearer ${token}` }
    });

    console.log('delete', path, response.status());
  }

  await page.setViewportSize({ width: 412, height: 839 });
  await page.reload();
  await settle(page);
  await page.getByRole('button', { name: '編集', exact: true }).last().click();
  await shoot('7-pin-deleted');
});
