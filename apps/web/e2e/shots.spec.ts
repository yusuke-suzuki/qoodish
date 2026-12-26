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

  return `/ja/journeys/${journey.id}`;
}

async function blockSaves(page: Page, path: string) {
  await page.route(
    (url) => url.pathname === path,
    (route) =>
      route.request().method() === 'POST' ? route.abort() : route.fallback()
  );
}

const settle = (page: Page) => page.waitForTimeout(2500);

test('note', async ({ page, signIn }) => {
  await signIn('/en');

  const path = await recordJourney(page);
  const note = page.getByRole('textbox', {
    name: 'この場所についてのメモを残しましょう。'
  });
  const card = page.locator('.MuiTimelineItem-root');

  const shoot = async (name: string) => {
    await note.blur();
    await card.evaluate((element) =>
      element.scrollIntoView({ block: 'center' })
    );
    await settle(page);
    await page.screenshot({ path: `${DIR}/${BUILD}-note-${name}-full.png` });

    const box = await card.boundingBox();

    if (box) {
      const top = Math.max(0, box.y - 16);

      await page.screenshot({
        path: `${DIR}/${BUILD}-note-${name}.png`,
        clip: {
          x: 0,
          y: top,
          width: page.viewportSize()?.width ?? 412,
          height: box.height + 32
        }
      });
    }

    console.log(BUILD, name, 'field', JSON.stringify(await note.boundingBox()));
  };

  await page.goto(path);
  await expect(note).toBeVisible();
  await settle(page);
  await shoot('1-empty');

  await note.fill('窓際の席で川を眺めながら、ゆっくり朝ごはん。');
  await shoot('2-saved');

  await blockSaves(page, path);
  await note.fill(
    '窓際の席で川を眺めながら、ゆっくり朝ごはん。厚切りのトーストがおいしかった。'
  );
  await page.waitForTimeout(1500);
  await shoot('3-failed');

  await page.reload();
  await expect(note).toBeVisible();
  await settle(page);
  await shoot('4-reopened');
});

test('chapter', async ({ page, signIn }) => {
  await signIn('/en');

  await page.goto(await recordJourney(page));
  await page.getByRole('button', { name: 'チャプターを執筆' }).first().click();
  await expect(page).toHaveURL(/\/ja\/chapters\/\d+\/edit$/);

  const path = new URL(page.url()).pathname;
  const title = page.getByRole('textbox', { name: '旅のタイトル' });

  const shoot = async (name: string) => {
    await title.evaluate((element) =>
      element.scrollIntoView({ block: 'center' })
    );
    await settle(page);
    await page.screenshot({ path: `${DIR}/${BUILD}-chapter-${name}.png` });
  };

  await expect(title).toBeVisible();
  await title.fill('川沿いの朝');
  await shoot('1-saved');

  await blockSaves(page, path);
  await title.fill('川沿いの朝ごはん');
  await page.waitForTimeout(1500);
  await shoot('2-failed');

  await page.goto(path);
  await expect(title).toBeVisible();
  await shoot('3-reopened');
});
