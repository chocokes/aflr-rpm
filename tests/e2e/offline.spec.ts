import { expect, test } from './fixtures';
import { openApp, skipOnboarding } from './helpers';

test.describe('offline', () => {
  test('after the first visit the app, lessons and exams work with no network', async ({ page, context, isMobile }) => {
    test.skip(isMobile, 'covered on desktop');
    await openApp(page);
    await skipOnboarding(page);
    // The service worker installs and precaches the app shell and the question bank.
    await page.waitForFunction(async () => !!(await navigator.serviceWorker.ready).active, null, { timeout: 60_000 });
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30_000 });

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText('FUTURE ANNE FRANCINE LOVENARIO RODANILLO, RPm.')).toBeVisible();

    // A lesson opened for the first time while offline (served from IndexedDB, not the network).
    await page.goto('/lessons/pas-02');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText('Key definitions')).toBeVisible();

    // An exam can be generated and taken offline.
    await page.goto('/exams');
    await page.getByRole('radio', { name: /Random Examination/ }).click();
    await page.getByRole('spinbutton', { name: 'Questions' }).fill('3');
    await page.getByRole('button', { name: 'Start examination' }).click();
    await expect(page.getByText('Question 1 of 3')).toBeVisible();
    // Answer and submit offline; the score is saved on the device and survives a relaunch.
    const choices = page.getByRole('radiogroup', { name: 'Answer choices' }).getByRole('radio');
    for (let i = 0; i < 3; i++) {
      await choices.nth(0).click();
      if (i < 2) await page.getByRole('button', { name: /Next/ }).click();
    }
    await page.getByRole('button', { name: /Finish/ }).click();
    await page.getByRole('button', { name: 'Submit now' }).click();
    await expect(page).toHaveURL(/\/exams\/results\//);
    const score = (await page.getByText(/\d+(\.\d+)?%/).first().innerText()).trim();
    await page.reload();
    await expect(page.getByText(score).first()).toBeVisible();
    await page.goto('/reports');
    await expect(page.getByRole('heading', { name: 'Examination reports' }).locator('..').getByText('Random Examination')).toBeVisible();

    // Flashcards and notes work offline too.
    await page.goto('/flashcards');
    await expect(page.getByText(/\d+ left in this session/)).toBeVisible();
    await page.goto('/notes');
    await page.getByRole('button', { name: 'New note' }).click();
    await page.getByRole('dialog', { name: 'New note' }).getByLabel('Title').fill('Written offline');
    await page.getByRole('dialog', { name: 'New note' }).getByRole('button', { name: 'Save' }).click();
    // The dialog closes when the note is stored; the list shows it a moment earlier.
    await expect(page.getByRole('dialog', { name: 'New note' })).toBeHidden();
    await expect(page.getByText('Written offline')).toBeVisible();

    // HIMMEL says honestly why it cannot answer, instead of pretending.
    await page.goto('/himmel');
    await page.getByRole('textbox', { name: 'Message HIMMEL' }).fill('What is reliability?');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByText(/offline|no offline model|Download an offline model/i).first()).toBeVisible({ timeout: 20_000 });

    // Back online: the app works normally and nothing written offline was lost.
    await context.setOffline(false);
    await page.goto('/notes');
    await expect(page.getByText('Written offline')).toBeVisible();
    await page.goto('/reports');
    await expect(page.getByRole('heading', { name: 'Examination reports' }).locator('..').getByText('Random Examination')).toBeVisible();
  });
});
