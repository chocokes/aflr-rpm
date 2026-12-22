import { expect, test } from './fixtures';
import { openApp, skipOnboarding } from './helpers';

async function setupExam(page: import('@playwright/test').Page, mode: RegExp, count: number, minutes?: number) {
  await page.goto('/exams');
  await page.getByRole('radio', { name: mode }).click();
  await page.getByRole('spinbutton', { name: 'Questions' }).fill(String(count));
  await page.getByRole('spinbutton', { name: 'Time limit (min)' }).fill(minutes ? String(minutes) : '');
}

test.describe('examinations', () => {
  test('take an exam, survive a reload mid-exam, submit and see results', async ({ page }) => {
    await openApp(page);
    await skipOnboarding(page);
    await setupExam(page, /Random Examination/, 5);
    await page.getByRole('button', { name: 'Start examination' }).click();
    await expect(page).toHaveURL(/\/exams\/take\//);
    await expect(page.getByText('Question 1 of 5 · 0 answered')).toBeVisible();

    const choices = page.getByRole('radiogroup', { name: 'Answer choices' }).getByRole('radio');
    await expect(choices).toHaveCount(4);
    await choices.nth(0).click();
    await expect(choices.nth(0)).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('button', { name: /Next/ }).click();
    await choices.nth(1).click();
    await page.getByRole('button', { name: 'Mark for review' }).click();

    // Autosave: every change is written to IndexedDB at once. Wait until the write has landed
    // (a reload a few milliseconds after a click would abort it, like killing the tab mid-write),
    // then reload: the exam resumes exactly where the examinee was.
    await expect.poll(() => page.evaluate(() => new Promise<string>((resolve) => {
      const open = indexedDB.open('aflr-rpm');
      open.onsuccess = () => {
        const req = open.result.transaction('attempts').objectStore('attempts').getAll();
        req.onsuccess = () => {
          const a = (req.result as { status: string; currentIndex: number; answers: unknown[]; marked: boolean[] }[]).find((x) => x.status === 'in-progress');
          open.result.close();
          resolve(a ? `${a.currentIndex}|${a.answers.filter((x) => x != null).length}|${a.marked.filter(Boolean).length}` : 'none');
        };
      };
    }))).toBe('1|2|1');
    await page.reload();
    await expect(page.getByText(/Question 2 of 5 · 2 answered · 1 marked/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Marked', exact: true })).toBeVisible();

    for (let i = 2; i < 5; i++) {
      await page.getByRole('button', { name: /Next/ }).click();
      await choices.nth(2).click();
    }
    await page.getByRole('button', { name: /Finish/ }).click();
    await page.getByRole('button', { name: 'Submit now' }).click();
    await expect(page).toHaveURL(/\/exams\/results\//);
    await expect(page.getByText(/Passed|Not yet passing/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /PDF report/ })).toBeVisible();

    // The exam now counts toward analytics.
    await page.goto('/analytics');
    await expect(page.getByText(/No exams yet/i)).toHaveCount(0);
  });

  test('mock board uses the PRC weights and the RA 10029 passing rule', async ({ page, isMobile }) => {
    test.skip(isMobile, 'covered on desktop');
    await openApp(page);
    await skipOnboarding(page);
    await page.goto('/exams');
    await page.getByRole('radio', { name: /Full Mock Board Examination/ }).click();
    await expect(page.getByRole('spinbutton', { name: 'Questions' })).toHaveValue('200');
    const dist = page.getByText('Distribution (PRC weights)').locator('..');
    await expect(dist).toContainText('Assessment: 80');
    await expect(dist).toContainText(/Developmental: 40|Dev.*: 40/);
    await expect(dist).toContainText('RA 10029 §18');
    await page.getByRole('button', { name: 'Start examination' }).click();
    await expect(page.getByText('Question 1 of 200')).toBeVisible();
  });

  test('the timer submits the exam automatically when time runs out', async ({ page, isMobile }) => {
    test.skip(isMobile, 'covered on desktop');
    await page.clock.install();
    await openApp(page);
    await skipOnboarding(page);
    await setupExam(page, /Random Examination/, 3, 1);
    await page.getByRole('button', { name: 'Start examination' }).click();
    await expect(page.getByText('Question 1 of 3')).toBeVisible();
    await page.getByRole('radiogroup', { name: 'Answer choices' }).getByRole('radio').first().click();
    await page.clock.runFor(62_000);
    await expect(page).toHaveURL(/\/exams\/results\//, { timeout: 15_000 });
  });

  test('practice mode shows the key and explanation right after answering', async ({ page, isMobile }) => {
    test.skip(isMobile, 'covered on desktop');
    await openApp(page);
    await skipOnboarding(page);
    await setupExam(page, /Sequential Examination/, 3);
    await page.getByRole('button', { name: 'Start examination' }).click();
    await page.getByRole('radiogroup', { name: 'Answer choices' }).getByRole('radio').first().click();
    await expect(page.getByLabel('Correct answer')).toBeVisible();
  });
});
