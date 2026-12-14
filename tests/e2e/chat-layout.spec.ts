import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { MOCK_SPEECH, skipOnboarding } from './helpers';

/**
 * HIMMEL chat layout on phones, tablets and desktop: the composer and Send button are always
 * fully visible and clickable, never under the bottom navigation, the page itself never
 * scrolls (only the message list does), and the composer stays above the on-screen keyboard.
 *
 * Keyboards are simulated, as a headless browser has none: Android Chrome resizes the page
 * (viewport meta interactive-widget=resizes-content), simulated by shrinking the viewport;
 * iOS Safari shrinks only the visual viewport, simulated with a visualViewport stand-in.
 */

const SIZES = [
  { name: 'Android small 360×740', width: 360, height: 740, phone: true },
  { name: 'Android 412×915', width: 412, height: 915, phone: true },
  { name: 'iPhone SE 375×667', width: 375, height: 667, phone: true },
  { name: 'iPhone 390×844', width: 390, height: 844, phone: true },
  { name: 'iPad portrait 768×1024', width: 768, height: 1024, phone: false },
  { name: 'iPad landscape 1024×768', width: 1024, height: 768, phone: false },
  { name: 'desktop 1366×768', width: 1366, height: 768, phone: false },
];

const LONG_REPLY = Array.from({ length: 6 }, (_, i) => `Paragraph ${i + 1}: test-retest reliability is the consistency of scores when the same test is given to the same people on two occasions.`).join('\n\n');

async function openChat(page: Page, iosKeyboard = false) {
  if (iosKeyboard) {
    // A visualViewport stand-in whose height the test controls (iOS keyboards shrink only it).
    await page.addInitScript(() => {
      const t = new EventTarget() as EventTarget & Record<string, number>;
      Object.assign(t, { height: innerHeight, width: innerWidth, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1 });
      Object.defineProperty(window, 'visualViewport', { get: () => t, configurable: true });
      (window as unknown as { __setVisualHeight: (h: number) => void }).__setVisualHeight = (h) => { t.height = h; t.dispatchEvent(new Event('resize')); };
    });
  }
  await page.addInitScript({ path: MOCK_SPEECH });
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { providers: [{ id: 'groq', configured: true }] } }));
  await page.route('**/api/ai', (r) => r.fulfill({ json: { ok: true, model: 'test-double', content: LONG_REPLY } }));
  await page.goto('/');
  await skipOnboarding(page);
  await page.goto('/himmel');
  await expect(page.getByTestId('chat-composer')).toBeVisible();
}

type Rect = { top: number; bottom: number; left: number; right: number; height: number };
async function geometry(page: Page) {
  return page.evaluate(() => {
    const r = (el: Element | null): Rect | null => {
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return b.width && b.height ? { top: b.top, bottom: b.bottom, left: b.left, right: b.right, height: b.height } : null;
    };
    const nav = document.querySelector('.mobile-bottom-nav');
    const send = document.querySelector('button[aria-label="Send message"]') as HTMLElement | null;
    const sb = send?.getBoundingClientRect();
    const hit = sb ? document.elementFromPoint(sb.left + sb.width / 2, sb.top + sb.height / 2) : null;
    const list = document.querySelector('[data-testid="chat-messages"]') as HTMLElement;
    return {
      vh: innerHeight,
      visual: window.visualViewport?.height ?? innerHeight,
      pageScrolls: document.documentElement.scrollHeight > innerHeight + 1,
      scrollY: window.scrollY,
      nav: r(nav),
      composer: r(document.querySelector('[data-testid="chat-composer"]')),
      input: r(document.querySelector('#kyle-input')),
      send: r(send),
      sendHit: !!hit && !!send && (hit === send || send.contains(hit)),
      list: { ...r(list)!, scrollHeight: list.scrollHeight, clientHeight: list.clientHeight },
      keyboard: document.documentElement.dataset.keyboard ?? null,
    };
  });
}

function expectComposerClear(g: Awaited<ReturnType<typeof geometry>>, bottomLimit: number) {
  expect(g.composer, 'composer rendered').not.toBeNull();
  expect(g.send, 'send button rendered').not.toBeNull();
  expect(g.composer!.top).toBeGreaterThanOrEqual(0);
  expect(g.composer!.bottom).toBeLessThanOrEqual(bottomLimit + 0.5);
  if (g.nav) expect(g.composer!.bottom, 'composer above the bottom navigation').toBeLessThanOrEqual(g.nav.top + 0.5);
  expect(g.send!.bottom).toBeLessThanOrEqual(bottomLimit + 0.5);
  expect(g.sendHit, 'nothing covers the send button').toBe(true);
}

test.describe('HIMMEL chat layout', () => {
  test.beforeEach(({}, info) => { test.skip(info.project.name !== 'desktop', 'sizes are set per test'); });

  for (const size of SIZES) {
    test.describe(size.name, () => {
      test.use({ viewport: { width: size.width, height: size.height }, isMobile: size.phone, hasTouch: size.phone });

      test('composer fully visible above the navigation; only the message list scrolls', async ({ page }) => {
        await openChat(page);
        let g = await geometry(page);
        expect(g.pageScrolls, 'the page itself does not scroll').toBe(false);
        expectComposerClear(g, g.vh);
        if (size.phone) expect(g.nav).not.toBeNull();

        // Several long answers: the list scrolls, the page does not, the composer stays put.
        for (let i = 0; i < 3; i++) {
          await page.getByRole('textbox', { name: 'Message HIMMEL' }).fill(`Question ${i + 1}: what is reliability?`);
          await page.getByRole('button', { name: 'Send message' }).click();
          await expect(page.getByTestId('chat-messages').getByText(`Question ${i + 1}: what is reliability?`)).toBeVisible();
        }
        await expect(page.getByText('Paragraph 6:').nth(2)).toBeAttached();
        g = await geometry(page);
        expect(g.list.scrollHeight).toBeGreaterThan(g.list.clientHeight);
        expect(g.list.height, 'room left for the conversation').toBeGreaterThan(size.height * 0.28);
        expect(g.pageScrolls).toBe(false);
        expectComposerClear(g, g.vh);
        // Scroll the conversation back to the top (after the newest-message animation settles).
        await expect.poll(() => page.getByTestId('chat-messages').evaluate((el) => { el.scrollTo({ top: 0, behavior: 'instant' }); return el.scrollTop; })).toBe(0);
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
      });

      test('multiline input grows without clipping and is sent as written', async ({ page }) => {
        await openChat(page);
        const box = page.getByRole('textbox', { name: 'Message HIMMEL' });
        const before = (await geometry(page)).input!.height;
        await box.fill('First line of a long question\nSecond line\nThird line\nFourth line\nFifth line\nSixth line\nSeventh line\nEighth line');
        const g = await geometry(page);
        expect(g.input!.height).toBeGreaterThan(before);
        expect(g.input!.height).toBeLessThanOrEqual(Math.max(56, Math.min(size.height * 0.25, 160)) + 1);
        expectComposerClear(g, g.vh);
        await page.getByRole('button', { name: 'Send message' }).click();
        const bubble = page.locator('li').filter({ hasText: 'First line of a long question' }).first();
        await expect(bubble).toBeVisible();
        expect(await bubble.innerText()).toContain('Second line\nThird line');
      });
    });
  }

  test.describe('Android keyboard (page resizes)', () => {
    test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
    test('composer stays above the keyboard; navigation hides and returns', async ({ page }) => {
      await openChat(page);
      const box = page.getByRole('textbox', { name: 'Message HIMMEL' });
      await box.focus();
      await page.setViewportSize({ width: 360, height: 740 - 300 });
      await expect.poll(async () => (await geometry(page)).keyboard).toBe('open');
      let g = await geometry(page);
      expect(g.nav, 'bottom navigation steps aside').toBeNull();
      expect(g.pageScrolls).toBe(false);
      expectComposerClear(g, 440);
      // Typing on a touch keyboard: Enter makes a new line, the text stays visible.
      await box.pressSequentially('Typing with the keyboard open');
      await page.keyboard.press('Enter');
      await box.pressSequentially('second line');
      await expect(box).toHaveValue('Typing with the keyboard open\nsecond line');
      g = await geometry(page);
      expectComposerClear(g, 440);
      // Keyboard closes.
      await box.blur();
      await page.setViewportSize({ width: 360, height: 740 });
      await expect.poll(async () => (await geometry(page)).keyboard).toBeNull();
      g = await geometry(page);
      expect(g.nav).not.toBeNull();
      expectComposerClear(g, 740);
    });
  });

  test.describe('iOS keyboard (visual viewport shrinks)', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    test('composer stays above the keyboard; layout restores when it closes', async ({ page }) => {
      await openChat(page, true);
      const box = page.getByRole('textbox', { name: 'Message HIMMEL' });
      await box.focus();
      await page.evaluate(() => (window as unknown as { __setVisualHeight: (h: number) => void }).__setVisualHeight(844 - 336));
      await expect.poll(async () => (await geometry(page)).keyboard).toBe('open');
      let g = await geometry(page);
      expect(g.nav).toBeNull();
      expectComposerClear(g, 508);
      await box.blur();
      await page.evaluate(() => (window as unknown as { __setVisualHeight: (h: number) => void }).__setVisualHeight(844));
      await expect.poll(async () => (await geometry(page)).keyboard).toBeNull();
      g = await geometry(page);
      expect(g.nav).not.toBeNull();
      expectComposerClear(g, 844);
    });
  });

  test.describe('options, avatar and offline model', () => {
    test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
    test('compact avatar strip; options and offline-model card are collapsible; nothing is lost', async ({ page }) => {
      await openChat(page);
      const panel = page.getByTestId('kyle-panel');
      await expect(panel).toHaveAttribute('data-variant', 'dense');
      expect((await panel.boundingBox())!.height).toBeLessThanOrEqual(64);
      const header = page.getByTestId('chat-header');
      expect((await header.boundingBox())!.height).toBeLessThanOrEqual(100);
      await expect(header.getByText('HIMMEL', { exact: true })).toBeVisible();
      await expect(header.getByLabel('Reply language')).toBeVisible();

      await expect(page.getByTestId('chat-options')).toHaveCount(0);
      await page.getByTestId('chat-options-toggle').click();
      const options = page.getByTestId('chat-options');
      await expect(options).toBeVisible();
      await expect(page.getByTestId('chat-offline-model')).toContainText('No offline AI model yet');
      await expect(page.getByTestId('chat-offline-model').getByRole('link', { name: /Download/ })).toHaveAttribute('href', '/settings#kyle-ai');
      await options.getByRole('switch', { name: 'Local AI Only' }).click();
      await expect(options.getByText('Nothing leaves this device.')).toBeVisible();
      await options.getByRole('switch', { name: 'Local AI Only' }).click();
      expectComposerClear(await geometry(page), 740);
      await page.getByTestId('chat-options-toggle').click();
      await expect(page.getByTestId('chat-options')).toHaveCount(0);
    });
  });
});
