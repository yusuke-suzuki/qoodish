import type { Page } from '@playwright/test';
import {
  createAccount,
  openSignInLink,
  sendSignInLink,
  uniqueEmail,
  visitSignInLink
} from './authEmulator.ts';
import { expect, test } from './fixtures.ts';

test('signs in with an email link and stays signed in', async ({ page }) => {
  const email = uniqueEmail();

  await createAccount(email, 'E2E Traveller');
  await page.goto('/en');

  const send = page.getByRole('button', { name: 'Send sign-in link' });

  // Hydration resets what was typed into the server-rendered field.
  await expect(async () => {
    await page.getByRole('textbox', { name: 'Email' }).fill(email);
    await expect(send).toBeEnabled({ timeout: 1000 });
  }).toPass();
  await send.click();
  await expect(page.getByText('Sign-in link has been sent')).toBeVisible();

  await openSignInLink(page, '/en', email);

  await expect(page.getByText('Signed in.')).toBeVisible();
  await expectSignedIn(page);

  await page.reload();

  await expectSignedIn(page);
});

test('asks a new email-link user for a name before registering them', async ({
  page,
  baseURL
}) => {
  const email = uniqueEmail();
  const name = `E2E Newcomer ${Date.now()}`;

  await sendSignInLink(email, new URL('/en', baseURL).href);
  await visitSignInLink(page, '/en', email);

  const dialog = page.getByRole('dialog', { name: 'Choose Your Name' });
  const signedIn = page.getByText('Signed in.');

  await expect(dialog).toBeVisible();
  await expect(signedIn).toHaveCount(0);

  await page.goto('/en');

  await expect(dialog).toBeVisible();

  await dialog.getByRole('textbox', { name: 'Name' }).fill(name);
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(dialog).toBeHidden();
  await expect(signedIn).toBeVisible();
  await expectSignedIn(page);

  await page.reload();

  await expectSignedIn(page);
  await expect(dialog).toBeHidden();

  await page.getByRole('link', { name: 'Profile' }).first().click();

  await expect(page.getByText(name).first()).toBeVisible();
});

test('signs out a new email-link user who declines to choose a name', async ({
  page,
  baseURL
}) => {
  const email = uniqueEmail();

  await sendSignInLink(email, new URL('/en', baseURL).href);
  await visitSignInLink(page, '/en', email);

  const dialog = page.getByRole('dialog', { name: 'Choose Your Name' });

  await dialog.getByRole('button', { name: 'Sign Out' }).click();

  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Send sign-in link' })
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Notifications' })).toHaveCount(
    0
  );
});

async function expectSignedIn(page: Page) {
  await expect(page.getByRole('link', { name: 'Notifications' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Send sign-in link' })
  ).toHaveCount(0);
}
