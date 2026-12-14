import type { APIRequestContext, BrowserContext, Page } from '@playwright/test';
import sharp from 'sharp';
import { expect, test } from './fixtures';
import { MOCK_SPEECH, skipOnboarding } from './helpers';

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
      background_color: '#050D24',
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

/** Records every value and label the launch screen shows, from the very first paint. */
const RECORD_SPLASH = () => {
  const seen: { value: string | null; label: string }[] = [];
  (globalThis as unknown as { __splash: typeof seen }).__splash = seen;
  const read = () => {
    const bar = document.querySelector('[data-testid="splash"] [role="progressbar"]');
    const label = document.querySelector('[data-testid="splash"] [role="status"]')?.textContent ?? '';
    if (!bar) return;
    const value = bar.getAttribute('aria-valuenow');
    const last = seen[seen.length - 1];
    if (!last || last.value !== value || last.label !== label) seen.push({ value, label });
  };
  new MutationObserver(read).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
};
const splashLog = (page: Page) => page.evaluate(() => (globalThis as unknown as { __splash: { value: string | null; label: string }[] }).__splash);

/** Slows the network (Chrome DevTools Protocol) so a first launch takes long enough to observe. */
async function slowNetwork(context: BrowserContext, page: Page, bytesPerSecond: number) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: bytesPerSecond, uploadThroughput: -1 });
}

test.describe('launch screen', () => {
  test.skip(({ isMobile }) => isMobile, 'sizes are emulated explicitly below');

  test('first launch: progress follows the real work, then the separate HIMMEL introduction starts', async ({ page, context }) => {
    await page.addInitScript(RECORD_SPLASH);
    await page.addInitScript({ path: MOCK_SPEECH });
    await slowNetwork(context, page, 900 * 1024);
    await page.goto('/');
    const splash = page.getByTestId('splash');
    await expect(splash.locator('img.aflr-splash__logo')).toBeVisible();
    // The launch screen shows the official app icon, not HIMMEL's portrait.
    await expect(splash.locator('img.aflr-splash__logo')).toHaveAttribute('src', '/icons/icon-384.png');
    await expect(splash).toBeHidden({ timeout: 60_000 });
    await expect(page.getByTestId('kyle-intro')).toBeVisible();

    const log = await splashLog(page);
    const labels = [...new Set(log.map((s) => s.label))];
    expect(labels).toEqual(['Loading app…', 'Opening your study space…', 'Checking study materials…', 'Downloading study materials…', 'Saving to this device…', 'Ready'].filter((l) => labels.includes(l)));
    expect(labels).toEqual(expect.arrayContaining(['Downloading study materials…', 'Saving to this device…']));
    const values = log.map((s) => s.value).filter((v): v is string => v !== null).map(Number);
    // Values only move forward, and the download step reports intermediate byte progress.
    for (let i = 1; i < values.length; i++) expect(values[i], `step ${i}: ${JSON.stringify(log)}`).toBeGreaterThanOrEqual(values[i - 1]);
    expect(values.filter((v) => v > 25 && v < 85).length, `intermediate download values: ${values.join(',')}`).toBeGreaterThanOrEqual(3);
  });

  test('returning launch: no download step and no artificial wait', async ({ page }) => {
    await page.addInitScript({ path: MOCK_SPEECH });
    await page.goto('/');
    await expect(page.getByTestId('splash')).toBeHidden({ timeout: 60_000 });
    await page.addInitScript(RECORD_SPLASH);
    const started = Date.now();
    await page.reload();
    await expect(page.getByTestId('splash')).toBeHidden({ timeout: 15_000 });
    const elapsed = Date.now() - started;
    const labels = (await splashLog(page)).map((s) => s.label);
    expect(labels).not.toContain('Downloading study materials…');
    // Generous bound for a loaded CI machine; the point is that nothing waits on a timer.
    expect(elapsed).toBeLessThan(5_000);
  });

  test('the static launch screen shows before the app code has loaded', async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    await page.route(/\/assets\/index-[^/]+\.js$/, async (route) => { await gate; await route.continue(); });
    await page.goto('/', { waitUntil: 'commit' });
    const splash = page.getByTestId('splash');
    await expect(splash.locator('img')).toBeVisible();
    await expect(splash.getByRole('status')).toHaveText('Loading app…');
    // Before the scripts run there is nothing to measure, so the bar is indeterminate (no value).
    await expect(splash.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow', /.*/);
    release();
    await expect(splash).toBeHidden({ timeout: 60_000 });
  });

  test('reduced motion turns the launch animations off', async ({ browser }) => {
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      const context = await browser.newContext({ reducedMotion });
      const page = await context.newPage();
      let release!: () => void;
      const gate = new Promise<void>((r) => { release = r; });
      await page.route(/\/data\/questions\.json/, async (route) => { await gate; await route.continue(); });
      await page.goto('/');
      const logo = page.getByTestId('splash').locator('img.aflr-splash__logo');
      await expect(logo).toBeVisible();
      const animation = await logo.evaluate((el) => getComputedStyle(el).animationName);
      const glow = await page.locator('.aflr-splash__glow').evaluate((el) => getComputedStyle(el).animationName);
      if (reducedMotion === 'reduce') expect([animation, glow]).toEqual(['none', 'none']);
      else expect([animation, glow]).toEqual(['aflr-in', 'aflr-glow']);
      release();
      await context.close();
    }
  });
});

/* ----------------------- Requested screen sizes (Chromium emulation) ----------------------- */

const SIZES = [
  [320, 568], [360, 800], [390, 844], [430, 932], [768, 1024], [1024, 1366], [1280, 800], [1440, 900], [1920, 1080],
] as const;

test.describe('launch screen and brand at the requested sizes', () => {
  test.skip(({ isMobile }) => isMobile, 'sizes are emulated explicitly below');

  for (const [width, height] of SIZES) {
    test(`${width}×${height}: launch screen fits, app starts with no console errors`, async ({ browser }) => {
      const mobile = width < 1024;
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
      await page.waitForTimeout(800); // let the entrance animation finish for the screenshot
      const box = (await splash.locator('img.aflr-splash__logo').boundingBox())!;
      const bar = (await splash.getByRole('progressbar').boundingBox())!;
      for (const b of [box, bar]) {
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.y).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width).toBeLessThanOrEqual(width);
        expect(b.y + b.height).toBeLessThanOrEqual(height);
      }
      expect(box.width).toBeGreaterThanOrEqual(120);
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
