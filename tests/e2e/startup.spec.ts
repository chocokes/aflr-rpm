import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { GREETING, MOCK_SPEECH, readMeta, REAL_LAUNCH, skipOnboarding } from './helpers';

/**
 * When the launch screen shows, with its real times: 10 s the first time ever, 5 s when the app is
 * opened again, and never on a refresh or when moving between pages. Every drawn frame is checked,
 * so a launch screen that only flashes also fails. What the launch screen itself does (the book,
 * progress, errors) is in app-icon.spec.ts.
 */

type Watch = { launchFrames: number; frames: number; noteFrames: number; shownFor: number; appAt: number | null; leftAt: number | null; start: number; mark: string | null };

/** Looks at the page on every drawn frame from the first one on. */
const WATCH = () => {
  const w = { launchFrames: 0, frames: 0, noteFrames: 0, shownFor: 0, appAt: null as number | null, leftAt: null as number | null, start: 0, mark: null as string | null };
  (globalThis as unknown as { __start: typeof w }).__start = w;
  const drawn = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return false;
    const css = getComputedStyle(el);
    return css.display !== 'none' && css.visibility !== 'hidden';
  };
  const look = () => {
    const now = performance.now();
    w.frames++;
    w.start = (window as unknown as { __aflrLaunchStart?: number }).__aflrLaunchStart ?? 0;
    if (w.frames === 1) w.mark = document.documentElement.dataset.start ?? null;
    if (drawn('aflr-launch')) w.launchFrames++;
    if (drawn('aflr-restore')) w.noteFrames++;
    if (w.leftAt === null && document.querySelector('#aflr-launch.launch--out')) { w.leftAt = now; w.shownFor = now - w.start; }
    if (w.appAt === null && document.querySelector('#root:not([inert]) *')) w.appAt = now;
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
};
const watch = (page: Page) => page.evaluate(() => (globalThis as unknown as { __start: Watch }).__start);

const launch = (page: Page) => page.locator('#aflr-launch');
const topBar = (page: Page) => page.getByTestId('app-top-bar');
const record = (page: Page) => readMeta<{ hasCompletedFirstLaunch: boolean; completedAt?: string }>(page, 'launch');

/** Files of the 3D book, asked for since the last look. */
function bookRequests(page: Page) {
  const seen: string[] = [];
  page.on('request', (r) => { if (/StartupScene|bookTimeline/i.test(r.url())) seen.push(r.url()); });
  return seen;
}

/** The app was opened: the launch screen, at least `min` ms and not much longer. */
async function expectOpening(page: Page, min: 5000 | 10_000) {
  await expect(launch(page)).toBeVisible();
  await expect(launch(page)).toHaveAttribute('data-first-launch', String(min === 10_000), { timeout: 15_000 });
  await expect(launch(page)).toHaveCount(0, { timeout: 30_000 });
  const w = await watch(page);
  expect(w.launchFrames, 'launch screen frames').toBeGreaterThan(10);
  expect(w.shownFor, `at least ${min} ms`).toBeGreaterThanOrEqual(min);
  expect(w.shownFor, `not much longer than ${min} ms`).toBeLessThan(min + 2500);
}

/** A refresh: not one frame of the launch screen, no book, no wait. */
async function refresh(page: Page, how: () => Promise<unknown> = () => page.reload()) {
  const books = bookRequests(page);
  const url = page.url();
  await how();
  await expect(page.locator('#root:not([inert])')).toHaveCount(1, { timeout: 15_000 });
  await expect(launch(page)).toHaveCount(0);
  await page.waitForTimeout(400); // nothing appears afterwards either
  const w = await watch(page);
  expect(w.mark, 'recognised before the first frame').toBe('restore');
  expect(w.launchFrames, 'launch screen frames').toBe(0);
  expect(w.noteFrames, 'waiting-note frames').toBe(0);
  expect(w.appAt!, 'the app is back well inside the shortest launch').toBeLessThan(4000);
  expect(books, '3D book files').toEqual([]);
  expect(page.url(), 'same page').toBe(url);
  return w;
}

/** A device that has had its first launch and introduction, with real launch times from now on. */
async function setUp(page: Page) {
  await page.addInitScript({ path: MOCK_SPEECH });
  await page.goto('/');
  await skipOnboarding(page);
  await expect.poll(async () => (await record(page))?.hasCompletedFirstLaunch).toBe(true);
  await page.addInitScript(REAL_LAUNCH);
  await page.addInitScript(WATCH);
}

/** Every row of a table in the app's database. */
const rows = <T,>(page: Page, table: string) => page.evaluate((t) => new Promise<unknown[]>((resolve, reject) => {
  const open = indexedDB.open('aflr-rpm');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const get = open.result.transaction(t).objectStore(t).getAll();
    get.onsuccess = () => { open.result.close(); resolve(get.result); };
  };
}), table) as Promise<T[]>;

test('first-ever opening: 10 seconds; a refresh right after: none; closed and reopened: 5 seconds', async ({ page, context }) => {
  await page.addInitScript(REAL_LAUNCH);
  await page.addInitScript(WATCH);
  await page.addInitScript({ path: MOCK_SPEECH });
  await page.goto('/');
  await expectOpening(page, 10_000);
  await expect(page.getByTestId('kyle-intro')).toBeVisible();
  await expect.poll(async () => (await record(page))?.hasCompletedFirstLaunch).toBe(true);
  const completedAt = (await record(page))!.completedAt;

  await refresh(page);
  await skipOnboarding(page);
  await refresh(page);
  await expect(topBar(page)).toBeVisible();
  expect((await record(page))!.completedAt, 'the record is not rewritten').toBe(completedAt);

  // Every page closed, then the app opened again (as an installed app is).
  await page.close();
  const again = await context.newPage();
  await again.addInitScript(REAL_LAUNCH);
  await again.addInitScript(WATCH);
  await again.addInitScript({ path: MOCK_SPEECH });
  await again.goto('/');
  await expectOpening(again, 5000);
  await expect(topBar(again)).toBeVisible();
  expect((await record(again))!.completedAt).toBe(completedAt);
  // And a refresh of the reopened app.
  await refresh(again);
});

test('normal later opening: 5 seconds; refreshing the dashboard: straight back to it, however often and however it is done', async ({ page }) => {
  await setUp(page);
  await page.goto('/');
  await expectOpening(page, 5000);
  await expect(page.getByTestId('readiness-card')).toBeVisible();
  for (const how of [() => page.reload(), () => page.evaluate(() => location.reload()), () => page.reload()]) {
    await refresh(page, how);
    await expect(page.getByText('FUTURE ANNE FRANCINE LOVENARIO RODANILLO, RPm.')).toBeVisible();
    await expect(page.getByTestId('readiness-card')).toBeVisible();
  }
  // Refreshed in the middle of the 5-second launch: the rest of it is not played again.
  await page.goto('/');
  await expect(launch(page)).toBeVisible();
  await page.waitForTimeout(1200);
  await refresh(page);
});

test('moving between pages, Back and Forward: no launch screen', async ({ page, isMobile }) => {
  await setUp(page);
  await page.goto('/');
  await expectOpening(page, 5000);
  const before = (await watch(page)).launchFrames;
  const nav = isMobile ? page.locator('nav.mobile-bottom-nav') : page.locator('aside nav');
  await nav.getByRole('link', { name: /Exam/ }).click();
  await expect(page).toHaveURL(/\/exams$/);
  await nav.getByRole('link', { name: /HIMMEL/ }).click();
  await expect(page.getByTestId('chat-composer')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await nav.getByRole('link', { name: /Home|Dashboard/ }).click();
  await expect(page.getByTestId('readiness-card')).toBeVisible();
  await page.goBack();
  await page.goForward();
  await expect(page.getByTestId('readiness-card')).toBeVisible();
  await expect(launch(page)).toHaveCount(0);
  const w = await watch(page);
  expect(w.launchFrames, 'no launch screen frames since the app opened').toBe(before);
  // The same page load all along: nothing was reloaded on the way.
  expect(w.frames).toBeGreaterThan(before);
  // Refreshing one of the inner pages returns to it.
  await page.goto('/planner');
  await expectOpening(page, 5000);
  await refresh(page);
  await expect(page.getByRole('heading', { level: 1, name: 'My Study Planner' })).toBeVisible();
});

test('refresh in the HIMMEL chat: the chat page with the saved conversation, which goes on', async ({ page }) => {
  let answer: string | null = 'Reliability is the consistency of scores.';
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, providers: [{ id: 'groq', configured: true }] } }));
  await page.route('**/api/ai', (r) => (answer === null ? undefined : r.fulfill({ json: { ok: true, model: 'test-double', content: answer } })));
  await setUp(page);
  await page.goto('/himmel');
  await expectOpening(page, 5000);
  const messages = page.getByTestId('chat-messages');
  const ask = async (q: string) => { await page.getByTestId('chat-composer').getByRole('textbox').fill(q); await page.getByRole('button', { name: 'Send message' }).click(); };
  const saved = async () => (await rows<{ role: string }>(page, 'chatMessages')).length;

  await ask('What is reliability?');
  await expect(messages).toContainText('Reliability is the consistency of scores.');
  await expect.poll(saved).toBe(2);
  await refresh(page);
  await expect(messages).toContainText('What is reliability?');
  await expect(messages).toContainText('Reliability is the consistency of scores.');
  await expect(messages.getByRole('button', { name: 'Try again' })).toHaveCount(0);

  // The same conversation goes on: one saved chat, not two.
  answer = 'Validity is whether it measures what it should.';
  await ask('And validity?');
  await expect(messages).toContainText('Validity is whether it measures what it should.');
  await expect.poll(saved).toBe(4);
  expect(await rows(page, 'chats')).toHaveLength(1);

  // Refreshed while HIMMEL is still answering: the question is kept, and asking again is one tap.
  answer = null;
  await ask('Which one comes first?');
  await expect.poll(saved).toBe(5);
  await refresh(page);
  await expect(messages).toContainText('Which one comes first?');
  await expect(messages).toContainText('This question has no saved answer.');
  answer = 'Reliability comes first.';
  await messages.getByRole('button', { name: 'Try again' }).click();
  await expect(messages).toContainText('Reliability comes first.');
  await expect(messages).not.toContainText('This question has no saved answer.');
  await expect.poll(saved).toBe(6);
  await refresh(page);
  await expect(messages).toContainText('Reliability comes first.');
  expect(await rows(page, 'chats')).toHaveLength(1);

  // A new chat stays a new chat after a refresh; the old one is still in the history.
  if (!(await page.getByRole('button', { name: 'New chat' }).isVisible())) await page.getByTestId('chat-history-toggle').click();
  await page.getByRole('button', { name: 'New chat' }).click();
  await expect(messages).toContainText('What shall we study today?');
  await refresh(page);
  await expect(messages).toContainText('What shall we study today?');
  expect(await rows(page, 'chats')).toHaveLength(1);
});

test('refresh during an examination: the same question, answers, marks and time', async ({ page }) => {
  await setUp(page);
  await page.goto('/exams');
  await expectOpening(page, 5000);
  await page.getByRole('radio', { name: /Random Examination/ }).click();
  await page.getByRole('spinbutton', { name: 'Questions' }).fill('5');
  await page.getByRole('spinbutton', { name: 'Time limit (min)' }).fill('10');
  await page.getByRole('button', { name: 'Start examination' }).click();
  const choices = page.getByRole('radiogroup', { name: 'Answer choices' }).getByRole('radio');
  await expect(choices).toHaveCount(4);
  await choices.nth(2).click();
  await page.getByRole('button', { name: /Next/ }).click();
  await choices.nth(1).click();
  await page.getByRole('button', { name: 'Mark for review' }).click();
  type Attempt = { id: string; status: string; currentIndex: number; answers: (number | null)[]; marked: boolean[]; elapsedMs: number };
  const attempt = async () => (await rows<Attempt>(page, 'attempts'))[0];
  // The timer is saved every 5 seconds.
  await expect.poll(async () => (await attempt()).elapsedMs, { timeout: 15_000 }).toBeGreaterThanOrEqual(5000);
  const before = await attempt();
  expect(before).toMatchObject({ status: 'in-progress', currentIndex: 1 });
  expect(before.answers.filter((a) => a != null)).toHaveLength(2);
  const question = await page.locator('main h2, main h1').first().textContent();

  await refresh(page);
  await expect(page.getByText(/Question 2 of 5 · 2 answered · 1 marked/)).toBeVisible();
  await expect(choices.nth(1)).toHaveAttribute('aria-checked', 'true');
  expect(await page.locator('main h2, main h1').first().textContent()).toBe(question);
  const clock = (await page.locator('main').innerText()).match(/\b0?9:(\d\d)\b/);
  expect(clock, 'time left goes on from where it was').toBeTruthy();
  expect(Number(clock![1])).toBeLessThanOrEqual(55);
  const after = await attempt();
  expect(after).toMatchObject({ id: before.id, status: 'in-progress', currentIndex: 1, answers: before.answers, marked: before.marked });
  expect(after.elapsedMs).toBeGreaterThanOrEqual(before.elapsedMs);
  expect(await rows(page, 'attempts')).toHaveLength(1);
});

test('refresh during the first launch: no second launch screen, the setup is finished and remembered', async ({ page }) => {
  await page.addInitScript(REAL_LAUNCH);
  await page.addInitScript(WATCH);
  await page.addInitScript({ path: MOCK_SPEECH });
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  await page.route(/\/data\/questions\.json/, async (route) => { await gate; await route.continue().catch(() => undefined); });
  await page.goto('/');
  await expect(launch(page).getByRole('status')).toHaveText('Downloading study materials…');
  expect((await record(page))?.hasCompletedFirstLaunch).toBe(false);
  await page.reload();
  // The download is still held: after a while one quiet line says so, and it is not the launch screen.
  await expect(page.getByTestId('restore').getByRole('status')).toHaveText('Downloading study materials…');
  await expect(page.getByTestId('restore')).toBeVisible({ timeout: 6000 });
  expect((await record(page))?.hasCompletedFirstLaunch, 'not finished yet').toBe(false);
  release();
  await expect(page.getByTestId('kyle-intro')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('restore')).toHaveCount(0);
  expect((await watch(page)).launchFrames).toBe(0);
  await expect.poll(async () => (await record(page))?.hasCompletedFirstLaunch).toBe(true);
  await page.goto('/');
  await expectOpening(page, 5000);
});

test('a refresh on a device that has never started the app is its first launch: 10 seconds', async ({ page, context }) => {
  await setUp(page);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Storage.clearDataForOrigin', { origin: 'http://localhost:4173', storageTypes: 'all' });
  await page.reload();
  await expectOpening(page, 10_000);
  await expect(page.getByTestId('kyle-intro')).toBeVisible();
  await expect.poll(async () => (await record(page))?.hasCompletedFirstLaunch).toBe(true);
});

test.describe('without the cached files', () => {
  test.use({ serviceWorkers: 'block' });
  test('a problem while refreshing is said at once, with a working retry, and no launch screen', async ({ page }) => {
    await setUp(page);
    // New study materials are announced, but their download fails.
    await page.route('**/data/manifest.json', async (r) => { const res = await r.fetch(); await r.fulfill({ json: { ...(await res.json()), version: 'newer' } }); });
    await page.route(/\/data\/questions\.json/, (r) => r.abort('internetdisconnected'));
    await page.reload();
    const box = page.getByTestId('restore');
    await expect(box.getByRole('alert')).toContainText("We couldn't finish setting up", { timeout: 2400 });
    await expect(box).toBeVisible();
    await page.unroute(/\/data\/questions\.json/);
    await box.getByRole('button', { name: 'Try again' }).click();
    await expect(topBar(page)).toBeVisible({ timeout: 30_000 });
    await expect(box).toHaveCount(0);
    expect((await watch(page)).launchFrames).toBe(0);
  });
});

test('HIMMEL welcomes on an opening, not on a refresh', async ({ page }) => {
  await setUp(page);
  await page.addInitScript(GREETING);
  await page.goto('/');
  await expectOpening(page, 5000);
  await expect(page.getByTestId('welcome-greeting')).toBeVisible();
  await refresh(page);
  await expect(page.getByTestId('readiness-card')).toBeVisible();
  await page.waitForTimeout(1200);
  await expect(page.getByTestId('welcome-greeting')).toHaveCount(0);
});
