import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { avatarState, openApp, skipOnboarding } from './helpers';

/** The owner's text, kept apart from the app code (also checked by the unit tests). */
const OFFICIAL = readFileSync(new URL('../fixtures/official-intro.txt', import.meta.url), 'utf8');
const PARAGRAPHS = OFFICIAL.split('\n\n');

type Snap = { state: string; index: number; expression: string; segments: { text: string }[] };
const snap = (page: Page) => page.evaluate(() => (globalThis as unknown as { __kyleSpeech: { getSnapshot: () => Snap } }).__kyleSpeech.getSnapshot());
const said = (page: Page) => page.evaluate(() => (window.speechSynthesis as unknown as { log: string[] }).log);
/** Speeds the test voice up so the whole introduction can be heard in a few seconds. */
const fastVoice = (page: Page, scale = 0.06) => page.addInitScript((k) => { (window as unknown as { __mockSpeechScale: number }).__mockSpeechScale = k; }, scale);

type Onboarding = { introCompletedAt?: string; introVersion?: number; introSkipped?: boolean; tourCompletedAt?: string };
/** The saved onboarding state, read straight from IndexedDB. */
const saved = (page: Page) => page.evaluate(() => new Promise<Onboarding | undefined>((resolve, reject) => {
  const open = indexedDB.open('aflr-rpm');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const db = open.result;
    const get = db.transaction('meta').objectStore('meta').get('onboarding');
    get.onsuccess = () => { resolve(get.result?.value); db.close(); };
    get.onerror = () => reject(get.error);
  };
}));

const shownText = async (page: Page) => (await page.getByTestId('kyle-intro').getByTestId('intro-paragraph').allTextContents()).join('\n\n');

test.describe('HIMMEL’s official introduction', () => {
  test('first launch: the whole text as a chat, read aloud in full, saved as done, and not shown again', async ({ page, isMobile }) => {
    await fastVoice(page);
    await openApp(page);
    const intro = page.getByTestId('kyle-intro');
    const messages = intro.getByTestId('intro-message');
    await expect(intro.getByRole('heading', { name: 'Meet HIMMEL' })).toBeVisible();
    // Before he speaks, the whole introduction is already there to read.
    await expect(messages).toHaveCount(10);
    await expect(messages.first()).toHaveText('Hi, Anne! Finally, we meet! 😊💙');
    expect(await shownText(page)).toBe(OFFICIAL);
    expect((await saved(page))?.introCompletedAt).toBeUndefined();

    await intro.getByTestId('intro-play').click();
    // The sentence being spoken is highlighted, and the subtitle timing is labelled.
    await expect(intro.locator('[data-current]')).toHaveCount(1);
    await expect(intro.getByTestId('intro-sync')).toContainText('Word timing from the voice');
    await expect(intro.getByTestId('intro-continue')).toBeVisible({ timeout: 60_000 });

    // He read every sentence of it, in order, in the device voice.
    const segs = (await snap(page)).segments.map((s) => s.text);
    expect(segs.join(' ')).toBe(PARAGRAPHS.join(' '));
    const voice = await said(page);
    expect(voice).toHaveLength(segs.length);
    expect(voice[0]).toBe('Hi, Anne!');
    expect(voice).toContain("I'm Himmel, your personal AI Psychology Study Companion here in A F L R R P M.");
    expect(voice).toContain('As Philippians chapter 4, verse 13 reminds us:');
    expect(voice).toContain('"I can do all things through Christ who strengthens me."');
    expect(voice[voice.length - 1]).toBe('Himmel');

    // The whole text, exactly as written, in 10 chat messages with paragraph spacing.
    await expect(messages).toHaveCount(10);
    expect(await shownText(page)).toBe(OFFICIAL);
    const gap = await messages.nth(1).evaluate((el) => { const ps = el.querySelectorAll('p'); return ps[1].getBoundingClientRect().top - ps[0].getBoundingClientRect().bottom; });
    expect(gap).toBeGreaterThanOrEqual(8);
    await expect(intro.getByTestId('intro-continue')).toBeInViewport();

    await intro.getByTestId('intro-continue').click();
    await expect(intro).toHaveCount(0);
    const st = await saved(page);
    expect(st?.introCompletedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(st?.introVersion).toBe(1);
    expect(st?.introSkipped).toBe(false);

    // The walkthrough follows on first launch; after that neither comes back.
    await page.getByTestId('walkthrough').waitFor();
    await page.waitForTimeout(400);
    await page.getByTestId('tour-skip').click();
    await page.getByTestId('walkthrough').waitFor({ state: 'detached' });
    await expect.poll(async () => (await saved(page))?.tourCompletedAt).toBeTruthy();
    await page.reload();
    await page.locator('[data-tour="dashboard-hero"]').first().waitFor();
    await page.waitForTimeout(800);
    await expect(page.getByTestId('kyle-intro')).toHaveCount(0);
    await page.goto('/himmel');
    await page.getByTestId('chat-composer').waitFor();
    await page.waitForTimeout(800);
    await expect(page.getByTestId('kyle-intro')).toHaveCount(0);
    if (isMobile) await expect(page.getByTestId('chat-composer')).toBeInViewport();
  });

  test('the 3D avatar follows the introduction: mouth, faces and gestures', async ({ page, isMobile }) => {
    test.skip(isMobile, 'the 3D model is checked on desktop; phones ask before downloading it');
    test.setTimeout(150_000);
    await fastVoice(page, 0.22);
    await openApp(page);
    await page.locator('[data-testid=kyle-intro] [data-avatar-mode="3d"]').waitFor({ timeout: 60_000 });
    expect((await avatarState(page, 'intro')).mouth).toBe(0);

    // Sample the avatar and the voice inside the page every animation frame, so short gestures are not missed.
    await page.evaluate(() => {
      const g = globalThis as unknown as { __kyleAvatar: Record<string, { state: () => { gesture: string | null; mouth: number } }>; __kyleSpeech: { getSnapshot: () => { state: string; expression: string } }; __samples: { gestures: string[]; faces: string[]; mouth: number } };
      g.__samples = { gestures: [], faces: [], mouth: 0 };
      const tick = () => {
        const a = g.__kyleAvatar.intro.state();
        const s = g.__kyleSpeech.getSnapshot();
        if (a.gesture && !g.__samples.gestures.includes(a.gesture)) g.__samples.gestures.push(a.gesture);
        if (s.state === 'speaking' && !g.__samples.faces.includes(s.expression)) g.__samples.faces.push(s.expression);
        g.__samples.mouth = Math.max(g.__samples.mouth, a.mouth);
        requestAnimationFrame(tick);
      };
      tick();
    });
    await page.getByTestId('intro-play').click();
    await expect.poll(async () => { const s = await snap(page); return s.state === 'idle' && s.index === s.segments.length - 1; }, { timeout: 90_000, intervals: [500] }).toBe(true);
    await page.waitForTimeout(400);
    const { gestures, faces, mouth } = await page.evaluate(() => (globalThis as unknown as { __samples: { gestures: string[]; faces: string[]; mouth: number } }).__samples);
    expect(mouth).toBeGreaterThan(0.3);
    expect(gestures).toEqual(expect.arrayContaining(['Greet', 'Explain', 'Celebrate']));
    expect(faces).toEqual(expect.arrayContaining(['friendly', 'happy', 'encouraging', 'curious', 'excited']));
    expect(faces).not.toContain('concerned');
    // When he has finished, his mouth is closed.
    await page.waitForTimeout(600);
    expect((await avatarState(page, 'intro')).mouth).toBeLessThan(0.01);
  });

  test('readable with the voice off: the whole text, with subtitles timed to reading speed', async ({ page, isMobile }) => {
    test.skip(isMobile, 'covered on desktop');
    await fastVoice(page);
    await openApp(page);
    const intro = page.getByTestId('kyle-intro');
    await intro.getByRole('button', { name: 'Turn voice off (subtitles only)' }).click();
    expect(await shownText(page)).toBe(OFFICIAL);
    // The verse keeps its exact words and quotation marks.
    await expect(intro.locator('[data-verse]')).toHaveText('"I can do all things through Christ who strengthens me."');
    await intro.getByTestId('intro-play').click();
    await expect(intro.getByTestId('intro-sync')).toContainText('Voice off · timed to reading speed');
    await expect(intro.getByTestId('intro-sync')).toHaveAttribute('data-estimated', 'true');
    await expect(intro.locator('[data-current]')).toHaveCount(1);
    await page.waitForTimeout(800);
    expect(await said(page)).toEqual([]);
    await intro.getByTestId('intro-skip').click();
    await page.getByTestId('walkthrough').waitFor();
    expect((await saved(page))?.introSkipped).toBe(true);
  });

  test('Settings → HIMMEL AI → Replay Introduction plays it again straight away, without the walkthrough', async ({ page, isMobile }) => {
    test.skip(isMobile, 'covered on desktop');
    await fastVoice(page);
    await openApp(page);
    await skipOnboarding(page);
    const first = await saved(page);
    expect(first?.introSkipped).toBe(true);

    await page.goto('/settings#kyle-ai');
    const setting = page.getByTestId('intro-setting');
    await expect(setting).toContainText('Shown on');
    await expect(setting).toContainText('skipped before the end');
    await setting.getByRole('button', { name: 'Replay Introduction' }).click();

    const intro = page.getByTestId('kyle-intro');
    await expect(intro).toBeVisible();
    // The button press allows sound, so HIMMEL starts without a Play press.
    await expect.poll(() => said(page), { timeout: 10_000 }).toContain('Hi, Anne!');
    await expect(intro.getByTestId('intro-play')).toHaveCount(0);
    await expect(intro.getByTestId('intro-continue')).toBeVisible({ timeout: 60_000 });
    expect(await shownText(page)).toBe(OFFICIAL);
    await intro.getByTestId('intro-continue').click();
    await expect(intro).toHaveCount(0);
    await page.waitForTimeout(500);
    await expect(page.getByTestId('walkthrough')).toHaveCount(0);

    const after = await saved(page);
    expect(after?.introCompletedAt).toBe(first?.introCompletedAt); // the first completion is kept
    expect(after?.introSkipped).toBe(false);
    await expect(setting).not.toContainText('skipped before the end');
  });

  test('someone welcomed before the official introduction existed sees it once, when they open HIMMEL’s chat', async ({ page, isMobile }) => {
    test.skip(isMobile, 'covered on desktop');
    await fastVoice(page);
    await openApp(page);
    await skipOnboarding(page);
    // Make the saved state look like the earlier introduction (no version).
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('aflr-rpm');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('meta', 'readwrite');
        const store = tx.objectStore('meta');
        const get = store.get('onboarding');
        get.onsuccess = () => { const v = { ...get.result.value }; delete v.introVersion; store.put({ key: 'onboarding', value: v }); };
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    }));
    await page.goto('/');
    await page.locator('[data-tour="dashboard-hero"]').first().waitFor();
    await page.waitForTimeout(800);
    await expect(page.getByTestId('kyle-intro')).toHaveCount(0); // not on the page the app opens on

    await page.getByRole('complementary', { name: 'Sidebar' }).getByRole('link', { name: 'Ask HIMMEL' }).click();
    const intro = page.getByTestId('kyle-intro');
    await expect(intro).toBeVisible();
    await expect.poll(() => said(page), { timeout: 10_000 }).toContain('Hi, Anne!');
    await intro.getByTestId('intro-skip').click();
    await expect(intro).toHaveCount(0);
    expect((await saved(page))?.introVersion).toBe(1);

    await page.reload();
    await page.getByTestId('chat-composer').waitFor();
    await page.waitForTimeout(800);
    await expect(page.getByTestId('kyle-intro')).toHaveCount(0);
  });

  test('“Introduce yourself” in the chat gets the official introduction, not an AI-written one', async ({ page, isMobile }) => {
    test.skip(isMobile, 'covered on desktop');
    await fastVoice(page);
    await openApp(page);
    await skipOnboarding(page);
    const aiRequests: string[] = [];
    page.on('request', (r) => { if (r.method() === 'POST' && new URL(r.url()).pathname.startsWith('/api/ai')) aiRequests.push(r.url()); });
    await page.goto('/himmel');
    await page.getByLabel('Message HIMMEL').fill('Introduce yourself');
    await page.getByRole('button', { name: 'Send message' }).click();

    const msg = page.getByTestId('chat-official-intro');
    await expect(msg).toBeVisible();
    expect((await msg.locator('p').allTextContents()).join('\n\n')).toBe(OFFICIAL);
    await expect(page.getByTestId('chat-official-chip')).toHaveText('HIMMEL’s official introduction · fixed text, not AI-generated');
    expect(aiRequests).toEqual([]);

    // Listen reads the same text in HIMMEL's voice.
    await page.getByTestId('kyle-listen').click();
    await expect.poll(() => said(page), { timeout: 10_000 }).toContain('Hi, Anne!');
    await expect.poll(async () => (await said(page)).at(-1), { timeout: 30_000 }).toBe('Himmel');

    // It is kept in the chat history like any other message.
    await page.reload();
    await page.getByRole('button', { name: 'Chat history', exact: true }).click();
    await page.getByRole('dialog', { name: 'Your chats' }).getByRole('button', { name: 'Introduce yourself', exact: true }).click();
    await expect(page.getByTestId('chat-official-intro')).toBeVisible();
  });
});

/** The acceptance checks for the introduction screen, on a small Android phone. */
test.describe('introduction screen on a small Android phone (360 × 640)', () => {
  test.use({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, info) => { test.skip(info.project.name !== 'phone', 'runs once, in the phone project'); });

  /** The visible part of an element inside the transcript: it must be inside the transcript's box and not covered. */
  const readable = (page: Page, sel: string) => page.evaluate((s) => {
    const el = document.querySelector<HTMLElement>(s)!;
    const box = document.querySelector<HTMLElement>('[data-testid=intro-chat]')!.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const inside = r.top >= box.top - 1 && r.bottom <= box.bottom + 1 && r.left >= box.left - 1 && r.right <= box.right + 1;
    const hit = document.elementFromPoint(r.left + Math.min(20, r.width / 2), r.top + r.height / 2);
    return { inside, covered: !(hit && el.contains(hit)), fits: el.scrollWidth <= el.clientWidth + 1 };
  }, sel);
  const scrollTo = (page: Page, sel: string) => page.evaluate((s) => {
    const el = document.querySelector<HTMLElement>(s)!;
    const box = document.querySelector<HTMLElement>('[data-testid=intro-chat]')!;
    box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - 8;
  }, sel);

  test('every paragraph can be read; nothing is clipped, covered or wider than the screen', async ({ page }) => {
    await fastVoice(page, 0.2);
    await openApp(page);
    const intro = page.getByTestId('kyle-intro');
    await expect(intro.getByTestId('intro-paragraph')).toHaveCount(16);
    // 1. The first paragraph is fully readable straight away.
    expect(await readable(page, '[data-testid=intro-paragraph]:nth-of-type(1)')).toEqual({ inside: true, covered: false, fits: true });
    // 2–4. Every paragraph (the verse and the signature included) can be scrolled into view and read.
    for (let i = 0; i < 16; i++) {
      const sel = `[data-testid=intro-message] [data-testid=intro-paragraph] >> nth=${i}`;
      await intro.locator(sel).evaluate((el) => el.setAttribute('data-check', '1'));
      await scrollTo(page, '[data-check="1"]');
      expect(await readable(page, '[data-check="1"]'), `paragraph ${i + 1}`).toEqual({ inside: true, covered: false, fits: true });
      await intro.locator('[data-check="1"]').evaluate((el) => el.removeAttribute('data-check'));
    }
    await expect(intro.locator('[data-verse]')).toHaveText('"I can do all things through Christ who strengthens me."');
    await expect(intro.getByTestId('intro-paragraph').last()).toHaveText('— Himmel 💙');
    // No sideways scrolling anywhere.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await intro.getByTestId('intro-chat').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

    // 6. The transcript, the avatar and the controls do not overlap; everything is on screen.
    const rect = (id: string) => intro.getByTestId(id).evaluate((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
    const [avatar, chat, panel] = [await rect('intro-avatar'), await rect('intro-chat'), await rect('intro-panel')];
    const controls = await intro.getByTestId('intro-play').evaluate((el) => el.closest('.safe-bottom')!.getBoundingClientRect().top);
    expect(avatar.bottom).toBeLessThanOrEqual(chat.top + 1);
    expect(chat.bottom).toBeLessThanOrEqual(controls + 1);
    expect(panel.bottom).toBeLessThanOrEqual(640 + 1);
    expect(chat.bottom - chat.top).toBeGreaterThan(200); // the transcript gets real room

    // 5. During playback the sentence being spoken is brought into view (reduced motion: no smooth
    // scrolling, so the check does not race the scroll animation).
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await intro.getByTestId('intro-play').click();
    for (let n = 0; n < 6; n++) {
      await page.waitForTimeout(600);
      await expect.poll(async () => (await intro.locator('[data-current]').count()) === 0 || (await readable(page, '[data-current]')).inside, { message: 'current sentence in view', timeout: 2000 }).toBe(true);
    }
  });

  test('9. nothing is clipped after the screen turns or changes size', async ({ page }) => {
    await openApp(page);
    const intro = page.getByTestId('kyle-intro');
    for (const size of [{ width: 640, height: 360 }, { width: 412, height: 915 }, { width: 360, height: 640 }]) {
      await page.setViewportSize(size);
      // (Polled: the panel slides in when it first opens.)
      const fits = () => intro.getByTestId('intro-panel').evaluate((el, s) => { const r = el.getBoundingClientRect(); return r.top >= -1 && r.bottom <= s.height + 1 && r.right <= s.width + 1; }, size);
      await expect.poll(fits, { message: `${size.width}×${size.height}` }).toBe(true);
      await expect(intro.getByTestId('intro-skip')).toBeInViewport();
      const chat = intro.getByTestId('intro-chat');
      expect(await chat.evaluate((el) => el.clientHeight), `${size.width}×${size.height}`).toBeGreaterThan(110);
      await chat.evaluate((el) => { el.scrollTop = el.scrollHeight; });
      await expect(intro.getByTestId('intro-paragraph').last()).toBeInViewport();
    }
  });
});

