import { expect, test } from './fixtures.ts';
import { createPrivateMap, submit } from './forms.ts';

test.use({
  geolocation: { latitude: 35.6812, longitude: 139.7671 },
  permissions: ['geolocation']
});

const PHONE = { width: 390, height: 844 };

test('captures the Directions button', async ({ page, signIn, isMobile }) => {
  test.setTimeout(180000);
  test.skip(isMobile, 'the phone shots resize the desktop page');

  await signIn('/en');
  await createPrivateMap(page, 'Tokyo walks');

  const mapPath = new URL(page.url()).pathname;
  const addToMap = page.getByRole('button', { name: 'Add to this map' });
  const map = page.locator('.gm-style').first();

  await expect(async () => {
    await map.click({ button: 'right' });
    await expect(addToMap).toBeVisible({ timeout: 1000 });
  }).toPass();
  await addToMap.click();

  const dialog = page.getByRole('dialog', { name: 'Add Pin' });

  await dialog.getByLabel('Name').fill('Tokyo Station');
  await dialog
    .getByRole('textbox', { name: 'Leave what makes this place special' })
    .fill('The red brick building is worth the detour.');
  await submit(dialog);
  await expect(page).toHaveURL(/\/pins\/\d+$/);

  const pinId = new URL(page.url()).pathname.split('/').at(-1);
  const pinPath = (lang: string) =>
    `${mapPath.replace('/en/', `/${lang}/`)}/pins/${pinId}`;
  const onMapPath = (lang: string) =>
    `${mapPath.replace('/en/', `/${lang}/`)}?pin=${pinId}`;
  const label = { en: 'Directions', ja: '経路' } as const;

  const capture = async (path: string, lang: 'en' | 'ja', file: string) => {
    await page.goto(path);
    await expect(
      page.getByRole('link', { name: label[lang] }).filter({ visible: true })
    ).toBeVisible();
    await page
      .waitForFunction(
        () =>
          [...document.images]
            .filter((image) => image.offsetParent !== null)
            .every((image) => image.complete),
        undefined,
        { timeout: 10000 }
      )
      .catch(() => undefined);
    await page.waitForTimeout(2000);
    await page.screenshot({ path: `screenshots/${file}.png` });
  };

  await capture(pinPath('ja'), 'ja', 'pin-page-ja');
  await capture(pinPath('en'), 'en', 'pin-page-en');
  await capture(onMapPath('ja'), 'ja', 'map-popup-ja');

  await page.setViewportSize(PHONE);
  await capture(pinPath('ja'), 'ja', 'pin-page-ja-phone');
  await capture(onMapPath('ja'), 'ja', 'map-sheet-ja-phone');
});
