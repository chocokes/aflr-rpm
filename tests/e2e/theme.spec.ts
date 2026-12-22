import { expect, test } from './fixtures';
import { openApp, skipOnboarding } from './helpers';

const PAGES = ['/', '/subjects', '/subjects/assessment', '/lessons/pas-02', '/exams', '/flashcards', '/weakness', '/analytics', '/achievements', '/planner', '/notes', '/import', '/reports', '/review', '/himmel', '/settings', '/help'];
const isDark = () => document.documentElement.classList.contains('dark');

for (const [choice, os] of [['Light', 'dark'], ['Dark', 'light']] as const) {
  test.describe(`${choice} chosen on a ${os} device`, () => {
    test.use({ colorScheme: os });
    test('is kept after a refresh, on every page, with no flash of the other theme', async ({ page }, info) => {
      test.skip(info.project.name !== 'desktop', 'one size is enough');
      const dark = choice === 'Dark';
      await openApp(page);
      await skipOnboarding(page);
      await page.goto('/settings');
      expect(await page.evaluate(isDark), 'System Default follows the device').toBe(!dark);
      await page.getByRole('radio', { name: choice }).or(page.getByRole('button', { name: choice, exact: true })).first().click();
      await expect.poll(() => page.evaluate(isDark)).toBe(dark);
      await expect.poll(() => page.evaluate(() => localStorage.getItem('aflr-theme'))).toBe(choice.toLowerCase());

      // Every theme the page has from its first moment, before React and while the database is read.
      await page.addInitScript(() => {
        const seen: string[] = [];
        (window as unknown as { __themes: string[] }).__themes = seen;
        const record = () => { const now = `${getComputedStyle(document.documentElement).colorScheme}/${localStorage.getItem('aflr-theme')}`; if (seen.at(-1) !== now) seen.push(now); };
        new MutationObserver(record).observe(document, { attributes: true, subtree: true, attributeFilter: ['class', 'style'] });
        window.addEventListener('DOMContentLoaded', record);
      });
      const want = `${choice.toLowerCase()}/${choice.toLowerCase()}`;
      for (const path of PAGES) {
        await page.goto(path);
        await expect(page.locator('main')).toBeVisible();
        await page.waitForTimeout(150);
        expect(await page.evaluate(() => (window as unknown as { __themes: string[] }).__themes.filter((t) => !t.startsWith('normal'))), path).toEqual([want]);
      }
    });
  });
}

test('System Default follows the device while the app is open', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one size is enough');
  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page);
  await skipOnboarding(page);
  expect(await page.evaluate(isDark)).toBe(false);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => page.evaluate(isDark)).toBe(true);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => page.evaluate(isDark)).toBe(false);
});
