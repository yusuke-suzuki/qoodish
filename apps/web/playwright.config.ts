import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import {
  AUTH_EMULATOR_HOST,
  AUTH_EMULATOR_PROJECT_ID
} from './e2e/authEmulatorConfig.ts';
import { LOCAL_API_URL } from './e2e/localApi.ts';

// A deployment is shared by every branch, so a run driving one can answer for
// a commit nobody put up for review. Serving the build here is what ties the
// answer to the commit under test.
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:8787';

// Playwright stops the workers without letting them leave the dev registry,
// where the app would then find an API that is gone. Each run registers its
// own, and the test workers inherit the run's from this environment.
process.env.E2E_DEV_REGISTRY_PATH ||= mkdtempSync(
  path.join(tmpdir(), 'qoodish-e2e-registry-')
);

const devRegistry = {
  CLOUDFLARE_DEV_REGISTRY_PATH: process.env.E2E_DEV_REGISTRY_PATH
};

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? 'github' : 'list',
  timeout: 60000,
  expect: { timeout: 15000 },
  use: {
    baseURL,
    serviceWorkers: 'block',
    // Nothing collects these from a CI run: it reports through its log. They
    // must not become artifacts either — a trace records every request the
    // page made, Maps API key included, and this repository is public.
    trace: process.env.CI ? 'off' : 'retain-on-failure',
    screenshot: process.env.CI ? 'off' : 'only-on-failure'
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        {
          command: `pnpm exec firebase emulators:start --only auth --project ${AUTH_EMULATOR_PROJECT_ID}`,
          url: `http://${AUTH_EMULATOR_HOST}/`,
          timeout: 180000,
          reuseExistingServer: !process.env.CI
        },
        {
          // cf dev starts Vite in a session of its own, which survives the
          // stop Playwright sends and keeps its output open, so the run never
          // ends. Starting that Vite directly lets Playwright stop it.
          command: 'pnpm --filter qoodish-api exec vite dev --mode e2e',
          env: {
            ...devRegistry,
            FIREBASE_AUTH_EMULATOR_HOST: AUTH_EMULATOR_HOST,
            GCLOUD_PROJECT: AUTH_EMULATOR_PROJECT_ID
          },
          url: `${LOCAL_API_URL}/healthcheck`,
          timeout: 180000,
          reuseExistingServer: !process.env.CI
        },
        {
          command: 'pnpm preview',
          env: devRegistry,
          url: baseURL,
          timeout: 180000,
          reuseExistingServer: !process.env.CI
        }
      ],
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] }
    },
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'] }
    }
  ]
});
