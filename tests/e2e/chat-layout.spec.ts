import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { avatarState, maxMouth, MOCK_SPEECH, skipOnboarding } from './helpers';

/**
 * HIMMEL's full-screen chat on phones, tablets and desktop. The app's top bar and the phone
 * navigation step aside on /himmel (and come back on every other page); the conversation is the
 * largest area and the only part that scrolls; the composer is always at the bottom, fully
 * visible and clickable, and stays above the on-screen keyboard; wide tables scroll sideways in
 * their own box instead of widening the page.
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
  { name: 'Android landscape 740×360', width: 740, height: 360, phone: true },
  { name: 'iPad portrait 768×1024', width: 768, height: 1024, phone: false },
  { name: 'iPad landscape 1024×768', width: 1024, height: 768, phone: false },
  { name: 'desktop 1366×768', width: 1366, height: 768, phone: false },
];

const LONG_REPLY = Array.from({ length: 6 }, (_, i) => `Paragraph ${i + 1}: test-retest reliability is the consistency of scores when the same test is given to the same people on two occasions.`).join('\n\n');

const WIDE_TABLE_REPLY = [
  'Here is a comparison of three developmental theorists.',
  '',
  '| Theorist | Theory | Stages | Key concepts | Criticism | Board-exam tip |',
  '|---|---|---|---|---|---|',
  '| Jean Piaget | Cognitive development | Sensorimotor, preoperational, concrete operational, formal operational | Schemas, assimilation, accommodation, equilibration | Underestimated young children; stages less fixed than proposed | Object permanence marks the end of the sensorimotor stage |',
  '| Lev Vygotsky | Sociocultural theory | No fixed stages | Zone of proximal development, scaffolding, private speech | Vague about the mechanisms of change | ZPD is what a child can do with help |',
  '| Erik Erikson | Psychosocial development | Eight psychosocial crises | Trust vs. mistrust through integrity vs. despair | Hard to test empirically | Match each crisis to its age range |',
  '',
  'Last line after the table: remember the ZPD.',
].join('\n');

async function openChat(page: Page, opts: { iosKeyboard?: boolean; reply?: string; from?: string } = {}) {
  if (opts.iosKeyboard) {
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
  await page.route('**/api/ai', (r) => r.fulfill({ json: { ok: true, model: 'test-double', content: opts.reply ?? LONG_REPLY } }));
  await page.goto('/');
  await skipOnboarding(page);
  await page.goto('/himmel');
  await expect(page.getByTestId('chat-composer')).toBeVisible();
}

async function ask(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Message HIMMEL' }).fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByTestId('chat-messages').getByText(text)).toBeVisible();
  await expect(page.getByTestId('chat-messages').locator('li').last()).not.toContainText('HIMMEL is thinking');
}

type Rect = { top: number; bottom: number; left: number; right: number; width: number; height: number };
async function geometry(page: Page) {
  return page.evaluate(() => {
    const r = (el: Element | null): Rect | null => {
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return b.width && b.height ? { top: b.top, bottom: b.bottom, left: b.left, right: b.right, width: b.width, height: b.height } : null;
    };
    const send = document.querySelector('button[aria-label="Send message"]') as HTMLElement | null;
    const sb = send?.getBoundingClientRect();
    const hit = sb ? document.elementFromPoint(sb.left + sb.width / 2, sb.top + sb.height / 2) : null;
    const list = document.querySelector('[data-testid="chat-messages"]') as HTMLElement;
    return {
      vw: innerWidth,
      vh: innerHeight,
      pageScrolls: document.documentElement.scrollHeight > innerHeight + 1,
      pageScrollsSideways: document.documentElement.scrollWidth > innerWidth + 1,
      scrollY: window.scrollY,
      nav: r(document.querySelector('.mobile-bottom-nav')),
      topBar: r(document.querySelector('[data-testid="app-top-bar"]')),
      screen: r(document.querySelector('[data-testid="chat-page"]')),
      header: r(document.querySelector('[data-testid="chat-header"]')),
      composer: r(document.querySelector('[data-testid="chat-composer"]')),
      input: r(document.querySelector('#kyle-input')),
      send: r(send),
      sendHit: !!hit && !!send && (hit === send || send.contains(hit)),
      list: { ...r(list)!, scrollHeight: list.scrollHeight, clientHeight: list.clientHeight, scrollTop: list.scrollTop },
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

test.describe('HIMMEL full-screen chat', () => {
  test.beforeEach(({}, info) => { test.skip(info.project.name !== 'desktop', 'sizes are set per test'); });

  for (const size of SIZES) {
    test.describe(size.name, () => {
      test.use({ viewport: { width: size.width, height: size.height }, isMobile: size.phone, hasTouch: size.phone });

      test('full screen: no app bars; the conversation is the largest area and the only part that scrolls; long replies are not clipped', async ({ page }) => {
        await openChat(page);
        let g = await geometry(page);
        expect(g.nav, 'phone navigation hidden on the chat').toBeNull();
        expect(g.topBar, 'app top bar hidden on the chat').toBeNull();
        expect(g.pageScrolls, 'the page itself does not scroll').toBe(false);
        expect(g.pageScrollsSideways).toBe(false);
        expectComposerClear(g, g.vh);
        if (size.width < 768) {
          // Edge to edge: from the top of the screen to the bottom, no gap where the navigation was.
          expect(g.screen!.top).toBeLessThanOrEqual(0.5);
          expect(g.screen!.left).toBeLessThanOrEqual(0.5);
          expect(g.screen!.width).toBeGreaterThanOrEqual(g.vw - 0.5);
          expect(g.composer!.bottom).toBeGreaterThanOrEqual(g.vh - 0.5);
        } else {
          expect(g.composer!.bottom).toBeGreaterThanOrEqual(g.vh - 16);
        }

        // Several long answers: the list scrolls, the page does not, the composer stays put.
        for (let i = 0; i < 3; i++) await ask(page, `Question ${i + 1}: what is reliability?`);
        await expect(page.getByText('Paragraph 6:').nth(2)).toBeAttached();
        g = await geometry(page);
        expect(g.list.scrollHeight).toBeGreaterThan(g.list.clientHeight);
        expect(g.list.height, 'the conversation is the largest area').toBeGreaterThan(g.header!.height + g.composer!.height);
        expect(g.list.height, 'room left for the conversation').toBeGreaterThan(size.height * (size.height < 500 ? 0.4 : 0.5));
        expect(g.pageScrolls).toBe(false);
        expect(g.pageScrollsSideways).toBe(false);
        expectComposerClear(g, g.vh);

        // Following the conversation: the newest answer's last paragraph is in view, unclipped.
        await expect.poll(async () => { const l = (await geometry(page)).list; return l.scrollHeight - l.scrollTop - l.clientHeight; }).toBeLessThanOrEqual(2);
        const last = page.getByText('Paragraph 6:').nth(2);
        const lb = (await last.boundingBox())!;
        expect(lb.y + lb.height).toBeLessThanOrEqual(g.list.bottom + 0.5);
        expect(lb.x + lb.width).toBeLessThanOrEqual(g.list.right + 0.5);
        expect(lb.x).toBeGreaterThanOrEqual(g.list.left - 0.5);

        // Scrolling back up shows the first question, and a "Latest" button leads back.
        await page.getByTestId('chat-messages').evaluate((el) => el.scrollTo({ top: 0, behavior: 'instant' }));
        await expect(page.getByTestId('chat-messages').getByText('Question 1: what is reliability?')).toBeInViewport();
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
        await page.getByTestId('chat-jump').click();
        await expect(page.getByTestId('chat-jump')).toHaveCount(0);
        await expect(last).toBeInViewport();
      });

      test('focusing the message box never pulls a reader who has scrolled up back down', async ({ page }) => {
        await openChat(page);
        for (let i = 0; i < 2; i++) await ask(page, `Question ${i + 1}: what is reliability?`);
        await expect(page.getByText('Paragraph 6:').nth(1)).toBeAttached();
        await page.waitForTimeout(600);
        // Shortly after focus (when the keyboard is up) the chat returns to the newest message, unless
        // the reader has moved. Here they move just before that, and the browser has not reported it
        // yet, as happens on a slow device: the delayed step is held and run by hand.
        const top = await page.evaluate(() => {
          const list = document.querySelector<HTMLElement>('[data-testid="chat-messages"]')!;
          const held: (() => void)[] = [];
          const real = window.setTimeout;
          window.setTimeout = ((fn: () => void, ms?: number) => (ms === 350 ? held.push(fn) : real(fn, ms))) as typeof window.setTimeout;
          (document.activeElement as HTMLElement | null)?.blur();
          document.getElementById('kyle-input')!.focus();
          window.setTimeout = real;
          if (held.length !== 1) throw new Error(`expected one delayed step, got ${held.length}`);
          list.scrollTop = 0;
          held[0]();
          return list.scrollTop;
        });
        expect(top).toBe(0);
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

  for (const size of [{ width: 360, height: 740, phone: true }, { width: 1366, height: 768, phone: false }]) {
    test.describe(`wide tables at ${size.width}×${size.height}`, () => {
      test.use({ viewport: { width: size.width, height: size.height }, isMobile: size.phone, hasTouch: size.phone });
      test('a wide table scrolls sideways in its own box; the page and the reply keep their width', async ({ page }) => {
        await openChat(page, { reply: WIDE_TABLE_REPLY });
        await ask(page, 'Compare Piaget, Vygotsky and Erikson in a table.');
        const table = page.getByTestId('md-table').last();
        await expect(table).toBeVisible();
        await expect(table.getByRole('columnheader')).toHaveText(['Theorist', 'Theory', 'Stages', 'Key concepts', 'Criticism', 'Board-exam tip']);
        await expect(table.getByRole('row')).toHaveCount(4);
        const m = await table.evaluate((el) => {
          const bubble = el.closest('.chat-bubble')!.getBoundingClientRect();
          const list = document.querySelector('[data-testid="chat-messages"]')!.getBoundingClientRect();
          const b = el.getBoundingClientRect();
          return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, right: b.right, left: b.left, bubbleRight: bubble.right, listRight: list.right, overflowX: getComputedStyle(el).overflowX };
        });
        expect(m.overflowX).toBe('auto');
        expect(m.scrollWidth, 'the table is wider than its box').toBeGreaterThan(m.clientWidth + 50);
        expect(m.right).toBeLessThanOrEqual(m.bubbleRight + 0.5);
        expect(m.bubbleRight).toBeLessThanOrEqual(m.listRight + 0.5);
        const g = await geometry(page);
        expect(g.pageScrollsSideways, 'the page never scrolls sideways').toBe(false);
        expectComposerClear(g, g.vh);
        // The table scrolls on its own (with the keyboard too: it is a focusable region).
        await table.focus();
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('ArrowRight');
        await table.evaluate((el) => el.scrollBy({ left: 400, behavior: 'instant' }));
        expect(await table.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
        expect(await page.evaluate(() => window.scrollX)).toBe(0);
        // Cells wrap instead of stretching: no cell is wider than about 17rem plus padding.
        const widest = await table.locator('td, th').evaluateAll((cells) => Math.max(...cells.map((c) => c.getBoundingClientRect().width)));
        expect(widest).toBeLessThanOrEqual(17 * 16 + 24);
        await expect(page.getByText('Last line after the table: remember the ZPD.')).toBeVisible();
      });
    });
  }

  test('with saved progress and no backup yet: the reminder stays out of the chat, and the message box is on the screen', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 651 });
    await openChat(page);
    await page.goto('/notes');
    await page.getByRole('button', { name: /New note/ }).first().click();
    await page.getByLabel('Title').fill('Reliability');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('note').filter({ hasText: 'backed up' }), 'the reminder shows elsewhere').toBeVisible();
    await page.goto('/himmel');
    const box = (await page.getByRole('textbox', { name: 'Message HIMMEL' }).boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(651);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), 'the page itself does not scroll').toBeLessThanOrEqual(0);
  });

  test.describe('Android keyboard (page resizes)', () => {
    test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
    test('composer stays above the keyboard and the conversation keeps room; layout restores when it closes', async ({ page }) => {
      await openChat(page);
      await ask(page, 'What is reliability?');
      const box = page.getByRole('textbox', { name: 'Message HIMMEL' });
      await box.focus();
      await page.setViewportSize({ width: 360, height: 740 - 300 });
      await expect.poll(async () => (await geometry(page)).keyboard).toBe('open');
      let g = await geometry(page);
      expect(g.nav).toBeNull();
      expect(g.pageScrolls).toBe(false);
      expectComposerClear(g, 440);
      expect(g.composer!.bottom).toBeGreaterThanOrEqual(440 - 0.5);
      expect(g.list.height, 'conversation still visible above the keyboard').toBeGreaterThan(150);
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
      expect(g.nav).toBeNull();
      expectComposerClear(g, 740);
      expect(g.composer!.bottom).toBeGreaterThanOrEqual(740 - 0.5);
    });
  });

  test.describe('iOS keyboard (visual viewport shrinks)', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    test('composer stays above the keyboard; layout restores when it closes', async ({ page }) => {
      await openChat(page, { iosKeyboard: true });
      const box = page.getByRole('textbox', { name: 'Message HIMMEL' });
      await box.focus();
      await page.evaluate(() => (window as unknown as { __setVisualHeight: (h: number) => void }).__setVisualHeight(844 - 336));
      await expect.poll(async () => (await geometry(page)).keyboard).toBe('open');
      let g = await geometry(page);
      expect(g.nav).toBeNull();
      expectComposerClear(g, 508);
      expect(g.composer!.bottom).toBeGreaterThanOrEqual(508 - 0.5);
      await box.blur();
      await page.evaluate(() => (window as unknown as { __setVisualHeight: (h: number) => void }).__setVisualHeight(844));
      await expect.poll(async () => (await geometry(page)).keyboard).toBeNull();
      g = await geometry(page);
      expectComposerClear(g, 844);
      expect(g.composer!.bottom).toBeGreaterThanOrEqual(844 - 0.5);
    });
  });

  test.describe('leaving the chat on a phone', () => {
    test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
    test('the navigation steps aside on the chat and comes back on every other page', async ({ page }) => {
      await page.addInitScript({ path: MOCK_SPEECH });
      await page.goto('/');
      await skipOnboarding(page);
      await page.goto('/flashcards');
      const nav = page.locator('.mobile-bottom-nav');
      await expect(nav).toBeVisible();
      await expect(page.getByTestId('app-top-bar')).toBeVisible();
      await nav.getByRole('link', { name: /HIMMEL/ }).click();
      await expect(page).toHaveURL(/\/himmel$/);
      await expect(page.getByTestId('chat-composer')).toBeVisible();
      await expect(nav).toHaveCount(0);
      await expect(page.getByTestId('app-top-bar')).toHaveCount(0);
      // Back returns to where the student came from, with the navigation.
      await page.getByTestId('chat-back').click();
      await expect(page).toHaveURL(/\/flashcards$/);
      await expect(nav).toBeVisible();
      await expect(page.getByTestId('app-top-bar')).toBeVisible();
      // Opened directly (no page to go back to): Back leads to the dashboard.
      await page.goto('/himmel');
      await page.getByTestId('chat-back').click();
      await expect(page).toHaveURL(/\/$/);
      await expect(nav).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
    });
  });

  test.describe('header, settings and HIMMEL’s 3D view on a phone', () => {
    test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
    test('one compact header with the status shown once; settings, history and the 3D view open on request', async ({ page }) => {
      await openChat(page);
      const header = page.getByTestId('chat-header');
      expect((await header.boundingBox())!.height).toBeLessThanOrEqual(100);
      await expect(header.getByText('HIMMEL', { exact: true })).toBeVisible();
      await expect(header.getByText('Your Personal AI Psychology Study Companion')).toBeVisible();
      await expect(header.getByLabel('Reply language')).toBeVisible();
      await expect(page.getByTestId('kyle-status-chip'), 'AI status shown once').toHaveCount(1);
      await expect(header.getByTestId('kyle-status-chip')).toBeVisible();
      await expect(page.getByTestId('kyle-panel')).toHaveCount(0);

      // Chat settings: Local AI Only, read aloud, voice, the offline model.
      await expect(page.getByTestId('chat-options')).toHaveCount(0);
      await page.getByTestId('chat-options-toggle').click();
      const options = page.getByTestId('chat-options');
      await expect(options).toBeVisible();
      await expect(page.getByTestId('chat-offline-model')).toContainText('No offline AI model yet');
      await expect(page.getByTestId('chat-offline-model').getByRole('link', { name: /Download/ })).toHaveAttribute('href', '/settings#kyle-ai');
      await expect(options.getByRole('switch', { name: 'Read replies aloud' })).toBeVisible();
      await expect(options.getByRole('group', { name: 'HIMMEL voice controls' })).toBeVisible();
      await options.getByRole('switch', { name: 'Local AI Only' }).click();
      await expect(options.getByText('Nothing leaves this device.')).toBeVisible();
      await expect(header.getByTestId('kyle-status-chip')).toHaveText(/Local AI Only/);
      await options.getByRole('switch', { name: 'Local AI Only' }).click();
      expectComposerClear(await geometry(page), 740);
      await page.getByTestId('chat-options-toggle').click();
      await expect(page.getByTestId('chat-options')).toHaveCount(0);

      // History.
      await page.getByRole('button', { name: 'Chat history', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Your chats' });
      await expect(dialog.getByRole('button', { name: 'New chat' })).toBeVisible();
      await dialog.getByRole('button', { name: 'Close dialog' }).click();

      // The 3D presentation view: above the conversation, leaving it room; remembered.
      await ask(page, 'What is reliability?');
      await page.getByTestId('chat-stage-toggle').click();
      const stage = page.getByTestId('kyle-panel');
      await expect(stage).toHaveAttribute('data-variant', 'stage');
      const sb = (await stage.boundingBox())!;
      expect(sb.height).toBeLessThanOrEqual(740 * 0.36);
      let g = await geometry(page);
      expect(sb.y).toBeGreaterThanOrEqual(g.header!.bottom - 0.5);
      expect(sb.y + sb.height).toBeLessThanOrEqual(g.list.top + 0.5);
      expect(g.list.height).toBeGreaterThan(740 * 0.3);
      expectComposerClear(g, 740);
      expect(g.pageScrollsSideways).toBe(false);
      await expect(stage.getByRole('group', { name: 'HIMMEL voice controls' })).toBeVisible();
      await page.reload();
      await expect(page.getByTestId('kyle-panel')).toHaveAttribute('data-variant', 'stage');
      await page.getByTestId('chat-stage-close').click();
      await expect(page.getByTestId('kyle-panel')).toHaveCount(0);
      g = await geometry(page);
      expectComposerClear(g, 740);
    });
  });

  test.describe('HIMMEL’s 3D view while he speaks: the subtitle never runs over the buttons', () => {
    // 360×651 is a real phone's Chrome with its address bar, where this once went wrong.
    for (const size of [
      { w: 360, h: 651, phone: true }, { w: 360, h: 651, phone: true, rootPx: 20 }, { w: 320, h: 480, phone: true }, { w: 375, h: 553, phone: true },
      { w: 390, h: 664, phone: true }, { w: 412, h: 780, phone: true }, { w: 740, h: 360, phone: true }, { w: 768, h: 1024, phone: true }, { w: 1366, h: 768, phone: false },
    ]) {
      test.describe(`${size.w}×${size.h}${size.rootPx ? ' with large text' : ''}`, () => {
        test.use({ viewport: { width: size.w, height: size.h }, isMobile: size.phone, hasTouch: size.phone });
        test('status, subtitle and buttons each have their own place', async ({ page }) => {
          await page.addInitScript((rootPx) => {
            const w = window as unknown as { __mockSpeechScale: number; __mockNoWordTiming: boolean };
            w.__mockSpeechScale = 6; w.__mockNoWordTiming = true;
            localStorage.setItem('aflr-himmel-stage', '1');
            if (rootPx) addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${rootPx}px`; });
          }, size.rootPx);
          await openChat(page, { reply: 'If you’d like to hear my full introduction again, you can replay it in Settings, under HIMMEL AI, with the button called Replay Introduction, whenever you want to.' });
          await ask(page, 'Introduce the settings, please.');
          await page.getByTestId('kyle-listen').last().click();
          const stage = page.getByTestId('kyle-panel');
          await expect(stage.getByTestId('kyle-speech-state')).toHaveAttribute('data-state', 'speaking');
          await expect(stage.getByTestId('kyle-subtitles')).toContainText('If you’d like');
          await page.waitForTimeout(500);
          const m = await stage.evaluate((el) => {
            const box = (e: Element) => { const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right }; };
            const side = el.querySelector<HTMLElement>('.chat-stage__side')!;
            const subs = el.querySelector('[data-testid="kyle-subtitles"]')!;
            return {
              panel: box(el), side: box(side), scrolls: side.scrollHeight - side.clientHeight,
              status: box(el.querySelector('[data-testid="kyle-speech-state"]')!), text: box(subs.querySelector('p')!),
              lineHeight: parseFloat(getComputedStyle(subs).lineHeight),
              buttons: [...el.querySelectorAll('[aria-label="HIMMEL voice controls"] button')].map((b) => ({ name: b.getAttribute('aria-label')!, ...box(b) })),
            };
          });
          await page.screenshot({ path: test.info().outputPath('stage.png') });
          expect(m.buttons.map((b) => b.name)).toEqual(expect.arrayContaining(['Pause HIMMEL', 'Replay from the start', 'Stop']));
          expect(m.text.top, 'subtitle below the status').toBeGreaterThanOrEqual(m.status.bottom - 0.5);
          expect(m.text.bottom - m.text.top, 'at least one whole line').toBeGreaterThanOrEqual(m.lineHeight - 1);
          for (const b of m.buttons) {
            expect(b.top, `${b.name} below the subtitle`).toBeGreaterThanOrEqual(m.text.bottom - 0.5);
            expect(b.right, `${b.name} inside the panel`).toBeLessThanOrEqual(m.panel.right + 0.5);
          }
          if (size.w < 640) {
            expect(m.scrolls, 'nothing is hidden below the fold of the panel').toBeLessThanOrEqual(1);
            for (const b of m.buttons) {
              expect(b.bottom).toBeLessThanOrEqual(m.panel.bottom + 0.5);
              expect(b.right - b.left, `${b.name} is wide enough to tap`).toBeGreaterThanOrEqual(32);
            }
          }
          // The buttons work, and the subtitles can be switched off from the chat settings.
          await stage.getByTestId('kyle-pause').click();
          await expect(stage.getByTestId('kyle-speech-state')).toHaveAttribute('data-state', 'paused');
          await page.getByTestId('chat-options-toggle').click();
          await page.getByTestId('chat-options').getByRole('button', { name: 'Hide subtitles' }).click();
          await expect(stage.getByTestId('kyle-subtitles')).toHaveCount(0);
        });
      });
    }
  });

  test.describe('speaking and thinking status', () => {
    test.use({ viewport: { width: 1366, height: 768 } });
    test('one slim row shows thinking, then speaking with the subtitle and controls; the small avatar’s mouth moves', async ({ page }) => {
      await page.addInitScript(() => { localStorage.setItem('aflr-himmel-stage', '0'); (window as unknown as { __mockSpeechScale: number }).__mockSpeechScale = 4; });
      await page.addInitScript({ path: MOCK_SPEECH });
      await page.route('**/api/ai/status', (r) => r.fulfill({ json: { providers: [{ id: 'groq', configured: true }] } }));
      await page.route('**/api/ai', async (r) => { await new Promise((f) => setTimeout(f, 1500)); await r.fulfill({ json: { ok: true, model: 'test-double', content: 'Test-retest reliability is the consistency of scores over time. It is checked by giving the same test twice.' } }); });
      await page.goto('/');
      await skipOnboarding(page);
      await page.goto('/himmel');
      await expect(page.getByTestId('kyle-panel'), '3D view closed as chosen').toHaveCount(0);
      await page.getByRole('textbox', { name: 'Message HIMMEL' }).fill('What is test-retest reliability?');
      await page.getByRole('button', { name: 'Send message' }).click();
      await expect(page.getByTestId('chat-thinking')).toBeVisible();
      await expect(page.getByTestId('chat-speaking')).toHaveCount(0, { timeout: 10_000 });
      await page.getByTestId('kyle-listen').last().click();
      const bar = page.getByTestId('chat-speaking');
      await expect(bar.getByTestId('kyle-speech-state')).toHaveAttribute('data-state', 'speaking');
      await expect(bar.getByTestId('kyle-subtitles')).toContainText(/Test-retest|It is checked/);
      expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(48);
      // The header's small 3D avatar speaks: its mouth opens.
      expect(await maxMouth(page, 'chat-compact')).toBeGreaterThan(0.2);
      await bar.getByTestId('kyle-stop').click();
      await expect(page.getByTestId('chat-speaking')).toHaveCount(0);
      await expect.poll(async () => (await avatarState(page, 'chat-compact')).mouth).toBeLessThan(0.05);
    });
  });

  test.describe('desktop', () => {
    test.use({ viewport: { width: 1366, height: 768 } });
    test('a readable centred column, the sidebar kept, and HIMMEL’s 3D view beside the conversation', async ({ page }) => {
      await openChat(page);
      await ask(page, 'What is reliability?');
      await expect(page.getByRole('complementary', { name: 'Sidebar' })).toBeVisible();
      const thread = await page.locator('.chat-thread').boundingBox();
      const g = await geometry(page);
      expect(thread!.width).toBeLessThanOrEqual(48 * 16 + 0.5);
      // Centred in the conversation area.
      expect(Math.abs((thread!.x + thread!.width / 2) - (g.list.left + g.list.width / 2))).toBeLessThanOrEqual(2);
      // Wide screens show HIMMEL's 3D view beside the conversation by default.
      const stage = page.getByTestId('kyle-panel');
      await expect(stage).toHaveAttribute('data-variant', 'stage');
      const sb = (await stage.boundingBox())!;
      expect(sb.x).toBeGreaterThanOrEqual(g.list.right - 0.5);
      expect(g.list.width).toBeGreaterThan(600);
      expectComposerClear(g, g.vh);
    });
  });
});
