import { expect, test } from '@playwright/test';
import { openApp, skipOnboarding } from './helpers';

test.describe('lessons', () => {
  test('each subject lists its lessons and a lesson shows its content and review status', async ({ page }) => {
    await openApp(page);
    await skipOnboarding(page);

    const expected = { developmental: 11, abnormal: 12, industrial: 11, assessment: 13 } as const;
    for (const [subject, count] of Object.entries(expected)) {
      await page.goto(`/subjects/${subject}`);
      await expect(page.locator(`a[href^="/lessons/"]`)).toHaveCount(count);
    }

    await page.goto('/lessons/abn-06');
    await expect(page.getByRole('heading', { level: 1, name: 'Depressive and Bipolar Disorders' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Bipolar and related disorders' })).toBeVisible();
    await expect(page.getByText('Key definitions')).toBeVisible();
    await expect(page.getByText('Researchers & theorists')).toBeVisible();
    // A lesson that has not passed independent review must say so; it must never claim expert review.
    const chip = page.getByTestId('lesson-status');
    await expect(chip).toHaveText(/Review pending|AI-checked/);
    await expect(page.getByText('Expert-reviewed')).toHaveCount(0);
    await expect(page.getByText(/written with AI assistance/)).toBeVisible();
  });

  test('lesson navigation and practice from a lesson', async ({ page, isMobile }) => {
    test.skip(isMobile, 'covered on desktop');
    await openApp(page);
    await skipOnboarding(page);
    await page.goto('/lessons/dev-01');
    await expect(page.getByText('Lesson 1 of 11')).toBeVisible();
    await page.getByRole('link', { name: /Heredity, Prenatal Development and Birth/ }).click();
    await expect(page).toHaveURL(/\/lessons\/dev-02$/);
    await page.getByRole('button', { name: 'Practice' }).click();
    await expect(page).toHaveURL(/\/exams\/take\//);
    await expect(page.getByText(/Question 1 of/)).toBeVisible();
  });
});
