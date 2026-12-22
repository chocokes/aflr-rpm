import { expect, test } from './fixtures';
import { MOCK_SPEECH, openApp, skipOnboarding } from './helpers';
import { PERSONA } from '../../src/ai/persona';

/**
 * The AI tutor is HIMMEL everywhere a user can see or hear it. The only "Kyle" allowed on screen
 * is the creator: "Kyle Pontipedra", and the official name-origin story, which speaks of him.
 */
const PAGES = ['/', '/subjects', '/subjects/assessment', '/lessons/pas-02', '/exams', '/flashcards', '/himmel', '/weakness', '/analytics', '/achievements', '/planner', '/notes', '/import', '/reports', '/review', '/settings', '/help'];

/** On-screen text with the creator's name removed: what is left must not mention KYLE/Kyle. */
const leftoverKyle = (text: string) =>
  PERSONA.nameOrigin.reduce((t, line) => t.split(line).join(''), text)
    .replace(/Kyle Pontipedra/g, '')
    .match(/.{0,40}\bkyle\b.{0,40}/gi) ?? [];

test.describe('HIMMEL identity', () => {
  test.skip(({ isMobile }) => isMobile, 'covered on desktop; the phone navigation is checked below');

  test('first-launch introduction: HIMMEL introduces himself, in text and in speech', async ({ page }) => {
    await openApp(page);
    const intro = page.getByTestId('kyle-intro');
    await expect(intro.getByRole('heading', { name: 'Meet HIMMEL' })).toBeVisible();
    await expect(intro).toContainText('Hi, Anne! Finally, we meet!');
    await intro.getByRole('button', { name: /Play introduction/ }).click();
    await expect.poll(() => page.evaluate(() => (window.speechSynthesis as unknown as { log: string[] }).log.join(' ')), { timeout: 15_000 })
      .toContain("I'm Himmel, your personal AI Psychology Study Companion");
    // The whole text is on screen (checked word for word in intro.spec.ts).
    await expect(intro).toContainText("I'm Himmel, your personal AI Psychology Study Companion here in AFLR RPm.");
    await expect(intro).toContainText('I was created by Kyle Pontipedra');
    await expect(intro).toContainText('— Himmel 💙');
    expect(leftoverKyle(await intro.innerText())).toEqual([]);
  });

  test('navigation, status and every page say HIMMEL, never KYLE', async ({ page }) => {
    await openApp(page);
    await skipOnboarding(page);
    const sidebar = page.getByRole('complementary', { name: 'Sidebar' });
    await expect(sidebar.getByRole('link', { name: 'Ask HIMMEL' })).toBeVisible();
    await expect(page.getByRole('banner')).toContainText(/HIMMEL · (Auto Hybrid|Local AI Only)/);
    await expect(page.getByRole('button', { name: 'Ask HIMMEL' }).or(page.getByRole('link', { name: 'Ask HIMMEL' })).first()).toBeVisible();

    const found: string[] = [];
    for (const path of PAGES) {
      await page.goto(path);
      await expect(page.locator('main')).not.toHaveText(/^\s*Loading(…|\.\.\.)?\s*$/, { timeout: 15_000 });
      await page.waitForTimeout(250);
      // Expand collapsible help so its text is included (in one step: clicking would shrink the
      // set of closed panels while iterating over it).
      await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
      const text = await page.evaluate(() => document.body.innerText);
      const attrs = await page.evaluate(() => [...document.querySelectorAll('[aria-label],[title],img[alt]')].map((e) => `${e.getAttribute('aria-label') ?? ''} ${e.getAttribute('title') ?? ''} ${e.getAttribute('alt') ?? ''}`).join(' '));
      for (const hit of [...leftoverKyle(text), ...leftoverKyle(attrs)]) found.push(`${path}: …${hit}…`);
    }
    expect(found).toEqual([]);
  });

  test('the name origin is explained on the Help page', async ({ page }) => {
    await openApp(page);
    await skipOnboarding(page); // the walkthrough runs on the dashboard
    await page.goto('/help');
    await page.getByText('Why the name HIMMEL?').click();
    await expect(page.getByText("HIMMEL was named after Himmel from the anime Frieren: Beyond Journey's End.")).toBeVisible();
    await expect(page.getByText(/reflect the personality of HIMMEL's creator, Kyle Pontipedra/)).toBeVisible();
  });

  test('old /kyle links still work: they open HIMMEL with their context', async ({ page }) => {
    await openApp(page);
    await skipOnboarding(page);
    await page.goto('/kyle?lesson=pas-02');
    await expect(page).toHaveURL(/\/himmel$/);
    await expect(page.getByText('Context attached:')).toContainText('Statistics for Measurement');
  });
});

test('phone: bottom navigation labels the tutor HIMMEL', async ({ browser, isMobile }) => {
  test.skip(isMobile, 'emulates the phone explicitly; run once');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.addInitScript({ path: MOCK_SPEECH });
  await page.goto('/');
  await skipOnboarding(page);
  const nav = page.getByRole('navigation', { name: 'Primary' }).filter({ visible: true });
  await expect(nav.getByRole('link', { name: 'HIMMEL' })).toBeVisible();
  await nav.getByRole('link', { name: 'HIMMEL' }).click();
  await expect(page).toHaveURL(/\/himmel$/);
  await context.close();
});
