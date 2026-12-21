import type { APIRequestContext, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const LOCALES = ['ja', 'en'] as const;

const PUBLIC_PATHS = [
  '',
  '/discover',
  '/notes',
  '/chapters',
  '/terms',
  '/privacy'
];

const MISSING_PATHS = [
  '/maps/0',
  '/maps/0/pins/0',
  '/pins/0',
  '/users/0',
  '/chapters/0',
  '/notes/0',
  '/terms/archive/1900-01-01'
];

type GuestMap = { id: number; private: boolean };

type GuestPin = {
  id: number;
  map: GuestMap;
  notes: { author: { id: number } }[];
};

type GuestChapter = { id: number };

async function fetchGuestList<T>(
  request: APIRequestContext,
  path: string,
  what: string
): Promise<T[]> {
  const res = await request.get(path);
  const body = await res.text();

  expect(
    res.ok(),
    `${what} answered ${res.status()}: ${body.slice(0, 300)}`
  ).toBe(true);

  return JSON.parse(body) as T[];
}

async function firstMapId(request: APIRequestContext): Promise<string> {
  const configured = process.env.E2E_MAP_ID;

  if (configured) {
    return configured;
  }

  // Asking without a filter is not an option: the API reads a missing search
  // term as an invalid parameter rather than as no filter at all.
  const maps = await fetchGuestList<GuestMap>(
    request,
    '/api/v1/guest/maps?active=true',
    'guest map search'
  );

  // The listing carries private maps too, and their detail page answers 404 to
  // a reader who is not signed in.
  const publicMaps = maps.filter((map) => !map.private);

  expect(
    publicMaps.length,
    'the API needs at least one public map to smoke test'
  ).toBeGreaterThan(0);

  return String(publicMaps[0].id);
}

async function firstPublicPin(request: APIRequestContext): Promise<GuestPin> {
  const pins = await fetchGuestList<GuestPin>(
    request,
    '/api/v1/guest/pins?recent=true',
    'guest recent pins'
  );

  const publicPins = pins.filter((pin) => !pin.map.private);

  expect(
    publicPins.length,
    'the API needs at least one pin on a public map to smoke test'
  ).toBeGreaterThan(0);

  return publicPins[0];
}

async function firstNoteWriter(request: APIRequestContext): Promise<number> {
  const pins = await fetchGuestList<GuestPin>(
    request,
    '/api/v1/guest/pins?recent=true',
    'guest recent pins'
  );

  const writer = pins
    .filter((pin) => !pin.map.private)
    .flatMap((pin) => pin.notes)[0]?.author;

  expect(
    writer,
    'the API needs at least one note on a public map to smoke test'
  ).toBeDefined();

  return writer.id;
}

// A payload that fails to parse is the failure this guards: the script
// carries author-written text, and an unescaped `<` would close it early.
async function structuredDataTypes(page: Page): Promise<string[]> {
  const payloads = await page
    .locator('script[type="application/ld+json"]')
    .allTextContents();

  return payloads.flatMap((payload) => {
    const data = JSON.parse(payload);
    const graph = data['@graph'] as { '@type': string }[] | undefined;

    return graph ? graph.map((node) => node['@type']) : [data['@type']];
  });
}

async function firstChapterId(
  request: APIRequestContext
): Promise<string | null> {
  const chapters = await fetchGuestList<GuestChapter>(
    request,
    '/api/v1/guest/chapters',
    'guest chapters'
  );

  return chapters.length > 0 ? String(chapters[0].id) : null;
}

for (const lang of LOCALES) {
  for (const path of PUBLIC_PATHS) {
    const route = `/${lang}${path}`;

    test(`boots ${route}`, async ({ page }) => {
      const response = await page.goto(route);

      expect(response?.status(), `${route} answered with an error`).toBe(200);
      await expect(page.locator('body')).not.toBeEmpty();
    });
  }
}

for (const path of MISSING_PATHS) {
  const route = `/en${path}`;

  test(`answers ${route} with 404`, async ({ page }) => {
    const response = await page.goto(route);

    expect(response?.status(), `${route} answered as if it existed`).toBe(404);
    await expect(page.getByText('Page Not Found')).toBeVisible();
  });
}

test('answers the health check', async ({ request }) => {
  const res = await request.get('/api/health');

  expect(res.status(), '/api/health answered with an error').toBe(200);

  const body = (await res.json()) as { status: string; sha: string };

  expect(body.status).toBe('ok');
  expect(body.sha).not.toHaveLength(0);
});

test('serves the service worker', async ({ request }) => {
  const res = await request.get('/sw.js');

  expect(res.status(), '/sw.js was not served').toBe(200);
  expect(res.headers()['content-type']).toContain('javascript');
  expect(await res.text()).toContain('/_next/static/');
});

for (const lang of LOCALES) {
  test(`boots the map detail page in ${lang}`, async ({ page, request }) => {
    const mapId = await firstMapId(request);
    const route = `/${lang}/maps/${mapId}`;

    const response = await page.goto(route);

    expect(response?.status(), `${route} answered with an error`).toBe(200);

    // Google injects this class once the Map constructor has run, so it stands
    // for the chain the outage broke: rendered, hydrated, effects ran, Maps
    // script loaded.
    await expect(page.locator('.gm-style').first()).toBeVisible({
      timeout: 30000
    });

    const types = await structuredDataTypes(page);

    expect(types, `${route} published no structured data`).toContain(
      'CollectionPage'
    );
  });

  test(`boots the pin detail page in ${lang}`, async ({ page, request }) => {
    const pin = await firstPublicPin(request);
    const route = `/${lang}/pins/${pin.id}`;

    const response = await page.goto(route);

    expect(response?.status(), `${route} answered with an error`).toBe(200);
    await expect(page.locator('body')).not.toBeEmpty();

    const types = await structuredDataTypes(page);

    expect(types, `${route} published no structured data`).toEqual(
      expect.arrayContaining(['Organization', 'WebSite', 'Article'])
    );
  });

  test(`boots the profile page in ${lang}`, async ({ page, request }) => {
    const route = `/${lang}/users/${await firstNoteWriter(request)}`;

    const response = await page.goto(route);

    expect(response?.status(), `${route} answered with an error`).toBe(200);
    await expect(page.locator('body')).not.toBeEmpty();

    // Profiles are deliberately not indexed, so the page says nothing about
    // the person beyond the chrome every page carries.
    const types = await structuredDataTypes(page);

    expect(types, `${route} described the person`).toEqual([
      'Organization',
      'WebSite'
    ]);
  });

  test(`boots the chapter detail page in ${lang}`, async ({
    page,
    request
  }) => {
    const chapterId = await firstChapterId(request);

    test.skip(chapterId === null, 'the API has no published chapter yet');

    const route = `/${lang}/chapters/${chapterId}`;

    const response = await page.goto(route);

    expect(response?.status(), `${route} answered with an error`).toBe(200);
    await expect(page.locator('body')).not.toBeEmpty();
  });
}
