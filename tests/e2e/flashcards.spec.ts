import { expect, test } from './fixtures';
import { openApp, skipOnboarding } from './helpers';

test('review glossary flashcards with spaced repetition', async ({ page }) => {
  await openApp(page);
  await skipOnboarding(page);
  await page.goto('/flashcards');
  const left = page.getByText(/\d+ left in this session/);
  await expect(left).toBeVisible();
  const before = Number((await left.textContent())!.match(/(\d+) left/)![1]);
  expect(before).toBeGreaterThan(0);

  // Flip, then rate. "Good" on a new card schedules it for tomorrow.
  await page.getByRole('button', { name: 'Show answer' }).click();
  const good = page.getByRole('button', { name: /^Good/ });
  await expect(good).toContainText('1d');
  await good.click();
  await expect(page.getByText('1 reviewed')).toBeVisible();
  await expect(left).toHaveText(`${before - 1} left in this session`);

  // Keyboard: Space flips, 1 = Again (back in 10 minutes).
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: /^Again/ })).toContainText('10m');
  await page.keyboard.press('1');
  await expect(page.getByText('2 reviewed')).toBeVisible();

  // Progress is stored on the device: the reviewed card is no longer due after a reload.
  await page.reload();
  await expect(left).toBeVisible();
  const after = Number((await left.textContent())!.match(/(\d+) left/)![1]);
  expect(after).toBeLessThan(before);
});
