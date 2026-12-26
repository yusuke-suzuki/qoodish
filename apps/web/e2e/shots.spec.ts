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

  const pressClear = async (field: typeof pin) => {
    const box = await field.boundingBox();

    if (box) {
      await page.touchscreen.tap(box.x + box.width - 8, box.y + box.height / 2);
    }

    await page.waitForTimeout(500);
  };

  await settle(page);
  await pin.click();
  await shoot('5-focused');
  await pressClear(pin);
  console.log('after x', JSON.stringify(await pin.inputValue()));
  await shoot('6-empty');
  console.log(
    'save disabled',
    await dialog.getByRole('button', { name: '保存' }).isDisabled()
  );
  await pin.pressSequentially('橋の');
  await shoot('7-typing');
  await pressClear(pin);
  console.log('after x', JSON.stringify(await pin.inputValue()));
  await pin.fill('ない');
  await shoot('8-no-match');
  await pin.press('Enter');
  await page.waitForTimeout(500);
  console.log('after enter', await dialog.isVisible());
  await pin.press('Escape');
  console.log('escape 1', JSON.stringify(await pin.inputValue()));
  await pin.press('Escape');
  console.log('escape 2', JSON.stringify(await pin.inputValue()));
  await pin.fill('ない');
  await dialog.getByLabel('日時').click();
  console.log('blur empty', JSON.stringify(await pin.inputValue()));
  await pin.fill('川沿い');
  await pin.press('ArrowDown');
  await pin.press('Enter');
  console.log('chosen', JSON.stringify(await pin.inputValue()));
  await pin.fill('ない');
  await dialog.getByLabel('日時').click();
  console.log('blur chosen', JSON.stringify(await pin.inputValue()));

  await page.goto('/ja/journeys');
  await settle(page);
  await page.getByRole('button', { name: '過去の旅を記録' }).first().click();

  const past = page.getByRole('dialog', { name: '過去の旅を記録' });
  const map = past.getByRole('combobox');

  await map.fill('京都');
  await page.getByRole('option').first().click();
  await map.click();
  await shoot('9-map');
  await pressClear(map);
  console.log('after x', JSON.stringify(await map.inputValue()));

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(path);
  await settle(page);

  const search = page.getByRole('combobox').first();

  await search.fill('京都');
  await shoot('10-top-bar');
  await search.fill('');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '編集', exact: true }).first().click();
  await settle(page);
  await page.getByRole('combobox', { name: 'ピンを選択' }).click();
  await shoot('11-desktop');
});

test('past without waiting', async ({ page, signIn }) => {
  test.setTimeout(30_000);
  await signIn('/en');
  await recordJourney(page);
  await page.goto('/en/journeys');
  await page.getByRole('button', { name: 'Record a past journey' }).click();
  await page.waitForTimeout(3000);
  console.log(
    'opened without waiting',
    await page.getByRole('dialog', { name: 'Record a past journey' }).count()
  );
});
