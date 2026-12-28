import { expect, test } from './fixtures.ts';
import { createPrivateMap, waitForMap } from './forms.ts';
import { LOCAL_API_URL } from './localApi.ts';

const IMAGE = '/icons/icon_x192.png';
const EMPTY_BODY = {
  root: {
    children: [] as object[],
    direction: null,
    format: '',
    indent: 0,
    type: 'root',
    version: 1
  }
};

const IMAGE_BODY = {
  root: {
    ...EMPTY_BODY.root,
    children: [
      { type: 'image', version: 1, image_id: 1, url: IMAGE, hero: IMAGE }
    ]
  }
};

test.use({
  actionTimeout: 15000,
  geolocation: { latitude: 35.6812, longitude: 139.7671 },
  permissions: ['geolocation']
});

test('opens a chapter whose last image was removed', async ({
  page,
  signIn
}) => {
  test.setTimeout(240000);

  const lines: string[] = [];
  const log = (label: string, value: unknown) =>
    lines.push(`EMPTY-BODY ${label}: ${JSON.stringify(value)}`);

  page.on('pageerror', (error) => log('pageerror', error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      log(`console.${message.type()}`, message.text().slice(0, 300));
    }
  });

  const step = (name: string, run: () => Promise<void>) =>
    run().catch((error) => log(`FAILED ${name}`, String(error).slice(0, 600)));
  const editor = page.locator('[contenteditable="true"]');

  try {
    await signIn('/en');
    await createPrivateMap(page, `E2E map ${Date.now()}`);

    const mapPath = new URL(page.url()).pathname.replace('/en', '');
    const api = async (method: string, path: string, data?: object) => {
      const cookies = await page.context().cookies();
      const token = cookies.find(({ name }) => name === '__session')?.value;
      const response = await page.request.fetch(`${LOCAL_API_URL}${path}`, {
        method,
        data,
        headers: { Authorization: `Bearer ${token}` }
      });
      const text = await response.text();

      expect(response.ok(), `${method} ${path} ${text}`).toBe(true);

      return JSON.parse(text);
    };
    const { id } = await api('POST', `${mapPath}/chapters`, {
      title: 'Only an image',
      content: IMAGE_BODY,
      journey_id: null
    });
    const editPath = `/en/chapters/${id}/edit`;
    const savedContent = async () =>
      (await api('GET', `/me/chapters/${id}/draft`)).content;

    await step('remove', async () => {
      await page.goto(editPath);
      await waitForMap(page);
      await expect(editor.locator('.journal-image img')).toBeVisible();
      await editor.locator('.journal-image img').click();
      await page.keyboard.press('Backspace');
      await expect(editor.locator('.journal-image img')).toHaveCount(0);
      log('html after removal', await editor.innerHTML());
      await expect
        .poll(async () => (await savedContent()).root.children.length, {
          timeout: 15000
        })
        .not.toBe(1)
        .catch(() => log('still one child', true));
      log('content saved after removal', await savedContent());
    });
    await step('reopen', async () => {
      await page.goto(editPath);
      await waitForMap(page);
      await expect(editor).toBeVisible();
      log('html when reopened', await editor.innerHTML());
      await page.waitForTimeout(3000);
      log('content after reopening', await savedContent());
    });
    await step('type after removal', async () => {
      await api('PUT', `/me/chapters/${id}/draft`, { content: IMAGE_BODY });
      await page.goto(editPath);
      await waitForMap(page);
      await editor.locator('.journal-image img').click();
      await page.keyboard.press('Backspace');
      await expect(editor.locator('.journal-image img')).toHaveCount(0);
      await page.keyboard.type('Typed at once');
      log('html typed without a click', await editor.innerHTML());
      await editor.click();
      await page.keyboard.type(' and after a click');
      await page.waitForTimeout(4000);
      log('html typed after a click', await editor.innerHTML());
      log('content typed after removal', await savedContent());
    });
    await step('restore an empty body', async () => {
      await api('PUT', `/me/chapters/${id}`, {
        status: 'published',
        content: EMPTY_BODY
      });
      await api('PUT', `/me/chapters/${id}/draft`, { content: IMAGE_BODY });
      await page.goto(editPath);
      await waitForMap(page);
      await expect(editor.locator('.journal-image img')).toBeVisible();
      await page.getByRole('button', { name: 'More' }).click();
      await page.getByRole('menuitem', { name: 'Revision history' }).click();

      const history = page.getByRole('dialog', { name: 'Revision history' });
      const versions = history.getByRole('button', {
        name: /\d:\d{2}\s[AP]M/
      });

      await expect(versions.first()).toBeVisible();
      log('versions', await versions.count());
      await versions.nth(1).click();
      await history
        .getByRole('button', { name: 'Restore', exact: true })
        .click();
      await expect(history).toBeHidden();
      log('html after restoring an empty body', await editor.innerHTML());
      await page.waitForTimeout(3000);
      log('content after restoring', await savedContent());
    });
  } finally {
    console.log(lines.join('\n'));
  }
});
