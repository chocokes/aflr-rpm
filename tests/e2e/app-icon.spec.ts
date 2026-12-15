import type { APIRequestContext, BrowserContext, Page } from '@playwright/test';
import sharp from 'sharp';
import { expect, test } from './fixtures';
import { MOCK_SPEECH, REAL_LAUNCH, skipOnboarding } from './helpers';

/**
 * Official app icon, web app manifest, browser/OS icon links and the launch screen.
 * Runs against the production build under the production headers (see playwright.config.ts).
 * Installation on a real iPhone, Android phone or Windows PC is NOT covered here: those need the
 * physical devices (see docs/TESTING_REPORT.md).
 */

const REQUIRED_ANY = [72, 96, 128, 144, 152, 167, 180, 192, 384, 512];
const REQUIRED_MASKABLE = [192, 512];

async function png(request: APIRequestContext, url: string) {
  const res = await request.get(url);
  expect(res.status(), `${url} status`).toBe(200);
  expect(res.headers()['content-type'], `${url} content type`).toMatch(/^image\/png/);
  const buf = await res.body();
  const meta = await sharp(buf).metadata();
  expect(meta.format, `${url} decodes as PNG`).toBe('png');
  return { buf, meta };
}

/** Alpha of the pixel at (x, y); 255 when the image has no alpha channel. */
async function alphaAt(buf: Buffer, x: number, y: number) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return data[(y * info.width + x) * info.channels + 3];
}

test.describe('official app icon and manifest', () => {
  test.skip(({ isMobile }) => isMobile, 'static files: checked once on desktop');

  test('manifest is valid JSON with the required fields, and every icon resolves at its declared size', async ({ request }) => {
    const res = await request.get('/manifest.webmanifest');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toMatch(/application\/manifest\+json|application\/json/);
    const m = JSON.parse(await res.text());
    expect(m).toMatchObject({
      name: 'AFLR RPm — The RPm Journey',
      short_name: 'AFLR RPm',
      theme_color: '#071B49',
      background_color: '#24186B',
      display: 'standalone',
      start_url: '/',
      scope: '/',
    });
    const icons = m.icons as { src: string; sizes: string; type: string; purpose: string }[];
    for (const s of REQUIRED_ANY) expect(icons, `any ${s}`).toContainEqual({ src: `/icons/icon-${s}.png`, sizes: `${s}x${s}`, type: 'image/png', purpose: 'any' });
    for (const s of REQUIRED_MASKABLE) expect(icons, `maskable ${s}`).toContainEqual({ src: `/icons/icon-maskable-${s}.png`, sizes: `${s}x${s}`, type: 'image/png', purpose: 'maskable' });

    for (const icon of [...icons, ...(m.shortcuts ?? []).flatMap((sc: { icons: typeof icons }) => sc.icons)]) {
      const [w, h] = icon.sizes.split('x').map(Number);
      const { meta } = await png(request, icon.src);
      expect([meta.width, meta.height], `${icon.src} pixel size`).toEqual([w, h]);
    }
  });

  test('standard icons have transparent corners; Apple and maskable icons are opaque', async ({ request }) => {
    for (const s of [72, 96, 128, 144, 192, 384, 512]) {
      const { buf, meta } = await png(request, `/icons/icon-${s}.png`);
      expect(await alphaAt(buf, 0, 0), `icon-${s} corner`).toBe(0);
      expect(await alphaAt(buf, meta.width! >> 1, meta.height! >> 1), `icon-${s} centre`).toBe(255);
    }
    for (const url of ['/icons/icon-152.png', '/icons/icon-167.png', '/icons/icon-180.png', '/apple-touch-icon.png', '/icons/icon-maskable-192.png', '/icons/icon-maskable-512.png']) {
      const { buf } = await png(request, url);
      expect((await sharp(buf).stats()).isOpaque, `${url} is opaque`).toBe(true);
    }
    const { meta } = await png(request, '/apple-touch-icon.png');
    expect([meta.width, meta.height]).toEqual([180, 180]);
  });

  test('favicon.ico holds 16, 32 and 48 px images; the PNG favicons match their sizes', async ({ request }) => {
    const res = await request.get('/favicon.ico');
    expect(res.status()).toBe(200);
    const ico = await res.body();
    expect(ico.readUInt16LE(0)).toBe(0); // reserved
    expect(ico.readUInt16LE(2)).toBe(1); // type: icon
    const count = ico.readUInt16LE(4);
    const sizes: number[] = [];
    for (let i = 0; i < count; i++) {
      const e = 6 + i * 16;
      const w = ico[e] || 256;
      const length = ico.readUInt32LE(e + 8);
      const offset = ico.readUInt32LE(e + 12);
      const meta = await sharp(ico.subarray(offset, offset + length)).metadata();
      expect([meta.width, meta.height], `ico entry ${i}`).toEqual([w, w]);
      sizes.push(w);
    }
    expect(sizes.sort((a, b) => a - b)).toEqual([16, 32, 48]);
    for (const s of [16, 32]) {
      const { meta } = await png(request, `/favicon-${s}x${s}.png`);
      expect([meta.width, meta.height]).toEqual([s, s]);
    }
  });

  test('page head links the icons, manifest, theme colour and iOS web-app tags', async ({ page, request }) => {
    await page.goto('/');
    const head = await page.evaluate(() => ({
      icons: [...document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]')].map((l) => ({ href: new URL(l.href).pathname, sizes: l.getAttribute('sizes') })),
      apple: document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')?.getAttribute('href'),
      manifest: document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.getAttribute('href'),
      theme: document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content,
      capable: document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-capable"]')?.content,
      appleTitle: document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]')?.content,
      viewport: document.querySelector<HTMLMetaElement>('meta[name="viewport"]')?.content,
    }));
    expect(head.icons).toEqual([
      { href: '/favicon.ico', sizes: '48x48' },
      { href: '/favicon-32x32.png', sizes: '32x32' },
      { href: '/favicon-16x16.png', sizes: '16x16' },
    ]);
    expect(head).toMatchObject({ apple: '/apple-touch-icon.png', manifest: '/manifest.webmanifest', theme: '#071B49', capable: 'yes', appleTitle: 'AFLR RPm' });
    expect(head.viewport).toContain('viewport-fit=cover');
    for (const href of [...head.icons.map((i) => i.href), head.apple!, head.manifest!]) expect((await request.get(href)).status(), href).toBe(200);
  });

  test('the in-app brand uses the official icon', async ({ page }) => {
    await page.addInitScript({ path: MOCK_SPEECH });
    await page.goto('/');
    await page.getByTestId('intro-skip').click();
    const brand = page.locator('aside img[src="/icons/icon-96.png"]').first();
    await expect(brand).toBeVisible();
    expect(await brand.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  });

  test('service worker registers, activates and controls the page', async ({ page }) => {
    await page.addInitScript({ path: MOCK_SPEECH });
    await page.goto('/');
    await page.waitForFunction(async () => !!(await navigator.serviceWorker.ready).active, null, { timeout: 60_000 });
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30_000 });
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
    expect(new URL(scope).pathname).toBe('/');
  });
});

/* ---------------------------------- Launch screen ---------------------------------- */

type SplashEntry = { value: string | null; label: string; t: number };
type SplashLog = { seen: SplashEntry[]; start: number; out: number | null; removed: number | null; himmel3d: number | null; alert: number | null };

/**
 * Records every value and label the launch screen shows from the very first paint, when it
 * starts to leave (and is removed), when the 3D HIMMEL appears and when an error is shown, all
 * on the page's performance.now() clock.
 */
const RECORD_SPLASH = () => {
  const log = { seen: [] as { value: string | null; label: string; t: number }[], start: 0, out: null as number | null, removed: null as number | null, himmel3d: null as number | null, alert: null as number | null };
  (globalThis as unknown as { __splash: typeof log }).__splash = log;
  const read = () => {
    const el = document.getElementById('aflr-launch');
    const now = performance.now();
    log.start = (window as unknown as { __aflrLaunchStart?: number }).__aflrLaunchStart ?? 0;
    if (!el) { if (log.seen.length && log.removed === null) log.removed = now; return; }
    if (log.out === null && el.classList.contains('launch--out')) log.out = now;
    if (log.himmel3d === null && el.dataset.himmel === '3d') log.himmel3d = now;
    if (log.alert === null && el.querySelector('[role="alert"]')) log.alert = now;
    const bar = el.querySelector('[role="progressbar"]');
    if (!bar) return;
    const value = bar.getAttribute('aria-valuenow');
    const label = el.querySelector('[role="status"]')?.textContent ?? '';
    const last = log.seen[log.seen.length - 1];
    if (!last || last.value !== value || last.label !== label) log.seen.push({ value, label, t: now });
  };
  new MutationObserver(read).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
};
const splashLog = (page: Page) => page.evaluate(() => (globalThis as unknown as { __splash: SplashLog }).__splash);

/** Slows the network (Chrome DevTools Protocol) so a first launch takes long enough to observe. */
async function slowNetwork(context: BrowserContext, page: Page, bytesPerSecond: number) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: bytesPerSecond, uploadThroughput: -1 });
}

const STEPS = ['Preparing your journey…', 'Opening your study space…', 'Checking study materials…', 'Downloading study materials…', 'Saving to this device…', 'Ready'];

test.describe('launch screen', () => {
  test.skip(({ isMobile }) => isMobile, 'sizes are emulated explicitly below');

  test('first launch: the dreamy scene with HIMMEL, real progress, at least 5 seconds, then the introduction', async ({ page, context }) => {
    await page.addInitScript(REAL_LAUNCH);
    await page.addInitScript(RECORD_SPLASH);
    await page.addInitScript({ path: MOCK_SPEECH });
    await slowNetwork(context, page, 900 * 1024);
    await page.goto('/');
    const splash = page.getByTestId('splash');
    const himmel = splash.locator('img.launch__himmel');
    await expect(himmel).toBeVisible();
    await expect(himmel).toHaveAttribute('src', '/kyle/kyle-640.webp');
    await expect(splash.locator('.launch__title')).toHaveText('AFLR RPm');
    await expect(splash.locator('.launch__ribbon')).toContainText('The RPm Journey');
    await expect(splash.locator('.launch__heading')).toHaveText('Loading for the Future RPm…');
    await expect(splash.locator('.launch__tagline')).toHaveText('Your journey to becoming a Registered Psychometrician.');
    // The app underneath cannot be reached while the launch screen is up.
    await expect(page.locator('#root')).toHaveAttribute('inert', '');
    await expect(splash).toBeHidden({ timeout: 60_000 });
    await expect(page.getByTestId('kyle-intro')).toBeVisible();
    await expect(page.locator('#aflr-launch')).toHaveCount(0);
    await expect(page.locator('#root')).not.toHaveAttribute('inert', /.*/);

    const log = await splashLog(page);
    const labels = [...new Set(log.seen.map((s) => s.label))];
    expect(labels).toEqual(STEPS.filter((l) => labels.includes(l)));
    expect(labels).toEqual(expect.arrayContaining(['Preparing your journey…', 'Downloading study materials…', 'Saving to this device…', 'Ready']));
    const values = log.seen.map((s) => s.value).filter((v): v is string => v !== null).map(Number);
    // Values only move forward, the download step reports intermediate byte progress, and the
    // bar reads 100 only once the work is done ("Ready").
    for (let i = 1; i < values.length; i++) expect(values[i], `step ${i}: ${JSON.stringify(log.seen)}`).toBeGreaterThanOrEqual(values[i - 1]);
    expect(values.filter((v) => v > 25 && v < 85).length, `intermediate download values: ${values.join(',')}`).toBeGreaterThanOrEqual(3);
    for (const e of log.seen) if (e.value === '100') expect(e.label).toBe('Ready');
    // At least 5 seconds on screen, and never before the work finished.
    const ready = log.seen.find((s) => s.label === 'Ready')!;
    expect(log.out! - log.start).toBeGreaterThanOrEqual(5000);
    expect(log.out!).toBeGreaterThanOrEqual(ready.t);
  });

  test('returning launch: no download step; leaves at 5 seconds, not later, and fades into the app', async ({ page }) => {
    await page.addInitScript(REAL_LAUNCH);
    await page.addInitScript({ path: MOCK_SPEECH });
    await page.goto('/');
    await expect(page.getByTestId('splash')).toBeHidden({ timeout: 60_000 });
    await page.getByTestId('intro-skip').click();
    await page.addInitScript(RECORD_SPLASH);
    await page.reload();
    // The app is rendered underneath while the launch screen holds, so it can fade straight in.
    await expect(page.getByTestId('splash')).toHaveAttribute('data-state', 'ready', { timeout: 15_000 });
    await expect(page.getByTestId('app-top-bar')).toBeAttached();
    await expect(page.getByTestId('splash')).toBeHidden({ timeout: 15_000 });
    await expect(page.locator('#aflr-launch')).toHaveCount(0);
    const log = await splashLog(page);
    expect(log.seen.map((s) => s.label)).not.toContain('Downloading study materials…');
    const ready = log.seen.find((s) => s.label === 'Ready')!;
    expect(ready.t - log.start, 'start-up work finished well inside the minimum').toBeLessThan(4000);
    expect(log.out! - log.start).toBeGreaterThanOrEqual(5000);
    // Generous bound for a loaded CI machine: it waits for the minimum, not much longer.
    expect(log.out! - log.start).toBeLessThan(6500);
    expect(log.removed! - log.out!, 'fade length').toBeLessThan(2500);
  });

  test('a slow start keeps the launch screen up past 5 seconds, until the work has finished', async ({ page }) => {
    await page.addInitScript(REAL_LAUNCH);
    await page.addInitScript(RECORD_SPLASH);
    await page.addInitScript({ path: MOCK_SPEECH });
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    await page.route(/\/data\/questions\.json/, async (route) => { await gate; await route.continue(); });
    await page.goto('/');
    const splash = page.getByTestId('splash');
    await expect(splash.getByRole('status')).toHaveText('Downloading study materials…');
    await page.waitForFunction(() => performance.now() > 6000);
    await expect(splash).toBeVisible();
    await expect(splash).not.toHaveClass(/launch--out/);
    expect(Number(await splash.getByRole('progressbar').getAttribute('aria-valuenow'))).toBeLessThan(100);
    release();
    await expect(splash).toBeHidden({ timeout: 60_000 });
    const log = await splashLog(page);
    const ready = log.seen.find((s) => s.label === 'Ready')!;
    expect(log.out!).toBeGreaterThanOrEqual(ready.t);
    expect(log.out! - ready.t, 'leaves as soon as the work is done').toBeLessThan(1500);
  });

  test('a start-up error shows straight away with a working retry (no minimum wait)', async ({ page }) => {
    await page.addInitScript(REAL_LAUNCH);
    await page.addInitScript(RECORD_SPLASH);
    await page.addInitScript({ path: MOCK_SPEECH });
    await page.route(/\/data\/questions\.json/, (route) => route.abort('internetdisconnected'));
    await page.goto('/');
    const splash = page.getByTestId('splash');
    await expect(splash.getByRole('alert')).toContainText("We couldn't finish setting up");
    await expect(splash).toHaveAttribute('data-state', 'error');
    await expect(splash.getByRole('progressbar')).toBeHidden();
    const log = await splashLog(page);
    expect(log.alert! - log.start, 'error shown without waiting for the minimum').toBeLessThan(4000);
    await page.unroute(/\/data\/questions\.json/);
    await splash.getByRole('button', { name: 'Try again' }).click();
    await expect(splash).toBeHidden({ timeout: 60_000 });
    await expect(page.getByTestId('kyle-intro')).toBeVisible();
  });

  test('the static launch screen shows before the app code has loaded', async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    await page.route(/\/assets\/index-[^/]+\.js$/, async (route) => { await gate; await route.continue(); });
    await page.goto('/', { waitUntil: 'commit' });
    const splash = page.getByTestId('splash');
    await expect(splash.locator('img.launch__himmel')).toBeVisible();
    expect(await splash.locator('img.launch__himmel').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    await expect(splash.locator('.launch__title')).toBeVisible();
    await expect(splash.getByRole('status')).toHaveText('Preparing your journey…');
    // Before the scripts run there is nothing to measure, so the bar is indeterminate (no value).
    await expect(splash.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow', /.*/);
    release();
    await expect(splash).toBeHidden({ timeout: 60_000 });
  });

  test('reduced motion (system or in-app setting) turns the launch animations off', async ({ browser }) => {
    const probe = ['.launch__figure', '.launch__spark--1', '.launch__bfly--1 .launch__wing', '.launch__cloud--1', '.launch__swirl--back path', '[data-launch="bar"]'];
    for (const mode of ['no-preference', 'reduce', 'app-setting'] as const) {
      const context = await browser.newContext({ reducedMotion: mode === 'reduce' ? 'reduce' : 'no-preference' });
      const page = await context.newPage();
      if (mode === 'app-setting') await page.addInitScript(() => localStorage.setItem('aflr-reduce-motion', '1'));
      await page.route(/\/assets\/index-[^/]+\.js$/, () => { /* keep the static launch screen */ });
      await page.goto('/', { waitUntil: 'commit' });
      await expect(page.getByTestId('splash').locator('img.launch__himmel')).toBeVisible();
      const names = await page.evaluate((sels) => sels.map((q) => getComputedStyle(document.querySelector(q)!).animationName), probe);
      if (mode === 'no-preference') expect(names).toEqual(['l-float', 'l-sparkle', 'l-flap', 'l-drift', 'l-flow', 'l-busy']);
      else expect(names, mode).toEqual(Array(6).fill('none'));
      await context.close();
    }
  });

  test('desktop: the 3D HIMMEL waves and blinks on the launch screen, then the screen leaves on time', async ({ page }) => {
    await page.addInitScript(REAL_LAUNCH);
    await page.addInitScript(RECORD_SPLASH);
    await page.addInitScript({ path: MOCK_SPEECH });
    await page.goto('/');
    const splash = page.getByTestId('splash');
    await expect(splash).toHaveAttribute('data-himmel', '3d', { timeout: 5_000 });
    await expect(splash.locator('#aflr-launch-3d canvas')).toBeVisible();
    // He waves soon after appearing (the gesture clip plays) and blinks on his own (every 2–5.5 s).
    // Sampled on every animation frame in the page until the launch screen leaves. Software WebGL
    // under a full test run can draw only a few frames a second, so a partly closed eye counts.
    const { waved, blinked } = await page.evaluate(() => new Promise<{ waved: boolean; blinked: boolean }>((resolve) => {
      type St = { gesture: string | null; morphs: Record<string, number> };
      const read = () => (globalThis as unknown as { __kyleAvatar?: Record<string, { state: () => St }> }).__kyleAvatar?.launch?.state();
      const out = { waved: false, blinked: false };
      const until = performance.now() + 6000;
      const tick = () => {
        const st = read();
        if (st) { out.waved ||= st.gesture === 'Wave'; out.blinked ||= (st.morphs.blink ?? 0) > 0.25; }
        const gone = !document.querySelector('#aflr-launch:not(.launch--out)');
        if ((out.waved && out.blinked) || gone || performance.now() > until) resolve(out); else requestAnimationFrame(tick);
      };
      tick();
    }));
    expect(waved, 'waved').toBe(true);
    expect(blinked, 'blinked').toBe(true);
    await expect(splash).toBeHidden({ timeout: 15_000 });
    const log = await splashLog(page);
    expect(log.himmel3d! - log.start).toBeLessThan(5000);
    expect(log.out! - log.start).toBeGreaterThanOrEqual(5000);
    expect(log.out! - log.start).toBeLessThan(7000);
  });

  test('phone: the launch screen never downloads the 3D model on its own (the portrait stays)', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const glb: string[] = [];
    page.on('request', (r) => { if (r.url().endsWith('.glb')) glb.push(r.url()); });
    await page.addInitScript(REAL_LAUNCH);
    await page.addInitScript({ path: MOCK_SPEECH });
    await page.goto('/');
    const splash = page.getByTestId('splash');
    await expect(splash).toHaveAttribute('data-state', 'ready', { timeout: 15_000 });
    await expect(splash).toBeHidden({ timeout: 15_000 });
    expect(glb).toEqual([]);
    await context.close();
  });
});

/* ----------------------- Requested screen sizes (Chromium emulation) ----------------------- */

const SIZES = [
  [320, 568], [360, 800], [390, 844], [430, 932], [768, 1024], [1024, 1366], [1280, 800], [1440, 900], [1920, 1080],
  // Phones held sideways.
  [740, 360], [844, 390],
] as const;

test.describe('launch screen and brand at the requested sizes', () => {
  test.skip(({ isMobile }) => isMobile, 'sizes are emulated explicitly below');

  for (const [width, height] of SIZES) {
    test(`${width}×${height}: launch screen fits, app starts with no console errors`, async ({ browser }) => {
      const mobile = width < 1024 || height < 500;
      const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('pageerror', (e) => errors.push(`Uncaught: ${e.message}`));
      await page.addInitScript({ path: MOCK_SPEECH });
      // Hold the question bank so the launch screen stays up long enough to inspect it.
      let release!: () => void;
      const gate = new Promise<void>((r) => { release = r; });
      await page.route(/\/data\/questions\.json/, async (route) => { await gate; await route.continue(); });
      await page.goto('/');
      const splash = page.getByTestId('splash');
      await expect(splash.getByRole('status')).toHaveText('Downloading study materials…');
      await page.waitForTimeout(1000); // let the entrance animation finish for the screenshot
      const box = async (sel: string) => (await splash.locator(sel).first().boundingBox())!;
      const title = await box('.launch__title');
      const ribbon = await box('.launch__ribbon');
      const panel = await box('.launch__panel');
      const bar = await box('[role="progressbar"]');
      const tagline = await box('.launch__tagline');
      const figure = await box('.launch__figure');
      // Title, progress and tagline are fully on screen.
      for (const [name, b] of Object.entries({ title, ribbon, panel, bar, tagline })) {
        expect(b.x, `${name} left`).toBeGreaterThanOrEqual(0);
        expect(b.y, `${name} top`).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width, `${name} right`).toBeLessThanOrEqual(width + 0.5);
        expect(b.y + b.height, `${name} bottom`).toBeLessThanOrEqual(height + 0.5);
      }
      // The text blocks do not overlap each other.
      const apart = (a: typeof title, b: typeof title) => a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5 || a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5;
      expect(apart(ribbon, panel), 'ribbon / progress panel').toBe(true);
      expect(apart(panel, tagline), 'progress panel / tagline').toBe(true);
      expect(apart(title, panel), 'title / progress panel').toBe(true);
      // HIMMEL is a good size and centred on his half of the screen (he may be cropped at the sides).
      expect(figure.height, 'HIMMEL height').toBeGreaterThanOrEqual(Math.min(160, height * 0.4));
      const centre = figure.x + figure.width / 2;
      expect(centre).toBeGreaterThan(0);
      expect(centre).toBeLessThan(width);
      const overflowWhileLoading = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflowWhileLoading, 'horizontal overflow on the launch screen (px)').toBeLessThanOrEqual(1);
      await page.screenshot({ path: test.info().outputPath(`splash-${width}x${height}.png`) });

      release();
      await expect(splash).toBeHidden({ timeout: 60_000 });
      await skipOnboarding(page);
      await expect(page.getByText('FUTURE ANNE FRANCINE LOVENARIO RODANILLO, RPm.')).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, 'horizontal overflow (px)').toBeLessThanOrEqual(1);
      await page.screenshot({ path: test.info().outputPath(`app-${width}x${height}.png`) });
      expect(errors, 'console errors').toEqual([]);
      await context.close();
    });
  }
});
