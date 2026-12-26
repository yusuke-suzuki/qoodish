import type { CDPSession, Page } from '@playwright/test';
import { test } from './fixtures.ts';
import { createPrivateMap, submit } from './forms.ts';

test.use({
  geolocation: { latitude: 35.6812, longitude: 139.7671 },
  permissions: ['geolocation']
});
test.setTimeout(400_000);

type Ev = [string, number, any];
type Pt = { x: number; y: number };

const log = (...a: unknown[]) =>
  console.log(
    'DIAG',
    ...a.map((v) => (typeof v === 'string' ? v : JSON.stringify(v)))
  );
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const drain = (page: Page): Promise<Ev[]> =>
  page.evaluate(() => {
    const d = (window as any).__diag ?? [];
    (window as any).__diag = [];
    return d;
  });

const dialogs = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.gm-style [role=dialog]')]
      .filter((e) => {
        const s = getComputedStyle(e);
        return s.visibility !== 'hidden' && Number(s.opacity) > 0.1;
      })
      .map((e) => e.getAttribute('aria-label'))
  );

const pointers = (page: Page, p: Pt) =>
  page.evaluate(({ x, y }) => {
    const out: string[] = [];
    let e: Element | null = document.elementFromPoint(x, y);
    while (e) {
      const s = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      out.push(
        `${e.tagName}.${e.className}|${s.cursor.slice(0, 30)}|inline=${(e as HTMLElement).style?.cursor.slice(0, 30)}|${Math.round(r.width)}x${Math.round(r.height)}|${s.getPropertyValue('-webkit-tap-highlight-color')}`
      );
      if ((e as HTMLElement).className === 'gm-style') break;
      e = e.parentElement;
    }
    return out;
  }, p);

async function press(cdp: CDPSession | null, page: Page, p: Pt, hold = 90) {
  await page.evaluate(() => {
    (window as any).__diag ??= [];
    if (!(window as any).__l) {
      (window as any).__l = true;
      for (const t of ['pointerdown', 'pointerup'])
        window.addEventListener(
          t,
          () => (window as any).__diag.push([t, performance.now()]),
          true
        );
    }
  });
  if (cdp) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [p]
    });
    await sleep(hold);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: []
    });
  } else {
    await page.mouse.click(p.x, p.y);
  }
}

async function record(
  cdp: CDPSession,
  page: Page,
  viewer: Page,
  label: string,
  act: () => Promise<void>
) {
  const frames: { data: string; t: number }[] = [];
  const on = (f: any) => {
    frames.push({ data: f.data, t: f.metadata.timestamp * 1000 });
    cdp
      .send('Page.screencastFrameAck', { sessionId: f.sessionId })
      .catch(() => {});
  };
  cdp.on('Page.screencastFrame', on);
  await cdp.send('Page.startScreencast', {
    format: 'png',
    maxWidth: 412,
    maxHeight: 915,
    everyNthFrame: 1
  });
  await sleep(400);
  const start = Date.now();
  await act();
  await sleep(1200);
  await cdp.send('Page.stopScreencast');
  cdp.off('Page.screencastFrame', on);
  const before = frames.filter((f) => f.t <= start).at(-1) ?? frames[0];
  if (!before) return log(label, 'no frames');
  const after = frames.filter((f) => f.t > start);
  const res = await viewer.evaluate(
    async ({ base, list }) => {
      const load = async (b: string) => {
        const img = await createImageBitmap(
          await (await fetch(`data:image/png;base64,${b}`)).blob()
        );
        const c = new OffscreenCanvas(img.width, img.height);
        const x = c.getContext('2d') as OffscreenCanvasRenderingContext2D;
        x.drawImage(img, 0, 0);
        return {
          w: img.width,
          h: img.height,
          d: x.getImageData(0, 0, img.width, img.height).data,
          c
        };
      };
      const b = await load(base);
      const stats: number[][] = [];
      let best = { v: 0, i: -1 };
      for (let i = 0; i < list.length; i++) {
        const f = await load(list[i]);
        const sum = [0, 0, 0];
        let changed = 0;
        let bluer = 0;
        let n = 0;
        for (let k = 0; k < f.d.length; k += 4 * 7) {
          const dr = f.d[k] - b.d[k];
          const db = f.d[k + 2] - b.d[k + 2];
          sum[0] += dr;
          sum[1] += f.d[k + 1] - b.d[k + 1];
          sum[2] += db;
          if (Math.abs(dr) + Math.abs(db) > 12) changed++;
          if (db - dr > 12) bluer++;
          n++;
        }
        if (bluer / n > best.v) best = { v: bluer / n, i };
        stats.push([
          Math.round((changed / n) * 100),
          Math.round((bluer / n) * 100),
          ...sum.map((s) => Math.round((s / n) * 10) / 10)
        ]);
      }
      const thumb = async (s: string) => {
        const f = await load(s);
        const c = new OffscreenCanvas(206, Math.round((206 * f.h) / f.w));
        c.getContext('2d')?.drawImage(f.c, 0, 0, c.width, c.height);
        const buf = new Uint8Array(
          await (
            await c.convertToBlob({ type: 'image/jpeg', quality: 0.6 })
          ).arrayBuffer()
        );
        let o = '';
        for (const v of buf) o += String.fromCharCode(v);
        return btoa(o);
      };
      return {
        stats,
        best,
        base: await thumb(base),
        peak: best.i >= 0 ? await thumb(list[best.i]) : null
      };
    },
    { base: before.data, list: after.map((f) => f.data) }
  );
  log(label, 'frames [ms since tap, %changed, %bluer, dR, dG, dB]');
  after.forEach((f, i) =>
    log(label, [Math.round(f.t - start), ...res.stats[i]])
  );
  log(label, 'IMGBASE', res.base);
  if (res.peak) log(label, 'IMGPEAK', res.peak);
}

test('poi diagnostics', async ({ page, signIn, isMobile, context }) => {
  const seen = new Set<string>();
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (/places/i.test(u.pathname + u.host)) {
      const k = `${r.request().method()} ${u.host}${u.pathname} ${r.status()}`;
      if (!seen.has(k)) {
        seen.add(k);
        log('request', k);
      }
    }
  });

  await signIn('/en');
  await createPrivateMap(page, `Diag ${Date.now()}`);
  const cdp = await context.newCDPSession(page);
  const touch = isMobile ? cdp : null;
  const viewer = await context.newPage();
  await viewer.goto('about:blank');
  await page.bringToFront();

  const map = page.locator('.gm-style').first();
  await map.waitFor();
  await sleep(5000);
  const box = await map.boundingBox();
  if (!box) throw new Error('no box');
  log('map box', box, 'project', isMobile ? 'mobile' : 'desktop');

  const empties: Pt[] = [];
  const pois: { p: Pt; id: string }[] = [];
  const usable = (p: Pt) =>
    page.evaluate(({ x, y }) => {
      const e = document.elementFromPoint(x, y);
      return Boolean(
        e?.closest('.gm-style') &&
          !e.closest('button,input,[role=dialog],.MuiPaper-root')
      );
    }, p);

  const centre = { x: box.x + box.width / 2, y: box.y + box.height * 0.8 };
  log('before any click', await pointers(page, centre));

  outer: for (let r = 1; r < 12; r++) {
    for (let c = 1; c < 9; c++) {
      if (pois.length >= 6 && empties.length >= 3) break outer;
      const p = {
        x: Math.round(box.x + (box.width * c) / 9),
        y: Math.round(box.y + (box.height * r) / 12)
      };
      if (!(await usable(p))) continue;
      await drain(page);
      await press(touch, page, p, 40);
      await sleep(900);
      const click = (await drain(page)).find(([n]) => n === 'mapclick');
      if (!click) continue;
      const id = click[2].id;
      if (id) {
        if (pois.some((q) => q.id === id)) continue;
        pois.push({ p, id });
        await sleep(800);
        const open = await dialogs(page);
        if (open.length) {
          await page.keyboard.press('Escape');
          await sleep(500);
        }
      } else empties.push(p);
    }
  }
  log('found', { pois: pois.length, empties: empties.length });
  if (!pois.length || !empties.length) return;

  await page.reload();
  await map.waitFor();
  await sleep(5000);

  const pickEmpty = async () => {
    for (const p of empties) if (await usable(p)) return p;
    return empties[0];
  };

  const timeline = async (label: string, q: { p: Pt }) => {
    await drain(page);
    await press(touch, page, q.p);
    await sleep(2500);
    const ev = await drain(page);
    const up = ev.find(([n]) => n === 'pointerup')?.[1] ?? 0;
    const pick = (n: string) => {
      const e = ev.find((v) => v[0] === n);
      return e ? Math.round(e[1] - up) : null;
    };
    const click = ev.find(([n]) => n === 'mapclick');
    const got = ev.find(([n]) => n === 'fetched');
    log(label, {
      click: pick('mapclick'),
      library: pick('library'),
      fetched: pick('fetched'),
      entering: pick('entering'),
      entered: pick('entered'),
      isPoi: Boolean(click?.[2].id),
      eventLatLng: click?.[2].loc,
      placeLatLng: got?.[2].loc
    });
  };

  if (isMobile) {
    const e = await pickEmpty();
    log('cursor before POI', await pointers(page, e));
    await record(cdp, page, viewer, 'tap-empty-without-POI', () =>
      press(cdp, page, e)
    );
    await timeline('timeline first POI', pois[0]);
    const e2 = await pickEmpty();
    log('open', await dialogs(page));
    log('cursor after POI', await pointers(page, e2));
    await record(cdp, page, viewer, 'close-after-POI', () =>
      press(cdp, page, e2)
    );
    log('open after close', await dialogs(page), 'active', await active(page));
    log('cursor after close', await pointers(page, e2));

    await timeline('timeline same POI', pois[0]);
    await page.addStyleTag({
      content: '.gm-style{-webkit-tap-highlight-color:transparent}'
    });
    const e3 = await pickEmpty();
    log('cursor with transparent', await pointers(page, e3));
    await record(cdp, page, viewer, 'close-with-transparent', () =>
      press(cdp, page, e3)
    );
  }

  for (const [i, q] of pois.slice(1).entries()) {
    await timeline(`timeline POI ${i + 2}`, q);
    await page.keyboard.press('Escape');
    await sleep(500);
  }

  await page.reload();
  await map.waitFor();
  await sleep(5000);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8
  });
  for (const [i, q] of pois.slice(0, 3).entries()) {
    await timeline(`timeline slow4G POI ${i + 1}`, q);
    await page.keyboard.press('Escape');
    await sleep(500);
  }
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1
  });

  await page.reload();
  await map.waitFor();
  await sleep(5000);

  if (pois[1]) {
    await press(touch, page, pois[0].p, 40);
    await sleep(60);
    await press(touch, page, pois[1].p, 40);
    await sleep(2500);
    log('rapid A then B: dialogs', await dialogs(page));
    await drain(page);
    await page.keyboard.press('Escape');
    await sleep(500);
  }

  await press(touch, page, pois[0].p);
  await sleep(2000);
  log('POI open', await dialogs(page));
  const e4 = await pickEmpty();
  if (isMobile) {
    await press(touch, page, e4, 900);
  } else {
    await page.mouse.click(e4.x, e4.y, { button: 'right' });
  }
  await sleep(1500);
  log('then right-click/long-press: dialogs', await dialogs(page));
  log('events', (await drain(page)).map((v) => v[0]));
  const e5 = await pickEmpty();
  await press(touch, page, e5);
  await sleep(1000);
  log('then empty tap: dialogs', await dialogs(page));

  await press(touch, page, pois[0].p);
  await sleep(2000);
  await page
    .getByRole('button', { name: 'Add to this map' })
    .first()
    .click({ timeout: 5000 });
  const dialog = page.getByRole('dialog', { name: 'Add Pin' });
  await dialog.getByLabel('Name').fill('Diag pin');
  await dialog
    .getByRole('textbox', { name: 'Leave what makes this place special' })
    .fill('x');
  await submit(dialog);
  await sleep(4000);
  await page.goto(page.url().replace(/\/pins\/.*/, ''));
  await map.waitFor();
  await sleep(5000);
  if (pois[1]) {
    await press(touch, page, pois[1].p);
    await sleep(2000);
    log('POI open before pin', await dialogs(page));
    await page
      .getByRole('img', { name: 'Diag pin' })
      .first()
      .click({ timeout: 5000, force: true })
      .catch((e) => log('marker click failed', String(e).slice(0, 200)));
    await sleep(2000);
    log(
      'pin opened over POI: dialogs',
      await dialogs(page),
      'url',
      new URL(page.url()).pathname
    );
  }
});

const active = (page: Page) =>
  page.evaluate(() => {
    const e = document.activeElement;
    return e
      ? `${e.tagName}.${e.className} outline=${getComputedStyle(e).outlineStyle} focusVisible=${e.matches(':focus-visible')}`
      : null;
  });
