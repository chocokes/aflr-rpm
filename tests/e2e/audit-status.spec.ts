import type { Page } from '@playwright/test';
import { currentAttempt, rows, takeExam, type Item } from './db';
import { expect, test } from './fixtures';
import { openApp, skipOnboarding } from './helpers';

/** The reference check of the question bank: what the examinee sees, and which items the mock board may use. */

test.describe.configure({ timeout: 240_000 });

interface Audited extends Item {
  validation?: { audit?: { status: string; basis?: string; sources?: { title: string; url?: string }[]; note?: string }; crossCheck?: { agreement: string } };
}

async function begin(page: Page, mode: RegExp, count: number) {
  await page.goto('/exams');
  await page.getByRole('radio', { name: mode }).click();
  await page.getByRole('spinbutton', { name: 'Questions' }).fill(String(count));
  await page.getByRole('button', { name: 'Start examination' }).click();
  await page.waitForURL(/\/exams\/take\//);
}

test('the mock board exam uses only checked answers, and shows no answer before it is submitted', async ({ page, isMobile }) => {
  test.skip(isMobile, 'same data and rules on every screen size');
  await openApp(page); await skipOnboarding(page);
  const bank = new Map((await rows<Audited>(page, 'questions')).map((q) => [q.id, q]));

  await begin(page, /Full Mock Board/, 200);
  const attempt = await currentAttempt(page);
  expect(attempt.questionIds).toHaveLength(200);
  expect(new Set(attempt.questionIds).size, 'no question twice').toBe(200);
  for (const id of attempt.questionIds) {
    const q = bank.get(id)!;
    expect(q.validation?.audit?.status, `${id}: verified against a source or by calculation`).toBe('verified');
    expect(q.status, `${id}: not waiting for review`).not.toBe('REVIEW_REQUIRED');
  }

  // Before the exam is submitted nothing on the page says which choice is right, even after answering.
  const main = page.locator('main');
  const choices = page.getByRole('radiogroup', { name: 'Answer choices' }).getByRole('radio');
  for (let i = 0; i < 5; i++) {
    const q = bank.get(attempt.questionIds[i])!;
    await page.getByText(new RegExp(`^Question ${i + 1} of 200\\b`)).waitFor();
    await choices.nth(1).click();
    const html = await main.innerHTML();
    expect(html, 'no explanation').not.toContain(q.explanation.slice(0, 40));
    expect(html, 'no answer mark').not.toMatch(/Correct answer|Your answer \(incorrect\)|border-success|the answer is/);
    await page.getByRole('button', { name: 'Next', exact: true }).click();
  }
});

test('results name the reference that each verified answer was checked against', async ({ page }) => {
  await openApp(page); await skipOnboarding(page);
  await begin(page, /Full Mock Board/, 10);
  const { attempt, bank } = await takeExam(page, (i) => (i % 2 ? 'wrong' : 'right'));
  await page.getByRole('tab', { name: /^All/ }).click({ timeout: 10_000 });
  const badges = page.getByTestId('audit-badge');
  await expect(badges).toHaveCount(10);
  for (const b of await badges.all()) expect(await b.getAttribute('data-audit')).toBe('verified');
  const withSource = attempt.questionIds.map((id) => bank.get(id) as Audited).find((q) => q.validation?.audit?.sources?.length)!;
  await expect(page.getByTestId('question-references').filter({ hasText: withSource.validation!.audit!.sources![0].title }).first()).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'long source names do not widen the page').toBeLessThanOrEqual(0);
});

test('Content Review filters by reference check, and its counts match the database', async ({ page }) => {
  await openApp(page); await skipOnboarding(page);
  const bank = (await rows<Audited>(page, 'questions')).filter((q) => q.source === 'bank');
  const count = (s: string) => bank.filter((q) => (q.validation?.audit?.status ?? 'unverified') === s).length;
  expect(count('verified') + count('unverified') + count('duplicate') + count('academic-review') + count('needs-revision') + count('outdated')).toBe(1500);

  await page.goto('/review');
  const filter = page.getByLabel('Reference check', { exact: true });
  for (const s of ['verified', 'unverified', 'duplicate', 'academic-review']) {
    await filter.selectOption(s);
    await expect(page.getByText(`${count(s)} items`, { exact: true })).toBeVisible();
    const shown = await page.getByTestId('audit-badge').evaluateAll((all) => all.map((b) => b.getAttribute('data-audit')));
    expect(new Set(shown).size, `${s}: only that status is listed`).toBeLessThanOrEqual(1);
    if (count(s)) expect(shown[0]).toBe(s);
  }

  await page.getByRole('tab', { name: /report|quality/i }).click();
  const report = page.getByTestId('audit-report');
  await expect(report).toContainText(String(count('verified')));
  await expect(report).toContainText(String(count('unverified')));
});
