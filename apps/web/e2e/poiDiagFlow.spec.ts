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
  let last = '';
  after.forEach((f, i) => {
    const line = JSON.stringify(res.stats[i]);
    if (line !== last) log(label, Math.round(f.t - start), line);
    last = line;
  });
  log(label, 'IMGBASE', res.base);
  if (res.peak) log(label, 'IMGPEAK', res.peak);
}

type LL = { lat: number; lng: number };

const toPixel = (page: Page, ll: LL): Promise<Pt> =>
  page.evaluate(({ lat, lng }) => {
    const m = (window as any).__map;
    const g = (window as any).google.maps;
    const pr = m.getProjection();
    const s = 2 ** m.getZoom();
    const c = pr.fromLatLngToPoint(m.getCenter());
    const q = pr.fromLatLngToPoint(new g.LatLng(lat, lng));
    const r = m.getDiv().getBoundingClientRect();
    return {
      x: r.left + r.width / 2 + (q.x - c.x) * s,
      y: r.top + r.height / 2 + (q.y - c.y) * s
    };
  }, ll);

const setCentre = (page: Page, ll: LL) =>
  page.evaluate((c) => {
    (window as any).__map.setZoom(18);
    (window as any).__map.setCenter(c);
  }, ll);

const watchCursor = (page: Page) =>
  page.evaluate(() => {
    if ((window as any).__cw) return;
    (window as any).__cw = true;
    const seen = new WeakMap<Element, string>();
    new MutationObserver((ms) => {
      for (const m of ms) {
        const e = m.target as HTMLElement;
        const c = e.style?.cursor ?? '';
        if ((seen.get(e) ?? null) !== c) {
          seen.set(e, c);
          const r = e.getBoundingClientRect();
          (window as any).__diag.push([
            'cursor',
            performance.now(),
            `${c.slice(0, 40)} ${Math.round(r.width)}x${Math.round(r.height)}`
          ]);
        }
      }
    }).observe(document.querySelector('.gm-style') as Element, {
      subtree: true,
      attributes: true,
      attributeFilter: ['style']
    });
  });

const relative = (ev: Ev[]) => {
  const down = ev.find(([n]) => n === 'pointerdown')?.[1] ?? 0;
  return ev.map(([n, t, d]) => [n, Math.round(t - down), d?.id ?? d]);
};

test('poi diagnostics', async ({ page, signIn, isMobile, context }) => {
  await signIn('/en');
  await createPrivateMap(page, `Diag ${Date.now()}`);
  const cdp = await context.newCDPSession(page);
  const touch = isMobile ? cdp : null;
  const viewer = await context.newPage();
  await viewer.goto('about:blank');
  await page.bringToFront();
  const map = page.locator('.gm-style').first();
  await map.waitFor();
  await sleep(6000);
  const box = await map.boundingBox();
  if (!box) throw new Error('no box');

  const usable = (p: Pt) =>
    page.evaluate(({ x, y }) => {
      const e = document.elementFromPoint(x, y);
      return Boolean(
        e?.closest('.gm-style') &&
          !e.closest('button,input,[role=dialog],.MuiPaper-root,gmp-advanced-marker')
      );
    }, p);

  const pois: LL[] = [];
  const ids: string[] = [];
  let empty: LL | null = null;
  const home = await page.evaluate(() =>
    (window as any).__map.getCenter().toJSON()
  );
  await setCentre(page, home);
  await sleep(2500);

  outer: for (let r = 3; r < 14; r++) {
    for (let c = 1; c < 12; c++) {
      if (pois.length >= 4 && empty) break outer;
      const p = {
        x: Math.round(box.x + (box.width * c) / 12),
        y: Math.round(box.y + (box.height * r) / 16)
      };
      if (!(await usable(p))) continue;
      await drain(page);
      await press(touch, page, p, 40);
      await sleep(1100);
      const click = (await drain(page)).find(([n]) => n === 'mapclick');
      if (!click) continue;
      const { id, loc } = click[2];
      if (!id) empty ??= loc;
      else if (!ids.includes(id)) {
        ids.push(id);
        pois.push(loc);
      }
      await page.keyboard.press('Escape');
      await sleep(400);
      await setCentre(page, home);
      await sleep(600);
    }
  }
  log('found', { pois, empty });
  if (pois.length < 2 || !empty) return;

  // Centre so that a POI sits low and its popup fits without moving the map.
  const tapAt = async (ll: LL, hold = 90) =>
    press(touch, page, await toPixel(page, ll), hold);
  const reset = async () => {
    await page.keyboard.press('Escape');
    await sleep(400);
    await setCentre(page, home);
    await sleep(1500);
    await watchCursor(page);
    await drain(page);
  };

  const slow = (on: boolean) =>
    cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: on ? 150 : 0,
      downloadThroughput: on ? (1.6 * 1024 * 1024) / 8 : -1,
      uploadThroughput: on ? (750 * 1024) / 8 : -1
    });
  const trim = (ev: Ev[]) =>
    relative(ev).filter(([n]) => n !== 'cursor');
  const fit = () =>
    page.evaluate(() => {
      const d = [
        ...document.querySelectorAll('.gm-style [role=dialog]')
      ].find((e) => getComputedStyle(e).opacity !== '0');
      const r = d?.getBoundingClientRect();
      const q = document
        .querySelector('.gm-style input')
        ?.closest('.MuiPaper-root')
        ?.getBoundingClientRect();
      return r && q
        ? { top: Math.round(r.top), left: Math.round(r.left), h: Math.round(r.height), searchBottom: Math.round(q.bottom), busy: d?.getAttribute('aria-label') }
        : null;
    });
  await cdp.send('Network.enable');

  for (const isSlow of [true, false]) {
    for (let i = 0; i < 2; i++) {
      await page.reload();
      await map.waitFor();
      await sleep(6000);
      await reset();
      await slow(isSlow);
      await tapAt(pois[i]);
      await sleep(3500);
      log(isSlow ? 'cold slow' : 'cold fast', trim(await drain(page)));
      await slow(false);
    }
  }
  await slow(true);
  for (const q of pois.slice(0, 4)) {
    await reset();
    await tapAt(q);
    await sleep(500);
    const early = await fit();
    await sleep(2500);
    log('warm slow', trim(await drain(page)), 'early', early, 'late', await fit());
  }
  await slow(false);

  if (isMobile) {
    await reset();
    await tapAt(pois[0]);
    await sleep(1500);
    const x = await page
      .locator('.gm-style [role=dialog] button')
      .first()
      .boundingBox();
    if (x)
      await record(cdp, page, viewer, 'close-by-button', () =>
        press(cdp, page, { x: x.x + x.width / 2, y: x.y + x.height / 2 })
      );
    log('open', await dialogs(page));
  }

  const RPC = '**/*.places.v1.Places/GetPlace';
  const hold = async (ms: number, fail = false) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    if (ms || fail)
      await page.route(RPC, async (route) => {
        await sleep(ms);
        await (fail ? route.abort() : route.continue()).catch(() => {});
      });
  };
  const snack = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.notistack-SnackbarContainer')].map(
        (e) => e.textContent
      )
    );

  await page.reload();
  await map.waitFor();
  await sleep(6000);

  await reset();
  await hold(1500);
  await tapAt(pois[0]);
  await sleep(700);
  log('loading', await fit());
  await tapAt(pois[1]);
  await sleep(700);
  log('second tapped while first loads', await dialogs(page));
  await sleep(2500);
  log('after both answered', await dialogs(page));

  await reset();
  await tapAt(pois[2]);
  await sleep(700);
  await tapAt(empty);
  await sleep(500);
  log('closed while loading by map tap', await dialogs(page));
  await sleep(2000);
  log('after answer', await dialogs(page), await snack());

  await reset();
  await hold(800, true);
  await tapAt(pois[3] ?? pois[1]);
  await sleep(700);
  log('failing: loading', await dialogs(page));
  await sleep(1500);
  log('failing: after', await dialogs(page), await snack());
  await hold(0);
  await tapAt(pois[3] ?? pois[1]);
  await sleep(1500);
  log('retry after failure', await dialogs(page));

  await reset();
  await tapAt(pois[0]);
  await sleep(1500);
  await tapAt(pois[0]);
  await sleep(1500);
  log('same POI tapped again while open', await dialogs(page));
  await tapAt(pois[1]);
  await sleep(1500);
  log('other POI tapped while open', await dialogs(page));

  await reset();
  const z = await page.evaluate(() => (window as any).__map.getZoom());
  const dp = await toPixel(page, pois[0]);
  if (isMobile) {
    await press(cdp, page, dp, 30);
    await sleep(60);
    await press(cdp, page, dp, 30);
  } else await page.mouse.dblclick(dp.x, dp.y);
  await sleep(2500);
  log('double tap on POI', trim(await drain(page)), 'zoom', z, await page.evaluate(() => (window as any).__map.getZoom()), await dialogs(page));

  if (!isMobile) {
    await reset();
    await tapAt(pois[0]);
    await sleep(1500);
    const p = await toPixel(page, empty);
    await page.mouse.click(p.x, p.y, { button: 'right' });
    await sleep(1500);
    log('POI then right-click', await dialogs(page));
    await reset();
    await tapAt(pois[0]);
    await sleep(2000);
    await page
      .getByRole('button', { name: 'Add to this map' })
      .first()
      .click({ timeout: 5000 });
    const dialog = page.getByRole('dialog', { name: 'Add Pin' });
    log('pin name filled', await dialog.getByLabel('Name').inputValue());
    await dialog.getByLabel('Name').fill('Diag pin');
    await dialog
      .getByRole('textbox', { name: 'Leave what makes this place special' })
      .fill('x');
    await submit(dialog);
    await sleep(4000);
    log('pin created', await dialogs(page), new URL(page.url()).pathname);
    const p2 = await toPixel(page, empty);
    await page.mouse.click(p2.x, p2.y, { button: 'right' });
    await sleep(2000);
    log('pin then right-click', await dialogs(page), new URL(page.url()).pathname);
    await reset();
    await tapAt(pois[1]);
    await sleep(2000);
    log('POI open before pin', await dialogs(page));
    await page
      .getByRole('img', { name: 'Diag pin' })
      .first()
      .click({ timeout: 5000, force: true });
    await sleep(2000);
    log('pin opened over POI', await dialogs(page), new URL(page.url()).pathname);
    await reset();
    await tapAt(pois[1]);
    await sleep(2000);
    log('POI over open pin', await dialogs(page), new URL(page.url()).pathname);
  }
});

const active = (page: Page) =>
  page.evaluate(() => {
    const e = document.activeElement;
    return e
      ? `${e.tagName}.${e.className} outline=${getComputedStyle(e).outlineStyle} focusVisible=${e.matches(':focus-visible')}`
      : null;
  });
