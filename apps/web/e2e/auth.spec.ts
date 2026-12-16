import type { Page } from '@playwright/test';
import { createAccount, openSignInLink, uniqueEmail } from './authEmulator.ts';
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

async function expectSignedIn(page: Page) {
  await expect(page.getByRole('link', { name: 'Notifications' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Send sign-in link' })
  ).toHaveCount(0);
}
