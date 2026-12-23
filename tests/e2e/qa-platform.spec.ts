import type { Page } from '@playwright/test';
import { rows, takeExam, type Attempt } from './db';
import { expect, test } from './fixtures';
import { openApp, skipOnboarding } from './helpers';
import { seedHistory, TYPICAL } from './seed';

/** What the app does when loading, storage or records go wrong, and with two tabs open. */
test.describe.configure({ timeout: 120_000 });
test.beforeEach(({}, info) => { test.skip(info.project.name !== 'desktop', 'the same code on every size'); });

const start = async (page: Page, path?: string) => { await openApp(page); await skipOnboarding(page); if (path) await page.goto(path); };
const startExam = async (page: Page, n: number) => {
  await page.goto('/exams');
  await page.getByRole('radio', { name: /Random Examination/ }).click();
  await page.getByRole('spinbutton', { name: 'Questions' }).fill(String(n));
  await page.getByRole('button', { name: 'Start examination' }).click();
  await page.waitForURL(/\/exams\/take\//);
};

test.describe('without a service worker', () => {
  test.use({ serviceWorkers: 'block', allowPageErrors: true });

  test('a page whose code is missing after an update: one reload, then a message; navigation still works', async ({ page }) => {
    await start(page);
    let asked = 0;
    await page.route(/assets\/Achievements-.*\.js/, (r) => { asked++; return r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' }); });
    await page.getByRole('link', { name: 'Achievements' }).first().click();
    await expect(page.getByTestId('page-error')).toContainText('This page could not be loaded');
    await page.waitForTimeout(3000);
    expect(asked, 'no reload loop').toBeLessThanOrEqual(3);
    await page.getByRole('link', { name: 'My Study Planner' }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'My Study Planner' })).toBeVisible();
    await page.unroute(/assets\/Achievements-.*\.js/);
    await page.goto('/achievements');
    await expect(page.getByRole('heading', { level: 1, name: 'Achievements' })).toBeVisible();
  });

  test('the first download never answers: the launch screen says so and Try again works', async ({ page }) => {
    let dead = true;
    await page.route('**/data/manifest.json', (r) => (dead ? undefined : r.continue()));
    await page.goto('/');
    const splash = page.getByTestId('splash');
    await expect(splash.getByRole('alert')).toContainText('This is taking longer than usual.', { timeout: 25_000 });
    dead = false;
    await splash.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('kyle-intro')).toBeVisible({ timeout: 60_000 });
  });

  test('a dead connection does not hold up an app that is already set up', async ({ page }) => {
    await start(page);
    await page.route('**/data/manifest.json', () => undefined);
    const name = page.getByText('FUTURE ANNE FRANCINE LOVENARIO RODANILLO, RPm.');
    // Opened again: it waits a few seconds for an answer, then opens with what it has.
    let t = Date.now();
    await page.goto('/');
    await expect(page.getByTestId('splash')).toBeHidden({ timeout: 20_000 });
    await expect(name).toBeVisible();
    expect(Date.now() - t).toBeLessThan(12_000);
    // Refreshed: it hardly waits at all.
    t = Date.now();
    await page.reload();
    await expect(name).toBeVisible();
    expect(Date.now() - t).toBeLessThan(4500);
  });
});

test('a database that never opens: a message with a retry, not endless loading', async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.getItem('works')) IDBFactory.prototype.open = function () { return new EventTarget() as IDBOpenDBRequest; }; });
  await page.goto('/');
  await expect(page.getByTestId('splash').getByRole('alert')).toContainText('This is taking longer than usual.', { timeout: 25_000 });
  await page.evaluate(() => sessionStorage.setItem('works', '1'));
  await page.getByTestId('splash').getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('kyle-intro')).toBeVisible({ timeout: 60_000 });
});

test.describe('damaged records', () => {
  test.use({ allowPageErrors: true });
  test('rows with missing fields never blank the app or stop the navigation', async ({ page }) => {
    await start(page);
    await seedHistory(page, TYPICAL);
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open('aflr-rpm'); r.onsuccess = () => ok(r.result); });
      const tables = ['attempts', 'planner', 'notes', 'flashcards', 'readiness', 'bookmarks'];
      const t = db.transaction([...tables, 'xpEvents'], 'readwrite');
      for (const n of tables) t.objectStore(n).put(n === 'readiness' ? { date: 'broken' } : { id: 'broken', status: 'submitted' });
      t.objectStore('xpEvents').put({ key: 'broken' });
      await new Promise((ok) => { t.oncomplete = ok; });
      db.close();
    });
    for (const path of ['/', '/planner', '/notes', '/flashcards', '/achievements', '/analytics', '/weakness', '/reports', '/exams', '/settings']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 }).first(), path).toBeVisible();
      await expect(page.getByRole('link', { name: 'Dashboard' }).first(), path).toBeVisible();
    }
    // The good records are still there.
    expect((await rows<Attempt>(page, 'attempts')).filter((a) => a.id.startsWith('seed'))).toHaveLength(6);
  });
});

test('storage full during an exam: it is said, the answers on screen stay, and submitting works once there is space', async ({ page }) => {
  await start(page);
  await startExam(page, 3);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    (window as unknown as { full: boolean }).full = true;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...a: Parameters<typeof put>) {
      if ((window as unknown as { full: boolean }).full) throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, a);
    };
  });
  const choices = page.getByRole('radiogroup', { name: 'Answer choices' }).getByRole('radio');
  await choices.first().click();
  await expect(page.getByTestId('toast').first()).toContainText('could not be saved');
  await expect(choices.first()).toBeChecked();
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await page.getByRole('button', { name: 'Submit now' }).click();
  await expect(page.getByTestId('toast').filter({ hasText: 'Could not submit' }).first()).toBeVisible();
  await expect(page).toHaveURL(/\/exams\/take\//);
  await page.evaluate(() => { (window as unknown as { full: boolean }).full = false; });
  await page.getByRole('button', { name: 'Submit now' }).click();
  await expect(page).toHaveURL(/\/exams\/results\//);
  const [a] = await rows<Attempt & { result: { answered: number } }>(page, 'attempts');
  expect(a.result.answered).toBe(1);
});

test('two tabs: one exam counts once, and changes in one tab show in the other', async ({ page, context }) => {
  await start(page);
  await startExam(page, 5);
  const two = await context.newPage();
  await two.addInitScript(() => { (window as unknown as { __aflrLaunchMinMs: number }).__aflrLaunchMinMs = 0; (window as unknown as { __aflrNoGreeting: boolean }).__aflrNoGreeting = true; });
  await two.goto(page.url());
  await expect(two.getByText('Question 1 of 5')).toBeVisible();
  await takeExam(page, () => 'wrong');
  await two.getByRole('button', { name: 'Submit', exact: true }).click();
  await two.getByRole('button', { name: 'Submit now' }).click();
  await expect(two).toHaveURL(/\/exams\/results\//);
  await page.waitForTimeout(1500);
  const stats = await rows<{ seen: number; wrong: number }>(page, 'questionStats');
  expect(stats).toHaveLength(5);
  expect(stats.every((s) => s.seen === 1 && s.wrong === 1), 'counted once').toBe(true);
  expect((await rows<{ source: string }>(page, 'flashcards')).filter((c) => c.source === 'mistake')).toHaveLength(5);
  const xp = await rows<{ key: string }>(page, 'xpEvents');
  expect(new Set(xp.map((e) => e.key)).size).toBe(xp.length);

  await two.goto('/notes');
  await page.goto('/notes');
  await page.getByRole('button', { name: 'New note' }).click();
  const d = page.getByRole('dialog', { name: 'New note' });
  await d.getByLabel('Title').fill('From the other tab');
  await d.getByRole('button', { name: 'Save' }).click();
  await expect(two.getByText('From the other tab')).toBeVisible();
});

test('installable, and links straight to a page work', async ({ page }) => {
  await start(page);
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.ready).active, null, { timeout: 60_000 });
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  expect(installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito')).toEqual([]);
  await page.goto('/subjects/abnormal');
  await expect(page.getByRole('heading', { level: 1, name: 'Abnormal Psychology' })).toBeVisible();
  await page.goto('/exams/results/does-not-exist');
  await expect(page.locator('main')).not.toBeEmpty();
});
