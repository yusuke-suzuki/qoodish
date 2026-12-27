import { readdirSync } from 'node:fs';
import { test as base, expect } from '@playwright/test';
import {
  createAccount,
  openSignInLink,
  sendSignInLink,
  uniqueEmail
} from './authEmulator.ts';
import { installBlankMaps } from './blankMaps.ts';

const ERROR_REPORT_PATH = '/api/errors';

const GOOGLE_MAPS_HOST = 'maps.googleapis.com';
const STATIC_MAPS_PATH = '/maps/api/staticmap';

const TERMS_ACKNOWLEDGED_KEY = 'qoodish.termsRevisionAcknowledged.v1';

const newestTermsRevision =
  readdirSync(new URL('../src/content/legal/terms/', import.meta.url))
    .map((file) => file.split('.')[0])
    .sort()
    .at(-1) ?? '';

// Each call signs the page in as an account nobody else has used, so tests
// that write never see one another's records.
type SignIn = (path?: string) => Promise<{ email: string }>;

export const test = base.extend<{
  realMaps: boolean;
  blankMaps: undefined;
  termsRevisionAcknowledged: undefined;
  pageErrors: string[];
  errorReports: string[];
  signIn: SignIn;
}>({
  realMaps: [false, { option: true }],
  // Google bills every map a page creates and every static map it shows.
  blankMaps: [
    async ({ context, realMaps }, use) => {
      if (!realMaps) {
        await context.addInitScript(installBlankMaps);
      }

      await context.route(
        ({ hostname, pathname }) =>
          hostname === GOOGLE_MAPS_HOST &&
          (!realMaps || pathname === STATIC_MAPS_PATH),
        (route) => route.abort()
      );

      await use(undefined);
    },
    { auto: true }
  ],
  // Until a revision of the Terms takes effect, a signed-in page announces it
  // in a snackbar that stays until dismissed, over whatever a test clicks.
  termsRevisionAcknowledged: [
    async ({ page }, use) => {
      await page.addInitScript(
        ([key, effectiveOn]) => {
          if (window === window.top) {
            window.localStorage.setItem(key, effectiveOn);
          }
        },
        [TERMS_ACKNOWLEDGED_KEY, newestTermsRevision]
      );

      await use(undefined);
    },
    { auto: true }
  ],
  signIn: async ({ page, baseURL }, use) => {
    test.skip(
      Boolean(process.env.E2E_BASE_URL),
      'signing in needs the local Auth emulator'
    );

    await use(async (path = '/en') => {
      const email = uniqueEmail();

      await createAccount(email, 'E2E Traveller');
      await sendSignInLink(email, new URL(path, baseURL).href);
      await openSignInLink(page, path, email);

      return { email };
    });
  },
  // The outage this suite exists for threw during the first render and left an
  // error page behind, which a check for the page shell would have passed.
  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];

      page.on('pageerror', (error) => errors.push(error.message));

      await use(errors);

      expect(errors, 'the page threw while loading').toEqual([]);
    },
    { auto: true }
  ],
  // A Server Component that throws inside a Suspense boundary still answers
  // 200 and lands in error.tsx, so neither the status nor pageerror sees it.
  errorReports: [
    async ({ page }, use) => {
      const reports: string[] = [];

      page.on('request', (request) => {
        if (
          request.method() === 'POST' &&
          new URL(request.url()).pathname === ERROR_REPORT_PATH
        ) {
          reports.push(request.postData() ?? '');
        }
      });

      await use(reports);

      await expect(
        page.locator('.MuiAlert-standardError'),
        'the page rendered an error boundary'
      ).toHaveCount(0);

      expect(
        reports,
        `the page reported an error to ${ERROR_REPORT_PATH}`
      ).toEqual([]);
    },
    { auto: true }
  ]
});

export { expect };
