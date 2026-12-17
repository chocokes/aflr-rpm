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
type SplashLog = {
  seen: SplashEntry[]; start: number; out: number | null; removed: number | null; alert: number | null;
  first: string | null; books: string[]; book3d: number | null; sequence: string | null;
};

/**
 * Records every value and label the launch screen shows from the very first paint, when it
 * starts to leave (and is removed), which book it draws (and when the 3D book appears), whether
 * it treats the launch as the first one, and when an error is shown, all on the page's
 * performance.now() clock.
 */
const RECORD_SPLASH = () => {
  const log = {
    seen: [] as { value: string | null; label: string; t: number }[], start: 0, out: null as number | null, removed: null as number | null, alert: null as number | null,
    first: null as string | null, books: [] as string[], book3d: null as number | null, sequence: null as string | null,
  };
  (globalThis as unknown as { __splash: typeof log }).__splash = log;
  const read = () => {
    const el = document.getElementById('aflr-launch');
    const now = performance.now();
    log.start = (window as unknown as { __aflrLaunchStart?: number }).__aflrLaunchStart ?? 0;
    if (!el) { if (log.seen.length && log.removed === null) log.removed = now; return; }
    if (log.out === null && el.classList.contains('launch--out')) log.out = now;
    if (log.alert === null && el.querySelector('[role="alert"]')) log.alert = now;
    if (el.dataset.firstLaunch && el.dataset.firstLaunch !== 'unknown') log.first = el.dataset.firstLaunch;
    const book = el.dataset.book ?? '';
    if (log.books[log.books.length - 1] !== book) log.books.push(book);
    if (log.book3d === null && book === '3d') log.book3d = now;
    if (el.dataset.bookSequence) log.sequence = el.dataset.bookSequence;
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

/** Reads a row of the app's own IndexedDB meta table (the first-launch and onboarding records). */
const readMeta = <T,>(page: Page, key: string) => page.evaluate((k) => new Promise<T | undefined>((resolve, reject) => {
  const req = indexedDB.open('aflr-rpm');
  req.onerror = () => reject(req.error);
  req.onsuccess = () => {
    const idb = req.result;
    const get = idb.transaction('meta', 'readonly').objectStore('meta').get(k);
    get.onsuccess = () => { idb.close(); resolve((get.result as { value?: T } | undefined)?.value); };
    get.onerror = () => { idb.close(); reject(get.error); };
  };
}), key);
type LaunchRecord = { hasCompletedFirstLaunch: boolean; firstSeenAt?: string; completedAt?: string };
type OnboardingRecord = { introCompletedAt?: string; introSkipped?: boolean };

/** Slows the network (Chrome DevTools Protocol) so a first launch takes long enough to observe. */
async function slowNetwork(context: BrowserContext, page: Page, bytesPerSecond: number) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: bytesPerSecond, uploadThroughput: -1 });
}

/** Opens the app once with the minimum shortened (the default in tests), so this device has had its first launch. */
async function completeFirstLaunch(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('splash')).toBeHidden({ timeout: 60_000 });
  await expect.poll(async () => (await readMeta<LaunchRecord>(page, 'launch'))?.hasCompletedFirstLaunch).toBe(true);
}

/** Checks a launch that is not the first: the 5-second minimum, then into the app. */
async function expectReturningLaunch(page: Page) {
  const splash = page.getByTestId('splash');
  await expect(splash).toHaveAttribute('data-first-launch', 'false', { timeout: 15_000 });
  await expect(splash).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('#aflr-launch')).toHaveCount(0);
  const log = await splashLog(page);
  expect(log.first).toBe('false');
  expect(log.out! - log.start, 'returning launch: at least 5 s').toBeGreaterThanOrEqual(5000);
  // Generous bound for a loaded machine: it waits for the minimum, not much longer (and never the 10 s welcome).
  expect(log.out! - log.start, 'returning launch: not much longer than 5 s').toBeLessThan(6500);
  return log;
}

const STEPS = ['Preparing your journey…', 'Opening your study space…', 'Checking study materials…', 'Downloading study materials…', 'Saving to this device…', 'Ready'];

type BookSample = { phase: string; t: number; open: number; frontAngle: number; reveal: number; glow: number; pageTurns: number[]; out: number; frames: number; sequence: string; now: number };
type BookTrace = { samples: BookSample[]; phases: { phase: string; t: number }[]; sequence: string | null; tier: string | null };

/**
 * Samples the 3D book's debug state (enabled by localStorage 'aflr-debug-launch') on every
 * animation frame until the launch screen has gone, so the trace survives the scene unmounting.
 */
const TRACE_BOOK = () => {
  try { localStorage.setItem('aflr-debug-launch', '1'); } catch { return; }
  const trace = { samples: [] as unknown[], phases: [] as unknown[], sequence: null as string | null, tier: null as string | null };
  (globalThis as unknown as { __bookTrace: typeof trace }).__bookTrace = trace;
  type St = { phase: string; t: number; open: number; frontAngle: number; reveal: number; glow: number; pageTurns: number[]; out: number; frames: number; sequence: string; tier: string; phases: unknown[] };
  const tick = () => {
    const st = (globalThis as unknown as { __aflrBook?: { state: () => St } }).__aflrBook?.state();
    if (st) {
      trace.samples.push({ phase: st.phase, t: st.t, open: st.open, frontAngle: st.frontAngle, reveal: st.reveal, glow: st.glow, pageTurns: st.pageTurns, out: st.out, frames: st.frames, sequence: st.sequence, now: performance.now() });
      trace.phases = st.phases; trace.sequence = st.sequence; trace.tier = st.tier;
    }
    if (document.readyState === 'loading' || document.getElementById('aflr-launch')) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};
const bookTrace = (page: Page) => page.evaluate(() => (globalThis as unknown as { __bookTrace: BookTrace }).__bookTrace);

/** Checks a full 3D book trace: closed → awakening → opening → revelation → open, and it stays open. */
function expectBookOpened(trace: BookTrace, sequence: 'full' | 'short') {
  expect(trace.sequence).toBe(sequence);
  expect(trace.phases.map((p) => p.phase), JSON.stringify(trace.phases)).toEqual(['closed', 'awakening', 'opening', 'revelation', 'idle', 'transition'].slice(0, trace.phases.length));
  expect(trace.phases.map((p) => p.phase)).toEqual(expect.arrayContaining(['closed', 'awakening', 'opening', 'revelation', 'idle']));
  const s = trace.samples;
  expect(s.length, 'frames sampled').toBeGreaterThan(5);
  // It starts closed.
  expect(s[0].open).toBe(0);
  expect(s[0].frontAngle).toBeLessThan(0.05);
  // The cover only ever opens (no snapping shut), and the book is fully open by the idle phase.
  const before = s.filter((x) => x.phase !== 'transition');
  for (let i = 1; i < before.length; i++) expect(before[i].open, `open at sample ${i}`).toBeGreaterThanOrEqual(before[i - 1].open - 1e-6);
  const idle = s.filter((x) => x.phase === 'idle');
  expect(idle.length, 'idle frames').toBeGreaterThan(0);
  for (const x of idle) {
    expect(x.open).toBeCloseTo(1, 5);
    expect(x.frontAngle, 'front cover lies open (π − 0.2 rad)').toBeGreaterThan(Math.PI - 0.2 - 0.02);
    expect(x.reveal, 'the word is revealed').toBeCloseTo(1, 5);
  }
  // The Ψ lights up as the book awakens (dim while closed), and the loose pages turn during the opening.
  expect(Math.max(...s.filter((x) => x.phase === 'closed').map((x) => x.glow), 0), 'Ψ dim while closed').toBeLessThan(0.2);
  expect(Math.max(...s.filter((x) => x.phase !== 'closed').map((x) => x.glow)), 'Ψ glow once awake').toBeGreaterThan(0.9);
  expect(Math.max(...s.flatMap((x) => x.pageTurns)), 'loose pages turned').toBeGreaterThan(0.9);
  // Drawn frames keep coming (the scene is animating, not a still picture).
  expect(s[s.length - 1].frames - s[0].frames).toBeGreaterThan(5);
}

test.describe('launch screen', () => {
  test.skip(({ isMobile }) => isMobile, 'sizes are emulated explicitly below');

  test('1. fresh installation: the opening book, real progress, at least 10 seconds, then the HIMMEL introduction', async ({ page, context }) => {
    await page.addInitScript(REAL_LAUNCH);
    await page.addInitScript(RECORD_SPLASH);
    await page.addInitScript({ path: MOCK_SPEECH });
    await slowNetwork(context, page, 900 * 1024);
    await page.goto('/');
    const splash = page.getByTestId('splash');
    await expect(splash.getByRole('img', { name: 'A magical Psychology book opening to reveal the word Psychometrician' })).toBeVisible();
    await expect(splash).toHaveAttribute('data-first-launch', 'true');
    await expect(splash.locator('img')).toHaveCount(0); // no HIMMEL picture on the launch screen any more
    await expect(splash.locator('.launch__title')).toHaveText('AFLR RPm');
    await expect(splash.locator('.launch__ribbon')).toContainText('The RPm Journey');
    await expect(splash.locator('.launch__heading')).toHaveText('Loading for the Future RPm…');
    await expect(splash.locator('.launch__tagline')).toHaveText('Your journey to becoming a Registered Psychometrician.');
    // The app underneath cannot be reached while the launch screen is up.
    await expect(page.locator('#root')).toHaveAttribute('inert', '');
    // Not marked as completed while it is still playing.
    expect((await readMeta<LaunchRecord>(page, 'launch'))?.hasCompletedFirstLaunch).toBe(false);
    await expect(splash).toBeHidden({ timeout: 60_000 });
    await expect(page.getByTestId('kyle-intro')).toBeVisible();
    await expect(page.locator('#aflr-launch')).toHaveCount(0);
    await expect(page.locator('#root')).not.toHaveAttribute('inert', /.*/);

    const log = await splashLog(page);
    expect(log.first).toBe('true');
    const labels = [...new Set(log.seen.map((s) => s.label))];
    expect(labels).toEqual(STEPS.filter((l) => labels.includes(l)));
    expect(labels).toEqual(expect.arrayContaining(['Preparing your journey…', 'Downloading study materials…', 'Saving to this device…', 'Ready']));
    const values = log.seen.map((s) => s.value).filter((v): v is string => v !== null).map(Number);
    // Values only move forward, the download step reports intermediate byte progress, and the
    // bar reads 100 only once the work is done ("Ready").
    for (let i = 1; i < values.length; i++) expect(values[i], `step ${i}: ${JSON.stringify(log.seen)}`).toBeGreaterThanOrEqual(values[i - 1]);
    expect(values.filter((v) => v > 25 && v < 85).length, `intermediate download values: ${values.join(',')}`).toBeGreaterThanOrEqual(3);
    for (const e of log.seen) if (e.value === '100') expect(e.label).toBe('Ready');
    // At least 10 seconds on screen, never before the work finished, and not much after both.
    const ready = log.seen.find((s) => s.label === 'Ready')!;
    expect(log.out! - log.start, 'first launch: at least 10 s').toBeGreaterThanOrEqual(10_000);
    expect(log.out!).toBeGreaterThanOrEqual(ready.t);
    expect(log.out! - Math.max(log.start + 10_000, ready.t), 'leaves once both are done').toBeLessThan(1500);
    // The first launch is recorded on this device; the HIMMEL introduction has its own record and is not marked.
    const rec = await readMeta<LaunchRecord>(page, 'launch');
    expect(rec?.hasCompletedFirstLaunch).toBe(true);
    expect(rec?.completedAt).toBeTruthy();
    expect((await readMeta<OnboardingRecord>(page, 'onboarding'))?.introCompletedAt).toBeUndefined();
  });

  test('2 and 6. refresh after the first launch: 5 seconds, and the HIMMEL introduction still appears until it is finished', async ({ page }) => {
    await page.addInitScript(REAL_LAUNCH);
    await page.addInitScript(RECORD_SPLASH);
    await page.addInitScript({ path: MOCK_SPEECH });
    await page.goto('/');
    await expect(page.getByTestId('splash')).toHaveAttribute('data-first-launch', 'true');
    await expect(page.getByTestId('splash')).toBeHidden({ timeout: 60_000 });
    const firstLog = await splashLog(page);
    expect(firstLog.out! - firstLog.start, 'first launch: at least 10 s').toBeGreaterThanOrEqual(10_000);
    await expect(page.getByTestId('kyle-intro')).toBeVisible();

    // Refresh before finishing the introduction: the short launch, then the introduction again.
    await page.reload();
    let log = await expectReturningLaunch(page);
    expect(log.seen.map((s) => s.label)).not.toContain('Downloading study materials…');
    const ready = log.seen.find((s) => s.label === 'Ready')!;
    expect(ready.t - log.start, 'start-up work finished well inside the minimum').toBeLessThan(4000);
    expect(log.removed! - log.out!, 'fade length').toBeLessThan(2500);
    await expect(page.getByTestId('kyle-intro')).toBeVisible();

    // Finish (skip) the introduction: the next refresh is the short launch straight into the app.
    await skipOnboarding(page);
    expect((await readMeta<OnboardingRecord>(page, 'onboarding'))?.introCompletedAt).toBeTruthy();
    await page.reload();
    log = await expectReturningLaunch(page);
    await expect(page.getByTestId('app-top-bar')).toBeVisible();
    await expect(page.getByTestId('kyle-intro')).toHaveCount(0);
  });

  test('3. closing and reopening the app: 5 seconds', async ({ context, page }) => {
    await completeFirstLaunch(page);
    await page.close();
    // Every page closed, the same browser profile opens the app again (as reopening an installed PWA does).
    const again = await context.newPage();
    await again.addInitScript(REAL_LAUNCH);
    await again.addInitScript(RECORD_SPLASH);
    await again.addInitScript({ path: MOCK_SPEECH });
    await again.goto('/');
    await expectReturningLaunch(again);
    await expect(again.getByTestId('kyle-intro')).toBeVisible();
  });

  test('4. reopening offline: 5 seconds, from the cached files', async ({ context, page }) => {
    await completeFirstLaunch(page);
    // The service worker installs and precaches the app (it does not claim open pages), then a reload puts the page under it.
    await page.waitForFunction(async () => !!(await navigator.serviceWorker.ready).active, null, { timeout: 60_000 });
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30_000 });
    await expect(page.getByTestId('splash')).toBeHidden({ timeout: 30_000 });
    await context.setOffline(true);
    await page.addInitScript(REAL_LAUNCH);
    await page.addInitScript(RECORD_SPLASH);
    await page.reload();
    const log = await expectReturningLaunch(page);
    expect(log.seen.find((s) => s.label === 'Ready'), 'start-up finished offline').toBeTruthy();
    await expect(page.getByTestId('kyle-intro')).toBeVisible();
    await skipOnboarding(page);
    await expect(page.getByText('FUTURE ANNE FRANCINE LOVENARIO RODANILLO, RPm.')).toBeVisible();
    await context.setOffline(false);
  });

  test('5. a slow start keeps the launch screen up past the 10-second minimum, until the work has finished', async ({ page }) => {
    await page.addInitScript(REAL_LAUNCH);
    await page.addInitScript(RECORD_SPLASH);
    await page.addInitScript({ path: MOCK_SPEECH });
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    await page.route(/\/data\/questions\.json/, async (route) => { await gate; await route.continue(); });
    await page.goto('/');
    const splash = page.getByTestId('splash');
    await expect(splash.getByRole('status')).toHaveText('Downloading study materials…');
    await page.waitForFunction(() => performance.now() > 11_500, null, { timeout: 20_000 });
    // Past the minimum: still up, still saying what it is doing, and the bar is not at 100.
    await expect(splash).toBeVisible();
    await expect(splash).not.toHaveClass(/launch--out/);
    await expect(splash.getByRole('status')).toHaveText('Downloading study materials…');
    expect(Number(await splash.getByRole('progressbar').getAttribute('aria-valuenow'))).toBeLessThan(100);
    expect((await readMeta<LaunchRecord>(page, 'launch'))?.hasCompletedFirstLaunch).toBe(false);
    release();
    await expect(splash).toBeHidden({ timeout: 60_000 });
    const log = await splashLog(page);
    const ready = log.seen.find((s) => s.label === 'Ready')!;
    expect(log.out!).toBeGreaterThanOrEqual(ready.t);
    expect(log.out! - ready.t, 'leaves as soon as the work is done').toBeLessThan(1500);
  });

  test('7. deleting all data on this device brings back the first launch (10 seconds)', async ({ page }) => {
    await page.addInitScript({ path: MOCK_SPEECH });
    await completeFirstLaunch(page);
    await skipOnboarding(page);
    await page.goto('/settings');
    await expect(page.getByTestId('splash')).toBeHidden({ timeout: 20_000 });
    await page.addInitScript(REAL_LAUNCH);
    await page.addInitScript(RECORD_SPLASH);
    await page.getByRole('button', { name: 'Delete all data on this device' }).click();
    await page.getByLabel('Type DELETE to confirm').fill('DELETE');
    await page.getByRole('button', { name: 'Delete everything' }).click();
    const splash = page.getByTestId('splash');
    await expect(splash).toHaveAttribute('data-first-launch', 'true', { timeout: 20_000 });
    await expect(splash).toBeHidden({ timeout: 60_000 });
    const log = await splashLog(page);
    expect(log.out! - log.start, 'first launch again: at least 10 s').toBeGreaterThanOrEqual(10_000);
    await expect(page.getByTestId('kyle-intro')).toBeVisible();
    expect((await readMeta<LaunchRecord>(page, 'launch'))?.hasCompletedFirstLaunch).toBe(true);
  });

  test('7b. clearing the site data in the browser also brings back the first launch', async ({ context, page }) => {
    await completeFirstLaunch(page);
    const cdp = await context.newCDPSession(page);
    await page.goto('about:blank');
    await cdp.send('Storage.clearDataForOrigin', { origin: 'http://localhost:4173', storageTypes: 'all' });
    await page.addInitScript(RECORD_SPLASH);
    await page.goto('/');
    await expect(page.getByTestId('splash')).toHaveAttribute('data-first-launch', 'true', { timeout: 20_000 });
    await expect(page.getByTestId('splash')).toBeHidden({ timeout: 60_000 });
    expect((await splashLog(page)).first).toBe('true');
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
    // A failed setup is not a completed first launch.
    expect((await readMeta<LaunchRecord>(page, 'launch'))?.hasCompletedFirstLaunch).toBe(false);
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
    await expect(splash.getByRole('img', { name: /magical Psychology book/ })).toBeVisible();
    await expect(splash).toHaveAttribute('data-book', 'pending');
    await expect(splash.locator('.launch__title')).toBeVisible();
    await expect(splash.getByRole('status')).toHaveText('Preparing your journey…');
    // Before the scripts run there is nothing to measure, so the bar is indeterminate (no value).
    await expect(splash.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow', /.*/);
    release();
    await expect(splash).toBeHidden({ timeout: 60_000 });
  });

  test('reduced motion (system or in-app setting) turns the launch animations off and shows the still open book', async ({ browser }) => {
    const probe = ['.launch__spark--1', '.launch__bfly--1 .launch__wing', '.launch__cloud--1', '.launch__minibook--1', '.launch__aura', '[data-launch="bar"]'];
    for (const mode of ['no-preference', 'reduce', 'app-setting'] as const) {
      const context = await browser.newContext({ reducedMotion: mode === 'reduce' ? 'reduce' : 'no-preference' });
      const page = await context.newPage();
      if (mode === 'app-setting') await page.addInitScript(() => localStorage.setItem('aflr-reduce-motion', '1'));
      await page.route(/\/assets\/index-[^/]+\.js$/, () => { /* keep the static launch screen */ });
      await page.goto('/', { waitUntil: 'commit' });
      const splash = page.getByTestId('splash');
      await expect(splash.locator('.launch__title')).toBeVisible();
      const names = await page.evaluate((sels) => sels.map((q) => getComputedStyle(document.querySelector(q)!).animationName), probe);
      if (mode === 'no-preference') {
        expect(names).toEqual(['l-sparkle', 'l-flap', 'l-drift', 'l-bob', 'l-aura', 'l-busy']);
        await expect(splash.locator('.lbook')).toBeHidden(); // the book waits for its opening
      } else {
        expect(names, mode).toEqual(Array(6).fill('none'));
        // Already open, with the word showing, before any script has run.
        await expect(splash.locator('.lbook__open')).toBeVisible();
        await expect(splash.locator('.lbook__cover')).toBeHidden();
        expect(await splash.locator('.lbook__ink').evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
      }
      await context.close();
    }
  });

  test('reduced motion with the app running: the still book, no 3D scene', async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.addInitScript(REAL_LAUNCH);
    await page.addInitScript({ path: MOCK_SPEECH });
    await page.goto('/');
    const splash = page.getByTestId('splash');
    await expect(splash).toHaveAttribute('data-book', 'static');
    await page.waitForTimeout(2000);
    await expect(splash).toHaveAttribute('data-book', 'static');
    await expect(splash.locator('#aflr-launch-3d canvas')).toHaveCount(0);
    await expect(splash.locator('.lbook__open')).toBeVisible();
    await expect(splash).toBeHidden({ timeout: 30_000 });
    await context.close();
  });

  test('desktop: the 3D book opens (closed → awakening → opening → revelation → open), stays open, then fades into the app', async ({ page }) => {
    await page.addInitScript(REAL_LAUNCH);
    await page.addInitScript(RECORD_SPLASH);
    await page.addInitScript(TRACE_BOOK);
    await page.addInitScript({ path: MOCK_SPEECH });
    await page.goto('/');
    const splash = page.getByTestId('splash');
    await expect(splash).toHaveAttribute('data-book', '3d', { timeout: 8_000 });
    await expect(splash.locator('#aflr-launch-3d canvas')).toBeVisible();
    await expect(splash).toBeHidden({ timeout: 30_000 });
    let trace = await bookTrace(page);
    expectBookOpened(trace, 'full');
    let log = await splashLog(page);
    expect(log.first).toBe('true');
    expect(log.books, 'no fallback during the launch').toEqual(['pending', '3d']);
    expect(log.book3d! - log.start, 'the 3D book appears early').toBeLessThan(4500);
    expect(log.out! - log.start).toBeGreaterThanOrEqual(10_000);
    expect(log.out! - log.start).toBeLessThan(11_500);
    // The burst and fade: the transition phase was reached and the book stayed open through it.
    expect(trace.samples.some((x) => x.phase === 'transition' && x.out > 0)).toBe(true);
    for (const x of trace.samples.filter((y) => y.phase === 'transition')) expect(x.open).toBeCloseTo(1, 5);
    // The full opening played (longer than any short one, 2.9 s at most) and the book then held
    // open until the end (at least 1.6 s of the 10 seconds).
    const idleAt = trace.phases.find((p) => p.phase === 'idle')!;
    const leaveAt = trace.phases.find((p) => p.phase === 'transition')!;
    expect(idleAt.t, 'the full sequence (3.15 s at its shortest), not the short one').toBeGreaterThan(3.1);
    expect(leaveAt.t - idleAt.t, 'held open before leaving').toBeGreaterThan(1.5);
    // The scene is gone with the launch screen.
    await expect(page.locator('#aflr-launch-3d canvas')).toHaveCount(0);
    expect(await page.evaluate(() => '__aflrBook' in window)).toBe(false);

    // A later launch: the same book with the shorter opening, 5 seconds in all.
    await page.reload();
    await expect(splash).toHaveAttribute('data-book', '3d', { timeout: 8_000 });
    log = await expectReturningLaunch(page);
    trace = await bookTrace(page);
    expectBookOpened(trace, 'short');
    // Phase changes are logged on the first frame after them: allow for slow software-WebGL frames.
    expect(trace.phases.find((p) => p.phase === 'idle')!.t, 'short opening (2.9 s at most)').toBeLessThanOrEqual(2.9 + 0.5);
    expect(log.books).toEqual(['pending', '3d']);
  });

  test('without WebGL: the CSS book still opens on its spine (full sequence on the first launch)', async ({ page }) => {
    await page.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        if (/webgl/i.test(type)) return null;
        return (get as (...a: unknown[]) => RenderingContext | null).call(this, type, ...rest);
      } as typeof HTMLCanvasElement.prototype.getContext;
    });
    await page.addInitScript(REAL_LAUNCH);
    await page.addInitScript(RECORD_SPLASH);
    await page.addInitScript({ path: MOCK_SPEECH });
    await page.goto('/');
    const splash = page.getByTestId('splash');
    await expect(splash).toHaveAttribute('data-book', 'css');
    await expect(splash).toHaveAttribute('data-book-sequence', 'full');
    // The cover's rotation about its spine (the Y axis): cos and sin of the angle.
    const cover = splash.locator('.lbook__cover');
    const turn = () => cover.evaluate((e) => {
      const m = new DOMMatrix(getComputedStyle(e).transform);
      return { cos: m.m11, sin: -m.m13 };
    });
    expect((await turn()).cos, 'closed at the start').toBeCloseTo(1, 3);
    // Opens on its spine: it passes through the upright middle (−90°) and ends open on the left (−180°).
    await expect.poll(async () => (await turn()).sin, { timeout: 9_000, intervals: [80] }).toBeLessThan(-0.7);
    await expect.poll(async () => (await turn()).cos, { timeout: 9_000, intervals: [100] }).toBeLessThan(-0.999);
    await expect(splash.locator('.lbook__ink')).toHaveCSS('opacity', '1', { timeout: 9_000 });
    await expect(splash.locator('#aflr-launch-3d canvas')).toHaveCount(0);
    await expect(splash).toBeHidden({ timeout: 30_000 });
    const log = await splashLog(page);
    expect(log.out! - log.start).toBeGreaterThanOrEqual(10_000);
    expect(log.books).toEqual(['pending', 'css']);
  });

  test('phone: the launch screen downloads no 3D model or AI model files', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const models: string[] = [];
    page.on('request', (r) => { if (/\.(glb|gltf|gguf|onnx|safetensors)(\?|$)|huggingface/i.test(r.url())) models.push(r.url()); });
    await page.addInitScript(REAL_LAUNCH);
    await page.addInitScript({ path: MOCK_SPEECH });
    await page.goto('/');
    const splash = page.getByTestId('splash');
    await expect(splash).toHaveAttribute('data-state', 'ready', { timeout: 15_000 });
    await expect(splash).toBeHidden({ timeout: 20_000 });
    expect(models).toEqual([]);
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
      await expect(splash).toHaveAttribute('data-book', 'css');
      await page.waitForTimeout(3500); // let the (shortened) opening finish for the screenshot
      const box = async (sel: string) => (await splash.locator(sel).first().boundingBox())!;
      const title = await box('.launch__title');
      const ribbon = await box('.launch__ribbon');
      const panel = await box('.launch__panel');
      const bar = await box('[role="progressbar"]');
      const tagline = await box('.launch__tagline');
      const book = await box('.lbook');
      const hero = await box('.launch__hero');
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
      expect(apart(book, panel), 'book / progress panel').toBe(true);
      // The book (the CSS book here: tests shorten the minimum, too short for the 3D scene) is a
      // good size, fully on screen and centred.
      expect(book.height, 'book height').toBeGreaterThanOrEqual(Math.min(150, height * 0.28));
      expect(book.x, 'book left').toBeGreaterThanOrEqual(-0.5);
      expect(book.x + book.width, 'book right').toBeLessThanOrEqual(width + 0.5);
      expect(Math.abs(book.x + book.width / 2 - (hero.x + hero.width / 2)), 'book centred in its area').toBeLessThan(hero.width * 0.06);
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
