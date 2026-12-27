import { expect, type Locator, type Page } from '@playwright/test';

// The dialog's own Save sits in its header on a phone and in its footer
// elsewhere, beside the Save that confirms a position on the map.
export function submit(dialog: Locator) {
  return dialog.locator('button[type="submit"]').click();
}

function savePosition(dialog: Locator) {
  return dialog.locator('button[type="button"]', { hasText: 'Save' }).click();
}

// The map is created once the page has hydrated. What is typed or clicked
// before that is lost.
export async function waitForMap(page: Page) {
  await expect(page.locator('.gm-style').first()).toBeAttached();
}

export function shown(page: Page, text: string) {
  return page
    .getByText(text, { exact: true })
    .filter({ visible: true })
    .first();
}

export async function createPrivateMap(page: Page, name: string) {
  await page.getByRole('button', { name: 'Create Map' }).first().click();

  const dialog = page.getByRole('dialog', { name: 'Create Map' });

  await dialog.getByLabel('Map name').fill(name);
  await dialog
    .getByLabel('Description')
    .fill('Written by the end-to-end tests.');
  await dialog.getByRole('button', { name: 'Choose a location' }).click();
  await savePosition(dialog);
  await dialog.getByLabel('Set this map to private.').check();
  await submit(dialog);

  await expect(page.getByText('Map created.')).toBeVisible();
  await expect(page).toHaveURL(/\/en\/maps\/\d+$/);
}
