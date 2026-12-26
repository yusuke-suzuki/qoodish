import { firefox, type Locator, type Page } from '@playwright/test';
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
    name: '橋のたもとの小さなパン屋とコーヒー豆の量り売り',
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


function datedPhoto(jpeg: Buffer, dateTime: string) {
  const tiff = Buffer.alloc(64);

  tiff.write('II', 0);
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x8769, 10);
  tiff.writeUInt16LE(4, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt32LE(26, 18);
  tiff.writeUInt16LE(1, 26);
  tiff.writeUInt16LE(0x9003, 28);
  tiff.writeUInt16LE(2, 30);
  tiff.writeUInt32LE(20, 32);
  tiff.writeUInt32LE(44, 36);
  tiff.write(`${dateTime}\0`, 44);

  const body = Buffer.concat([Buffer.from('Exif\0\0'), tiff]);
  const head = Buffer.alloc(4);

  head.writeUInt16BE(0xffe1, 0);
  head.writeUInt16BE(body.length + 2, 2);

  return Buffer.concat([jpeg.subarray(0, 2), head, body, jpeg.subarray(2)]);
}

async function measure(label: string, button: Locator) {
  console.log(
    'measure',
    label,
    'button',
    JSON.stringify(await button.boundingBox()),
    'icon',
    JSON.stringify(await button.locator('svg').boundingBox())
  );
}

test('edit', async ({ page, context, signIn }) => {
  test.setTimeout(150_000);
  await signIn('/en');

  const path = await recordJourney(page);
  const shoot = async (name: string) => {
    await settle(page);
    await page.screenshot({ path: `${DIR}/${name}.png` });
  };

  await page.goto(path);
  await settle(page);
  await page.getByRole('button', { name: '検索', exact: true }).first().click();

  const search = page.getByRole('dialog').getByRole('textbox');

  await search.fill('川沿い');
  await shoot('1-search');

  const clearName = '検索キーワードをクリア';

  await measure('search', page.getByRole('button', { name: clearName }));
  await page.goto(path);
  await settle(page);
  await page.getByRole('button', { name: '編集', exact: true }).first().click();

  const dialog = page.getByRole('dialog', { name: 'チェックインを編集' });
  const pin = dialog.getByRole('combobox', { name: 'ピンを選択' });
  const clear = dialog.getByRole('button', { name: clearName });

  await shoot('2-pin');
  await measure('pin', clear);
  await measure('arrow', dialog.locator('.MuiAutocomplete-popupIndicator'));
  console.log('measure field', JSON.stringify(await pin.boundingBox()));
  await pin.click();
  await shoot('3-pin-focused');
  await clear.tap();
  console.log(
    'after x',
    JSON.stringify(await pin.inputValue()),
    await pin.evaluate((element) => element === document.activeElement),
    await dialog.getByRole('button', { name: '保存' }).isDisabled()
  );
  await shoot('4-pin-empty');
  await pin.pressSequentially('橋の');
  await shoot('5-pin-typing');
  await clear.tap();
  console.log('after x', JSON.stringify(await pin.inputValue()));
  await pin.fill('ない');
  await pin.press('Escape');
  console.log('escape 1', JSON.stringify(await pin.inputValue()));
  await pin.press('Escape');
  console.log('escape 2', JSON.stringify(await pin.inputValue()));
  await pin.fill('ない');
  await pin.press('Tab');
  console.log(
    'after tab',
    JSON.stringify(await pin.inputValue()),
    await page.evaluate(() => document.activeElement?.tagName)
  );

  const state = await context.storageState({ indexedDB: true });
  const jpeg = await page.screenshot({ type: 'jpeg' });

  await page.goto('/ja/journeys');
  await settle(page);
  await page.getByRole('button', { name: '過去の旅を記録' }).first().click();

  const past = page.getByRole('dialog', { name: '過去の旅を記録' });
  const map = past.getByRole('combobox');

  await map.fill('京都');
  await page.getByRole('option').first().click();
  await shoot('6-map');
  await measure('map', past.getByRole('button', { name: clearName }));
  await past.getByRole('button', { name: '次へ' }).click();
  await past.locator('input[type=file]').setInputFiles([
    {
      name: 'a.jpg',
      mimeType: 'image/jpeg',
      buffer: datedPhoto(jpeg, '2026:05:03 10:00:00')
    },
    {
      name: 'b.jpg',
      mimeType: 'image/jpeg',
      buffer: datedPhoto(jpeg, '2026:05:03 14:00:00')
    }
  ]);

  const drafts = past.getByRole('combobox', { name: 'ピンを選択' });

  await expect(drafts).toHaveCount(2);
  await settle(page);

  await drafts.first().fill('橋の');
  await page.getByRole('option').first().click();
  await page.setViewportSize({ width: 360, height: 800 });
  await drafts.first().scrollIntoViewIfNeeded();
  await shoot('7-drafts-360');
  await measure(
    'draft',
    past.getByRole('button', { name: clearName }).first()
  );
  console.log('measure draft field', JSON.stringify(await drafts.first().boundingBox()));

  const other = await firefox.launch();
  const otherPage = await (
    await other.newContext({
      storageState: state,
      viewport: { width: 412, height: 839 },
      timezoneId: 'Asia/Tokyo',
      baseURL: new URL(page.url()).origin
    })
  ).newPage();

  await otherPage.goto(path);
  await otherPage.waitForTimeout(4000);
  await otherPage
    .getByRole('button', { name: '編集', exact: true })
    .first()
    .click();
  await otherPage.waitForTimeout(1500);
  await measure('firefox', otherPage.getByRole('button', { name: clearName }));
  await otherPage.screenshot({ path: `${DIR}/8-firefox.png` });
  await otherPage.getByRole('button', { name: clearName }).click();
  console.log(
    'after x firefox',
    JSON.stringify(
      await otherPage.getByRole('combobox', { name: 'ピンを選択' }).inputValue()
    )
  );
  await other.close();
});
