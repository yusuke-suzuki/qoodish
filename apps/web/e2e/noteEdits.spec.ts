import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { shown, submit } from './forms.ts';
import { LOCAL_API_URL } from './localApi.ts';
import { authorization, post } from './recordedJourney.ts';

const WRITTEN = 'Written first.';

async function openHomeWithNote(page: Page) {
  await expect(page.getByRole('link', { name: 'Notifications' })).toBeVisible();

  const map = await post<{ id: number }>(page, '/maps', {
    name: `E2E map ${Date.now()}`,
    description: 'Written by the end-to-end tests.',
    private: true,
    latitude: 35.6812,
    longitude: 139.7671
  });
  const pin = await post<{ id: number; notes: { id: number }[] }>(
    page,
    `/maps/${map.id}/pins`,
    {
      name: 'E2E pin',
      comment: WRITTEN,
      latitude: 35.6812,
      longitude: 139.7671
    }
  );

  await page.goto('/en');
  await expect(shown(page, WRITTEN)).toBeVisible();

  return `/pins/${pin.id}/notes/${pin.notes[0].id}`;
}

async function choose(page: Page, action: 'Edit' | 'Delete') {
  const more = page.getByRole('main').getByRole('button', { name: 'More' });
  const item = page.getByRole('menuitem', { name: action });

  await expect(async () => {
    if (!(await item.isVisible())) {
      await more.click({ timeout: 1000 });
    }

    await expect(item).toBeVisible({ timeout: 1000 });
  }).toPass();
  await item.click();
}

async function editNote(page: Page, text: string) {
  await choose(page, 'Edit');

  const dialog = page.getByRole('dialog', { name: 'Edit Note' });

  await dialog.getByRole('textbox').fill(text);
  await submit(dialog);

  return dialog;
}

test('keeps what was added to a note since the page was opened', async ({
  page,
  signIn
}) => {
  const added = 'Added from another device.';
  const typed = 'Typed over the older note.';

  await signIn('/en');

  const notePath = await openHomeWithNote(page);
  const changed = await page.request.patch(`${LOCAL_API_URL}${notePath}`, {
    data: { body: added },
    headers: await authorization(page)
  });

  expect(changed.ok()).toBe(true);

  const dialog = await editNote(page, typed);

  await expect(
    page.getByText('The resource has changed since it was last read.')
  ).toBeVisible();
  await expect(dialog.getByRole('textbox')).toHaveValue(typed);

  await page.reload();
  await expect(shown(page, added)).toBeVisible();
});

test('edits a note again, and once its deletion is undone', async ({
  page,
  signIn
}) => {
  await signIn('/en');
  await openHomeWithNote(page);

  for (const text of ['Edited once.', 'Edited twice.']) {
    await expect(await editNote(page, text)).toBeHidden();
    await expect(shown(page, text)).toBeVisible();
  }

  await choose(page, 'Delete');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(shown(page, 'Edited twice.')).toBeVisible();

  await expect(await editNote(page, 'Edited after all.')).toBeHidden();
  await expect(shown(page, 'Edited after all.')).toBeVisible();
});
