import { expect, test } from '@playwright/test';
import { MOCK_SPEECH } from './helpers';

/**
 * Layout check at the screen sizes the app targets. Emulation in Chromium, not a substitute for
 * testing on the physical devices (see docs/TESTING_REPORT.md).
 */
const SIZES = [
  { name: 'iPhone SE (1st gen)', width: 320, height: 568, mobile: true },
  { name: 'Android small', width: 360, height: 800, mobile: true },
  { name: 'iPhone 14/15', width: 390, height: 844, mobile: true },
  { name: 'Android (Pixel/Galaxy)', width: 412, height: 915, mobile: true },
  { name: 'iPhone Pro Max', width: 430, height: 932, mobile: true },
  { name: 'iPad portrait', width: 768, height: 1024, mobile: true },
  { name: 'iPad Pro 12.9 portrait', width: 1024, height: 1366, mobile: true },
  { name: 'iPad Air landscape', width: 1180, height: 820, mobile: true },
  { name: 'Laptop 1280', width: 1280, height: 800, mobile: false },
  { name: 'Windows laptop', width: 1366, height: 768, mobile: false },
  { name: 'Laptop 1440', width: 1440, height: 900, mobile: false },
  { name: 'Windows desktop', width: 1920, height: 1080, mobile: false },
];

const PAGES = ['/', '/subjects', '/subjects/assessment', '/lessons/pas-02', '/exams', '/flashcards', '/himmel', '/weakness', '/analytics', '/achievements', '/planner', '/notes', '/import', '/reports', '/review', '/settings', '/help'];

test.describe('responsive layout', () => {
  test.skip(({ isMobile }) => isMobile, 'sizes are emulated explicitly below');

  for (const size of SIZES) {
    test(`${size.name} (${size.width}×${size.height}): no sideways scrolling and navigation is reachable`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, isMobile: size.mobile, hasTouch: size.mobile, deviceScaleFactor: 1 });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.addInitScript({ path: MOCK_SPEECH });
      // Skip onboarding the way a returning user would have.
      await page.goto('/');
      await page.getByTestId('intro-skip').click();
      await page.getByTestId('tour-skip').click();
      await page.getByTestId('walkthrough').waitFor({ state: 'detached' });

      const overflow: string[] = [];
      const noH1: string[] = [];
      for (const path of PAGES) {
        await page.goto(path);
        // Measure the real page, not its loading placeholder.
        await expect(page.locator('main')).not.toHaveText(/^\s*Loading(…|\.\.\.)?\s*$/, { timeout: 15_000 });
        // Some pages stay blank while they read the database; a page that never gets a heading is reported below.
        await page.locator('main h1').first().waitFor({ timeout: 10_000 }).catch(() => {});
        await page.waitForTimeout(300);
        // Every screen has one top-level heading (screen-reader users navigate by headings).
        if ((await page.locator('main h1').count()) !== 1) noH1.push(path);
        const o = await page.evaluate(() => {
          const w = document.documentElement.clientWidth;
          const sw = document.documentElement.scrollWidth;
          if (sw <= w + 1) return null;
          // Name the widest offender to make failures actionable.
          let worst = '';
          let max = w;
          for (const el of document.querySelectorAll<HTMLElement>('main *')) {
            const r = el.getBoundingClientRect();
            if (r.right > max + 1 && getComputedStyle(el).position !== 'fixed') { max = r.right; worst = `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`; }
          }
          return `${sw}px > ${w}px (${worst})`;
        });
        if (o) overflow.push(`${path}: ${o}`);
        const nav = page.getByRole('navigation', { name: 'Primary' }).filter({ visible: true });
        if (path === '/himmel' && size.width < 768) {
          // HIMMEL's chat is full screen on phones: the navigation steps aside and the chat's
          // Back button leads out (chat-layout.spec checks that the navigation comes back).
          await expect(nav, 'navigation steps aside on the phone chat').toHaveCount(0);
          await expect(page.getByTestId('chat-back')).toBeVisible();
        } else {
          await expect(nav, `primary navigation on ${path}`).toHaveCount(1);
        }
      }
      expect(overflow).toEqual([]);
      expect(noH1, 'pages without exactly one h1').toEqual([]);
      expect(errors).toEqual([]);
      await page.goto('/');
      await expect(page.getByText('FUTURE ANNE FRANCINE LOVENARIO RODANILLO, RPm.')).toBeVisible();
      await page.waitForTimeout(600);
      await page.screenshot({ path: test.info().outputPath(`${size.width}x${size.height}.png`) });
      await context.close();
    });
  }
});
