import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { MOCK_SPEECH, readMeta, REAL_LAUNCH, skipOnboarding } from './helpers';

/**
 * The recommendation to use Google Chrome or Safari, in every kind of browser it tells apart.
 *
 * These are emulations: Chromium with another browser's user agent, screen and touch. They check
 * what AFLR RPm decides, shows and saves. They cannot check what the real Facebook, Messenger,
 * Chrome or Safari apps do after the button is tapped: that needs the real devices.
 */

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.122 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const phone = { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true };
const tablet = { viewport: { width: 820, height: 1090 }, isMobile: true, hasTouch: true };
const desk = { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false };

const UA = {
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  chromeDesktop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  safariIPhone: `${IPHONE} Version/17.5 Mobile/15E148 Safari/604.1`,
  safariIPad: `${MAC} Version/17.5 Safari/605.1.15`, // an iPad says it is a Mac; its touch screen gives it away
  safariMac: `${MAC} Version/17.5 Safari/605.1.15`,
  facebookAndroid: `${ANDROID} [FB_IAB/FB4A;FBAV/470.0.0.40.84;]`,
  facebookIPhone: `${IPHONE} Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.36.100;FBDV/iPhone14,5;FBMD/iPhone]`,
  messengerAndroid: `${ANDROID} [FB_IAB/Orca-Android;FBAV/465.0.0.44.108;]`,
  messengerIPhone: `${IPHONE} Mobile/15E148 [FBAN/MessengerForiOS;FBAV/465.0.0.40.109;FBDV/iPhone14,5]`,
  unknownApp: ANDROID,
  samsung: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0',
  firefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0',
};
type Launch = { hasCompletedFirstLaunch: boolean };
type Browser = { browserReminderCompleted: boolean; lastConfirmedBrowser?: string; browserRecommendationVersion: number; continuedIn?: string };

const reminder = (page: Page) => page.getByTestId('browser-reminder');
const primary = (page: Page) => page.getByTestId('browser-open');
const steps = (page: Page) => page.getByTestId('browser-steps');
const topBar = (page: Page) => page.getByTestId('app-top-bar');
const browserRecord = (page: Page) => readMeta<Browser>(page, 'browserReminder');

/** Counts, on every drawn frame, what is on screen: the recommendation, the launch screen, HIMMEL's introduction. */
const FRAMES = () => {
  const f = { reminder: 0, launch: 0, intro: 0 };
  (globalThis as unknown as { __frames: typeof f }).__frames = f;
  const look = () => {
    const l = document.getElementById('aflr-launch');
    if (l && getComputedStyle(l).display !== 'none' && getComputedStyle(l).visibility !== 'hidden') f.launch++;
    if (document.querySelector('.browser-reminder')) f.reminder++;
    if (document.querySelector('[data-testid="kyle-intro"]')) f.intro++;
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
};
const frames = (page: Page) => page.evaluate(() => (globalThis as unknown as { __frames: { reminder: number; launch: number; intro: number } }).__frames);

/** Pretends the page was covered by another app for a moment, as when Android switches to Chrome. */
const cover = (page: Page, on: boolean) => page.evaluate((hidden) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  document.dispatchEvent(new Event('visibilitychange'));
}, on);

async function start(page: Page, path = '/subjects') {
  // An iPad reports five touch points and a Mac none; the emulation reports one.
  await page.addInitScript(() => { if (navigator.maxTouchPoints === 1) Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 }); });
  await page.addInitScript({ path: MOCK_SPEECH });
  await page.addInitScript(FRAMES);
  await page.goto(path);
}

/* ------------------------------------------------------------------ Chrome and Safari */
for (const [name, device, id] of [
  ['Android Chrome', { ...phone, userAgent: UA.chromeAndroid }, 'chrome-android'],
  ['iPhone Safari', { ...phone, userAgent: UA.safariIPhone }, 'safari-iphone'],
  ['iPad Safari', { ...tablet, userAgent: UA.safariIPad }, 'safari-ipad'],
  ['Mac Safari', { ...desk, userAgent: UA.safariMac }, 'safari-mac'],
  ['desktop Chrome', { ...desk, userAgent: UA.chromeDesktop }, 'chrome-computer'],
] as const) {
  test.describe(name, () => {
    test.use(device);
    test('first launch: no recommendation, the usual start, then Subjects; none on refresh, navigation or reopening', async ({ page, context }) => {
      await start(page);
      await expect(page.getByTestId('kyle-intro')).toBeVisible();
      const first = await frames(page);
      expect(first.reminder).toBe(0);
      expect(first.launch, 'the launch screen shows as before').toBeGreaterThan(0);
      await expect.poll(() => browserRecord(page)).toMatchObject({ browserReminderCompleted: true, lastConfirmedBrowser: id, browserRecommendationVersion: 1 });
      await skipOnboarding(page);
      await expect(page, 'back on the page the link was for').toHaveURL(/\/subjects$/);
      await expect(page.locator('h1', { hasText: 'Subjects' })).toBeVisible();

      await page.reload();
      await expect(topBar(page)).toBeVisible();
      await page.waitForTimeout(400);
      expect(await frames(page)).toEqual({ reminder: 0, launch: 0, intro: 0 });

      await page.evaluate(() => { history.pushState({}, '', '/planner'); dispatchEvent(new PopStateEvent('popstate')); });
      await expect(page.locator('h1').first()).toContainText(/planner/i);
      expect((await frames(page)).reminder).toBe(0);

      await page.close();
      const again = await context.newPage();
      await start(again);
      await expect(topBar(again)).toBeVisible();
      const later = await frames(again);
      expect(later.reminder).toBe(0);
      expect(later.intro).toBe(0);
    });
  });
}

/* ------------------------------------------------------------------ in-app browsers */
for (const [name, device, id, note] of [
  ['Facebook on Android', { ...phone, userAgent: UA.facebookAndroid }, 'facebook-android', 'in-app browser (Facebook)'],
  ['Facebook on iPhone', { ...phone, userAgent: UA.facebookIPhone }, 'facebook-iphone', 'in-app browser (Facebook)'],
  ['Messenger on Android', { ...phone, userAgent: UA.messengerAndroid }, 'messenger-android', 'in-app browser (Messenger)'],
  ['Messenger on iPhone', { ...phone, userAgent: UA.messengerIPhone }, 'messenger-iphone', 'in-app browser (Messenger)'],
  ['an unknown app on Android', { ...phone, userAgent: UA.unknownApp }, 'embedded-android', 'in-app browser.'],
] as const) {
  test.describe(name, () => {
    test.use(device);
    test('first launch: the recommendation comes first; staying starts the app as usual and is remembered', async ({ page, context }) => {
      const downloads: string[] = [];
      page.on('request', (r) => { if (r.url().includes('/data/')) downloads.push(r.url()); });
      await start(page);
      await expect(reminder(page)).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Keep Your RPm Journey Safe!' })).toBeVisible();
      await expect(page.getByTestId('browser-in-app')).toContainText(note);
      await expect(primary(page)).toHaveText('OPEN IN CHROME / SAFARI');
      await expect(page.getByTestId('browser-how')).toHaveText('HOW TO OPEN MANUALLY');
      await expect(page.getByTestId('browser-privacy')).toContainText('Browser storage can differ between browsers');
      await expect(page.getByTestId('browser-records'), 'no records here yet').toHaveCount(0);

      // Nothing else has started: no launch screen, introduction, download or launch record.
      const f = await frames(page);
      expect([f.launch, f.intro]).toEqual([0, 0]);
      expect(downloads).toEqual([]);
      expect(await readMeta(page, 'launch')).toBeUndefined();
      expect(await browserRecord(page), 'nothing is recorded as confirmed').toBeUndefined();

      // A refresh before choosing: the recommendation again, still without a launch screen.
      await page.reload();
      await expect(reminder(page)).toBeVisible();
      expect((await frames(page)).launch).toBe(0);

      await page.getByTestId('browser-continue').click();
      await expect(reminder(page)).toHaveCount(0);
      await expect(page.getByTestId('kyle-intro')).toBeVisible({ timeout: 20_000 });
      expect((await frames(page)).launch, 'the first launch still gets its launch screen').toBeGreaterThan(0);
      const rec = await browserRecord(page);
      expect(rec).toMatchObject({ browserReminderCompleted: true, continuedIn: id });
      expect(rec!.lastConfirmedBrowser).toBeUndefined();
      await skipOnboarding(page);
      await expect(page).toHaveURL(/\/subjects$/);

      await page.reload();
      await expect(topBar(page)).toBeVisible();
      await page.waitForTimeout(400);
      expect(await frames(page)).toEqual({ reminder: 0, launch: 0, intro: 0 });
      await page.close();
      const again = await context.newPage(); // sessionStorage is gone: only the database remembers
      await start(again);
      await expect(topBar(again)).toBeVisible();
      expect((await frames(again)).reminder).toBe(0);
    });
  });
}

/* ------------------------------------------------------------------ other browsers: polite, never blocking */
for (const [name, device, id, shown] of [
  ['Edge on Windows', { ...desk, userAgent: UA.edge }, 'other-computer', 'Microsoft Edge'],
  ['Firefox on Windows', { ...desk, userAgent: UA.firefox }, 'other-computer', 'Firefox'],
  ['Samsung Internet', { ...phone, userAgent: UA.samsung }, 'other-android', 'Samsung Internet'],
] as const) {
  test.describe(name, () => {
    test.use(device);
    test('a recommendation that one click passes, and again from Settings', async ({ page }) => {
      await start(page);
      await expect(page.getByTestId('browser-current')).toHaveText(`You are using ${shown}.`);
      await page.getByTestId('browser-continue').click();
      await skipOnboarding(page);
      expect(await browserRecord(page)).toMatchObject({ continuedIn: id });

      await page.goto('/settings#storage');
      const row = page.getByTestId('browser-status-row');
      await expect(row).toContainText(`Opened in ${shown}: Google Chrome is recommended`);
      await row.getByRole('button').click();
      await expect(reminder(page)).toBeVisible();
      await expect(page.locator('#root')).toHaveAttribute('inert', '');
      await page.keyboard.press('Escape');
      await expect(reminder(page)).toHaveCount(0);
      await expect(page.locator('#root')).not.toHaveAttribute('inert', '');
      await expect(row, 'the page underneath was not touched').toBeVisible();
    });
  });
}

/* ------------------------------------------------------------------ opening the real browser */
test.describe('Android: opening Chrome', () => {
  test.use({ ...phone, userAgent: UA.messengerAndroid });

  test('the documented link to exactly the Subjects page; blocked: says so and shows the steps', async ({ page, context }) => {
    await start(page);
    const href = await primary(page).getAttribute('href');
    expect(href).toBe('intent://localhost:4173/subjects#Intent;scheme=http;package=com.android.chrome;S.browser_fallback_url=http%3A%2F%2Flocalhost%3A4173%2Fsubjects%23open-in-browser;end');
    // Every attempt, counted where it happens: the click's own navigation.
    await page.evaluate(() => {
      const w = window as unknown as { __tries: number };
      w.__tries = 0;
      addEventListener('click', (e) => { if (!e.defaultPrevented && (e.target as Element).closest('a[href^="intent:"]')) w.__tries++; });
    });
    await expect(steps(page)).toBeHidden();
    await primary(page).click();
    await expect(reminder(page)).toHaveAttribute('data-attempt', 'opening');
    await expect(page.getByTestId('browser-status')).toHaveText('Asking your device to open Google Chrome…');
    await primary(page).click({ force: true }); // impatient second tap: no second attempt
    expect(await page.evaluate(() => (window as unknown as { __tries: number }).__tries)).toBe(1);
    // This browser has no Chrome to open, like an app that blocks the link.
    await expect(reminder(page)).toHaveAttribute('data-attempt', 'unconfirmed', { timeout: 5000 });
    await expect(page.getByTestId('browser-answer')).toContainText('could not confirm that Google Chrome opened');
    await expect(steps(page)).toContainText('Open in external browser');
    await expect(steps(page)).toBeFocused();
    await expect(page).toHaveURL(/\/subjects$/);
    expect(context.pages(), 'no new tabs').toHaveLength(1);
    expect(await browserRecord(page), 'never recorded as opened').toBeUndefined();
    // Trying again is one more attempt, not a loop.
    await primary(page).click();
    await page.waitForTimeout(2600);
    expect(await page.evaluate(() => (window as unknown as { __tries: number }).__tries)).toBe(2);
  });

  test('the page was covered: still no claim of success, and the way on is clear', async ({ page }) => {
    await start(page);
    await primary(page).click();
    await cover(page, true);
    await page.waitForTimeout(2300);
    await expect(reminder(page), 'no answer while the user is away').toHaveAttribute('data-attempt', 'opening');
    await cover(page, false);
    await expect(reminder(page)).toHaveAttribute('data-attempt', 'left');
    await expect(page.getByTestId('browser-answer')).toContainText('If AFLR RPm opened in Google Chrome, continue there');
    await expect(steps(page)).toBeVisible();
    expect(await browserRecord(page)).toBeUndefined();
  });

  test('Chrome is not installed: the browser’s fallback lands on this same page, without a reload', async ({ page }) => {
    await start(page);
    await page.evaluate(() => { (window as unknown as { __alive: boolean }).__alive = true; });
    await primary(page).click();
    await page.evaluate(() => { location.href = '/subjects#open-in-browser'; }); // what S.browser_fallback_url makes it do
    await expect(reminder(page)).toHaveAttribute('data-attempt', 'not-opened');
    await expect(page.getByTestId('browser-answer')).toContainText('may not be installed');
    await expect(page).toHaveURL(/\/subjects$/);
    expect(await page.evaluate(() => (window as unknown as { __alive?: boolean }).__alive), 'same page, nothing lost').toBe(true);
  });

  test('the app answered with an error page: coming back shows the steps', async ({ page }) => {
    await start(page);
    await primary(page).click();
    await page.goto('/robots.txt');
    await page.goBack();
    await expect(reminder(page)).toBeVisible();
    await expect(steps(page)).toBeVisible();
    expect((await frames(page)).launch).toBe(0);
  });

  test('manual steps: open and close, and the link can be copied', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await start(page);
    const how = page.getByTestId('browser-how');
    await expect(how).toHaveAttribute('aria-expanded', 'false');
    await how.click();
    await expect(how).toHaveAttribute('aria-expanded', 'true');
    await expect(steps(page)).toContainText('corner of this Messenger window');
    await expect(page.getByTestId('browser-link')).toHaveText('http://localhost:4173/subjects');
    await steps(page).getByRole('button', { name: 'Copy link' }).click();
    await expect(page.getByTestId('browser-status')).toHaveText('Link copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('http://localhost:4173/subjects');
    await how.click();
    await expect(steps(page)).toBeHidden();
  });

  test('copying is blocked: says so instead of pretending', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('NotAllowedError')) } });
      document.execCommand = () => false;
    });
    await start(page);
    await page.getByTestId('browser-how').click();
    await steps(page).getByRole('button', { name: 'Copy link' }).click();
    await expect(page.getByTestId('browser-status')).toContainText('does not let the page copy');
  });
});

for (const [name, device, says] of [
  ['iPhone', { ...phone, userAgent: UA.facebookIPhone }, /iPhone does not let a website open Safari by itself.*Open in Safari/s],
  ['iPad', { ...tablet, userAgent: UA.facebookIPhone.replace('(iPhone; CPU iPhone OS', '(iPad; CPU OS') }, /iPad does not let a website open Safari by itself.*Open in Safari/s],
  ['Windows', { ...desk, userAgent: UA.edge }, /cannot open another browser on a computer.*Open Google Chrome on this computer/s],
] as const) {
  test.describe(`${name}: no automatic way`, () => {
    test.use(device);
    test('the button copies the link and shows the steps, without navigating or opening tabs', async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await start(page);
      const url = page.url();
      await expect(primary(page)).not.toHaveAttribute('href');
      await primary(page).click();
      await expect(steps(page)).toContainText(says);
      await expect(page.getByTestId('browser-status')).toHaveText('Link copied.');
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('http://localhost:4173/subjects');
      expect(page.url()).toBe(url);
      expect(context.pages()).toHaveLength(1);
    });
  });
}

/* ------------------------------------------------------------------ start-up times */
test.describe('start-up with its real times', () => {
  test.use({ ...phone, userAgent: UA.facebookAndroid });
  test('reading the recommendation is not counted: the first launch still lasts its 10 seconds', async ({ page }) => {
    await page.addInitScript(REAL_LAUNCH);
    await start(page);
    await expect(reminder(page)).toBeVisible();
    await page.waitForTimeout(3000);
    await page.getByTestId('browser-continue').click();
    await expect(page.locator('#aflr-launch')).toBeVisible();
    const from = Date.now();
    await expect(page.locator('#aflr-launch')).toHaveAttribute('data-first-launch', 'true');
    await expect(page.locator('#aflr-launch.launch--out')).toHaveCount(1, { timeout: 20_000 });
    expect(Date.now() - from).toBeGreaterThan(9000);
    expect(Date.now() - from).toBeLessThan(13_000);
    await expect(page.getByTestId('kyle-intro')).toBeVisible();
  });
});

test.describe('the recommendation itself cannot be loaded', () => {
  test.use({ ...phone, userAgent: UA.facebookAndroid, serviceWorkers: 'block' });
  test('the app opens without it: advice never blocks', async ({ page }) => {
    await page.route(/BrowserReminder.*\.(js|css)/, (r) => r.abort());
    await start(page);
    await expect(page.getByTestId('kyle-intro')).toBeVisible({ timeout: 20_000 });
    expect((await frames(page)).reminder).toBe(0);
    expect(await browserRecord(page), 'not answered: it is shown next time').toBeUndefined();
  });
});

/* ------------------------------------------------------------------ study records */
test.describe('someone who already studied in Facebook’s browser', () => {
  test.use({ ...phone, userAgent: UA.facebookAndroid });
  test('keeps every record, is offered a backup, and the backup restores in another browser', async ({ page, browser }) => {
    // Set up as the app was before the recommendation existed.
    await start(page);
    await page.getByTestId('browser-continue').click();
    await skipOnboarding(page);
    await page.goto('/notes');
    await page.getByRole('button', { name: /new note/i }).first().click();
    await page.getByLabel(/title/i).first().fill('Reliability before validity');
    await page.getByRole('button', { name: /^save/i }).first().click();
    await expect(page.getByText('Reliability before validity').first()).toBeVisible();
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('aflr-rpm');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction('meta', 'readwrite');
        tx.objectStore('meta').delete('browserReminder');
        tx.oncomplete = () => { open.result.close(); resolve(); };
      };
    }));
    await page.evaluate(() => sessionStorage.clear());
    const launchBefore = await readMeta<Launch>(page, 'launch');
    const introBefore = await readMeta(page, 'onboarding');

    await page.goto('/robots.txt');
    await page.goto('/subjects');
    await expect(page.getByTestId('browser-records')).toContainText('You already have study records in this browser');
    const saving = page.waitForEvent('download');
    await page.getByTestId('browser-records').getByRole('button', { name: 'Download a backup' }).click();
    const file = await (await saving).path();
    await expect(page.getByTestId('browser-records')).toContainText('many in-app browsers do not save files');
    await page.getByTestId('browser-continue').click();
    await expect(topBar(page)).toBeVisible();
    expect(await readMeta(page, 'launch'), 'launch record untouched').toEqual(launchBefore);
    expect(await readMeta(page, 'onboarding'), 'introduction record untouched').toEqual(introBefore);
    expect((await frames(page)).intro).toBe(0);
    await page.goto('/notes');
    await expect(page.getByText('Reliability before validity').first()).toBeVisible();

    // The same person in Chrome: an empty start, then the backup.
    const chrome = await browser.newContext({ ...phone, userAgent: UA.chromeAndroid, baseURL: 'http://localhost:4173' });
    const other = await chrome.newPage();
    await other.addInitScript(() => { Object.assign(window, { __aflrLaunchMinMs: 0, __aflrNoGreeting: true }); });
    await start(other);
    await skipOnboarding(other);
    await other.goto('/settings#backup');
    await other.locator('#backup input[type="file"]').setInputFiles(file);
    await other.getByRole('dialog').getByRole('button', { name: /restore|merge/i }).last().click();
    await expect(other.getByTestId('toast')).toContainText('Backup restored');
    expect(await browserRecord(other), 'Facebook’s record does not travel with the backup').toMatchObject({ lastConfirmedBrowser: 'chrome-android' });
    expect((await browserRecord(other))!.continuedIn).toBeUndefined();
    await other.goto('/notes');
    await expect(other.getByText('Reliability before validity').first()).toBeVisible();
    await chrome.close();
  });
});

test.describe('storage', () => {
  // The failed save is the point of this test; it surfaces as an uncaught rejection.
  test.use({ ...phone, userAgent: UA.chromeAndroid, allowPageErrors: true });
  test('the browser is asked to keep the records, and a full device is reported', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __persist: number };
      w.__persist = 0;
      navigator.storage.persisted = () => Promise.resolve(false);
      navigator.storage.persist = () => { w.__persist++; return Promise.resolve(false); };
    });
    await start(page);
    await skipOnboarding(page);
    expect(await page.evaluate(() => (window as unknown as { __persist: number }).__persist)).toBe(1);
    await page.goto('/settings');
    await expect(topBar(page)).toBeVisible();
    // The next save fails the way a full device does.
    await page.evaluate(() => {
      const fail = () => { throw new DOMException('Encountered full disk while writing', 'QuotaExceededError'); };
      IDBObjectStore.prototype.put = fail as never;
    });
    await page.getByRole('radio', { name: /only when i ask/i }).click({ force: true });
    await expect(page.getByTestId('toast')).toContainText('storage on this device is full');
  });
});

/* ------------------------------------------------------------------ look */
for (const [w, h] of [[320, 454], [344, 740], [360, 640], [390, 664], [430, 932], [740, 300], [667, 331], [820, 1090], [1180, 730], [1280, 800], [1920, 1000]] as const) {
  test.describe(`${w}×${h}`, () => {
    test.use({ viewport: { width: w, height: h }, userAgent: w > 1200 ? UA.edge : UA.facebookAndroid, isMobile: w < 1200, hasTouch: w < 1200 });
    test('fits, in both themes: no sideways scrolling, the buttons in reach, everything can be read', async ({ page }) => {
      for (const theme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: theme });
        await start(page);
        await page.waitForTimeout(900); // entrance
        await page.getByTestId('browser-how').click();
        const bad = await page.evaluate(() => {
          const out: string[] = [];
          const card = document.querySelector('.browser-reminder__card')!.getBoundingClientRect();
          if (document.documentElement.scrollWidth > innerWidth) out.push('the page scrolls sideways');
          if (card.left < 0 || card.right > innerWidth || card.top < 0 || card.bottom > innerHeight + 1) out.push('the card leaves the screen');
          for (const el of document.querySelectorAll<HTMLElement>('.browser-reminder__card *')) {
            const r = el.getBoundingClientRect();
            if (r.width && (r.left < card.left - 1 || r.right > card.right + 1)) out.push(`outside: ${el.className || el.tagName}`);
          }
          const scroll = document.querySelector('.browser-reminder__scroll')!;
          if (scroll.scrollWidth > scroll.clientWidth) out.push('the text scrolls sideways');
          for (const id of ['browser-open', 'browser-how', 'browser-continue']) {
            const b = document.querySelector(`[data-testid="${id}"]`)!;
            const r = b.getBoundingClientRect();
            if (!b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) out.push(`${id} cannot be tapped`);
            if (r.height < 34) out.push(`${id} is too small`);
            if (b.scrollWidth > b.clientWidth + 1) out.push(`${id} is cut off`);
          }
          return out;
        });
        expect(bad, theme).toEqual([]);
        await page.getByTestId('browser-privacy').scrollIntoViewIfNeeded();
        await expect(page.getByTestId('browser-privacy')).toBeInViewport({ ratio: 0.5 });
      }
    });
  });
}
