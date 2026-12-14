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

    // HIMMEL says honestly why it cannot answer, instead of pretending.
    await page.goto('/himmel');
    await page.getByRole('textbox').first().fill('What is reliability?');
    await page.keyboard.press('Enter');
    await expect(page.getByText(/offline|no offline model|Download an offline model/i).first()).toBeVisible({ timeout: 20_000 });

    await context.setOffline(false);
  });
});
