import { expect, type Page } from '@playwright/test';
import { waitForMap } from './forms.ts';

const NOT_QUIET = /(\\*)"quietSince\\*":null/g;
const STORED_TIMES = /^qoodish\.journey(?:TrailSavedAt|KeptOpenAt)\.v1:/;

// Chromium refuses localStorage to a document fulfilled from a route.
async function reportQuietSince(page: Page, byMs: number) {
  const since = new Date(Date.now() - byMs).toISOString();

  await page.route(
    (url) =>
      url.pathname.startsWith('/en') ||
      url.pathname === '/api/v1/me/journeys/open',
    async (route) => {
      if (route.request().resourceType() !== 'fetch') {
        await route.fallback();
        return;
      }

      const response = await route.fetch();
      const contentType = response.headers()['content-type'] ?? '';

      if (!/text\/|component|json/.test(contentType)) {
        await route.fulfill({ response });
        return;
      }

      const body = (await response.text()).replace(
        NOT_QUIET,
        (_match, slashes: string) =>
          `${slashes}"quietSince${slashes}":${slashes}"${since}${slashes}"`
      );

      // route.fetch hands the body back decoded.
      const {
        'content-encoding': _encoding,
        'content-length': _length,
        ...headers
      } = response.headers();

      await route.fulfill({ response, body, headers });
    }
  );
}

async function ageStoredTimes(page: Page, byMs: number) {
  await page.evaluate(
    ({ pattern, byMs }) => {
      const stored = new RegExp(pattern);

      for (const key of Object.keys(window.localStorage)) {
        const time = Date.parse(window.localStorage.getItem(key) ?? '');

        if (stored.test(key) && Number.isFinite(time)) {
          window.localStorage.setItem(key, new Date(time - byMs).toISOString());
        }
      }
    },
    { pattern: STORED_TIMES.source, byMs }
  );
}

export async function leaveJourneyFor(page: Page, byMs: number) {
  await ageStoredTimes(page, byMs);
  await reportQuietSince(page, byMs);
}

export async function returnToMapLater(
  page: Page,
  mapName: string,
  byMs: number
) {
  await page.goto('/en/journeys');

  let journeyPath: string | undefined;

  await expect
    .poll(async () => {
      journeyPath = await page
        .locator('a[href^="/en/journeys/"]')
        .evaluateAll((links) =>
          links
            .map((link) => link.getAttribute('href') ?? '')
            .find((href) => /^\/en\/journeys\/\d+$/.test(href))
        );

      return journeyPath;
    })
    .toBeDefined();

  await page.goto(journeyPath ?? '/en/journeys');
  await waitForMap(page);
  await leaveJourneyFor(page, byMs);

  const link = page.getByRole('link', { name: mapName });

  await expect(link).toBeVisible();

  const mapPath = (await link.getAttribute('href')) ?? '';
  const fetched = page.waitForRequest(
    (request) =>
      request.resourceType() === 'fetch' &&
      new URL(request.url()).pathname.startsWith(mapPath)
  );

  await link.click();
  await fetched;
}
