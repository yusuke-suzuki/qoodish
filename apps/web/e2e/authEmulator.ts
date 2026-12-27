import { expect, type Page } from '@playwright/test';

import {
  AUTH_EMULATOR_API_KEY,
  AUTH_EMULATOR_HOST,
  AUTH_EMULATOR_PROJECT_ID
} from './authEmulatorConfig.ts';

const EMULATOR_URL = `http://${AUTH_EMULATOR_HOST}`;

type OobCode = { email: string; oobCode: string; requestType: string };

export function uniqueEmail(): string {
  return `e2e-${crypto.randomUUID()}@example.com`;
}

export async function signInLinkCode(email: string): Promise<string> {
  let code: OobCode | undefined;

  await expect(async () => {
    const res = await fetch(
      `${EMULATOR_URL}/emulator/v1/projects/${AUTH_EMULATOR_PROJECT_ID}/oobCodes`
    );
    const { oobCodes } = (await res.json()) as { oobCodes: OobCode[] };

    code = oobCodes.findLast(
      (candidate) =>
        candidate.email === email && candidate.requestType === 'EMAIL_SIGNIN'
    );

    expect(
      code,
      `the emulator holds no sign-in link for ${email}`
    ).toBeDefined();
  }).toPass({ timeout: 10000 });

  return (code as OobCode).oobCode;
}

function identityToolkit(method: string): string {
  return `${EMULATOR_URL}/identitytoolkit.googleapis.com/v1/accounts:${method}?key=${AUTH_EMULATOR_API_KEY}`;
}

// A Google account brings its name along. An account made from an email link
// alone has none, and is asked for one before it is registered.
export async function createAccount(email: string, displayName: string) {
  const res = await fetch(identityToolkit('signUp'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email,
      password: crypto.randomUUID(),
      displayName
    })
  });

  expect(
    res.ok,
    `the emulator refused to create ${email}: ${await res.text()}`
  ).toBe(true);
}

export async function sendSignInLink(email: string, continueUrl: string) {
  const res = await fetch(identityToolkit('sendOobCode'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      requestType: 'EMAIL_SIGNIN',
      email,
      continueUrl,
      canHandleCodeInApp: true
    })
  });

  expect(
    res.ok,
    `the emulator refused to send a link: ${await res.text()}`
  ).toBe(true);
}

export function signInLinkPath(path: string, oobCode: string): string {
  const params = new URLSearchParams({
    mode: 'signIn',
    oobCode,
    apiKey: AUTH_EMULATOR_API_KEY
  });

  return `${path}?${params}`;
}

// The page completes the link the way a reader who opened it from their mail
// would: the address it asked for is still in localStorage.
export async function visitSignInLink(page: Page, path: string, email: string) {
  await page.addInitScript((address) => {
    if (window === window.top) {
      window.localStorage.setItem('emailForSignIn', address);
    }
  }, email);

  await page.goto(signInLinkPath(path, await signInLinkCode(email)));
}

export async function openSignInLink(page: Page, path: string, email: string) {
  const registered = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/v1/users'
  );

  await visitSignInLink(page, path, email);

  const registration = await registered;

  expect(
    registration.ok(),
    `registering the account answered ${registration.status()}`
  ).toBe(true);
}
