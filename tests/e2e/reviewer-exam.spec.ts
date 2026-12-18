import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openApp, skipOnboarding } from './helpers';
import { ABNORMAL_REVIEWER, ASSESSMENT_REVIEWER } from './reviewer-exam.data';

/**
 * Reviewer Import Examination, end to end on the real app: two reviewers are imported and saved
 * through Reviewer Import (nothing is seeded behind the app's back), then exams are built from them.
 */

test.describe.configure({ timeout: 240_000 });

/** Imports a text reviewer and waits for its candidates. Returns the import's id. */
async function importReviewer(page: Page, name: string, text: string, found: number): Promise<string> {
  await page.goto('/import');
  await page.getByLabel('Choose a reviewer file').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
  await page.getByRole('checkbox', { name: /I own this material/ }).check();
  await page.getByRole('button', { name: 'Extract questions' }).click();
  await expect(page.getByText(new RegExp(`Found ${found} possible questions`))).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/[?&]id=/);
  return new URL(page.url()).searchParams.get('id')!;
}

const card = (page: Page, n: number) => page.locator('li.glass-soft').filter({ has: page.getByText(`#${n}`, { exact: true }) });
const checkAnswer = (page: Page, n: number) => card(page, n).getByRole('checkbox', { name: 'I checked the answer is correct' }).check();

/** The saved reviewer records, read straight from IndexedDB. */
const reviewerRecords = (page: Page) => page.evaluate(() => new Promise<string>((resolve, reject) => {
  const open = indexedDB.open('aflr-rpm');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const tx = open.result.transaction(['imports', 'questions', 'reviewOverrides']);
    const all = (store: string) => new Promise<unknown[]>((res) => { const r = tx.objectStore(store).getAll(); r.onsuccess = () => res(r.result); });
    void Promise.all([all('imports'), all('questions'), all('reviewOverrides')]).then(([imports, questions, overrides]) => {
      const mine = (questions as { source: string; id: string }[]).filter((q) => q.source === 'import').sort((a, b) => a.id.localeCompare(b.id));
      open.result.close();
      resolve(JSON.stringify({ imports, questions: mine, overrides }));
    });
  };
}));

const statsCount = (page: Page) => page.evaluate(() => new Promise<Record<string, number>>((resolve) => {
  const open = indexedDB.open('aflr-rpm');
  open.onsuccess = () => {
    const r = open.result.transaction('questionStats').objectStore('questionStats').getAll();
    r.onsuccess = () => { open.result.close(); resolve(Object.fromEntries((r.result as { questionId: string; seen: number }[]).map((s) => [s.questionId, s.seen]))); };
  };
}));

const choices = (page: Page) => page.getByRole('radiogroup', { name: 'Answer choices' }).getByRole('radio');
const source = (page: Page, file: string) => page.getByTestId('reviewer-source').filter({ hasText: file });

/** Answers the current exam: one entry per question, a choice letter or null to skip. */
async function answer(page: Page, picks: (string | null)[]) {
  for (let i = 0; i < picks.length; i++) {
    await expect(page.getByText(`Question ${i + 1} of ${picks.length}`)).toBeVisible();
    if (picks[i]) await choices(page).nth('ABCDE'.indexOf(picks[i]!)).click();
    if (i < picks.length - 1) await page.getByRole('button', { name: /^Next/ }).click();
  }
  await page.getByRole('button', { name: /^Finish/ }).click();
  await page.getByRole('button', { name: 'Submit now' }).click();
  await expect(page).toHaveURL(/\/exams\/results\//);
}

test('Reviewer Import Examination uses the saved reviewer questions exactly, scores them, and changes nothing', async ({ page, context, isMobile }) => {
  test.skip(isMobile, 'the phone layout is checked in the next test');
  await openApp(page);
  await skipOnboarding(page);

  // ---- Reviewer A: 5 questions, 3 answer keys checked (verified), 2 not (review required). ----
  const idA = await importReviewer(page, 'assessment-reviewer.txt', ASSESSMENT_REVIEWER, 5);
  await page.getByRole('button', { name: 'Approve high-confidence' }).click();
  // Item 5's subject was not detected: choose it, then approve.
  await card(page, 5).getByRole('button', { name: 'Edit' }).click();
  await card(page, 5).getByLabel('Subject').selectOption({ label: 'Psychological Assessment' });
  await card(page, 5).getByRole('button', { name: 'Approve', exact: true }).click();
  for (const n of [1, 2, 3]) await checkAnswer(page, n);
  await page.getByRole('button', { name: /Save approved \(5\)/ }).click();
  await expect(page.getByText(/5 questions saved/)).toBeVisible();
  // A reviewer with saved questions offers an exam straight away.
  await expect(page.getByTestId('exam-from-reviewer')).toBeVisible();

  // ---- Reviewer B: 3 questions; item 3 has no answer in the file, so it is chosen here. ----
  const idB = await importReviewer(page, 'abnormal-reviewer.txt', ABNORMAL_REVIEWER, 3);
  await page.getByRole('button', { name: 'Approve high-confidence' }).click();
  await card(page, 3).getByRole('radio', { name: 'Choice A is correct' }).check();
  await card(page, 3).getByRole('button', { name: 'Approve', exact: true }).click();
  await checkAnswer(page, 1);
  await page.getByRole('button', { name: /Save approved \(3\)/ }).click();
  await expect(page.getByText(/3 questions saved/)).toBeVisible();

  const before = await reviewerRecords(page);
  const saved = JSON.parse(before) as { questions: { importId: string; stem: string; choices: string[]; answer: number; explanation: string; status: string }[] };
  expect(saved.questions.filter((q) => q.importId === idA)).toHaveLength(5);
  expect(saved.questions.filter((q) => q.importId === idB)).toHaveLength(3);

  // ---- 1. The new examination type is offered, in its place among the others. ----
  await page.goto('/exams');
  await expect(page.getByRole('radio', { name: /Reviewer Import Examination/ })).toBeVisible();
  const modes = await page.getByRole('radiogroup', { name: 'Examination type' }).getByRole('radio').evaluateAll((els) => els.map((e) => e.getAttribute('data-mode')));
  expect(modes.slice(0, 6)).toEqual(['mock-board', 'random', 'subject', 'topic', 'reviewer-import', 'weakness']);
  const modeCard = page.getByRole('radio', { name: /Reviewer Import Examination/ });
  await expect(modeCard).toContainText('Create a practice examination using questions from your imported reviewer materials.');
  await expect(modeCard).toContainText('New');
  await modeCard.click();

  // ---- 2 & 4. Both reviewers are listed, newest first, with accurate counts. ----
  await expect(page.getByTestId('reviewer-source')).toHaveCount(2);
  await expect(page.getByTestId('reviewer-source').first()).toContainText('abnormal-reviewer.txt');
  const a = source(page, 'assessment-reviewer.txt');
  const b = source(page, 'abnormal-reviewer.txt');
  await expect(a.locator('[data-count="saved"]')).toHaveText('5 saved');
  await expect(a.locator('[data-count="verified"]')).toHaveText('3 verified');
  await expect(a.locator('[data-count="review"]')).toHaveText('2 need review');
  await expect(b.locator('[data-count="saved"]')).toHaveText('3 saved');
  await expect(b.locator('[data-count="verified"]')).toHaveText('1 verified');
  await expect(b.locator('[data-count="review"]')).toHaveText('2 need review');
  await expect(a).toContainText(/Imported \w{3} \d{1,2}, \d{4}/);
  await expect(a).toContainText('· Assessment');

  // ---- 5. The count never exceeds what is eligible. ----
  const available = page.getByTestId('reviewer-available');
  const count = page.getByRole('spinbutton', { name: 'Questions' });
  await a.getByRole('checkbox').check();
  await expect(available).toHaveText('3 eligible questions available with verified answer keys.');
  await count.fill('10');
  await expect(count).toHaveValue('3');
  await b.getByRole('checkbox').check();
  await expect(available).toHaveText('4 eligible questions available with verified answer keys.');
  await page.getByRole('radio', { name: /Include unverified answer keys/ }).check();
  await expect(page.getByTestId('practice-warning')).toBeVisible();
  await expect(available).toHaveText('8 eligible questions available.');
  await page.getByRole('radio', { name: /Verified answer keys only/ }).check();
  await expect(page.getByTestId('practice-warning')).toBeHidden();

  // ---- 3, 6, 7, 9. A scored exam from both reviewers: the saved items, unchanged, scored by their keys. ----
  await page.getByRole('button', { name: 'As in the reviewer' }).click();
  await page.getByRole('checkbox', { name: 'All available' }).check();
  await expect(count).toHaveValue('4');
  const timed = page.getByRole('switch', { name: 'Timed' });
  await expect(timed).toHaveAttribute('aria-checked', 'true'); // timed by default
  await page.getByLabel('Time limit (minutes)').fill('10');
  await page.getByRole('button', { name: 'Start examination' }).click();
  await expect(page.getByText('Question 1 of 4')).toBeVisible();
  await expect(page.getByTestId('practice-banner')).toHaveCount(0);

  const expected = [
    { stem: 'Which type of reliability is estimated by correlating the scores', choices: ['Test-retest reliability', 'Inter-rater reliability', 'Split-half reliability', 'Content validity'], file: 'assessment-reviewer.txt' },
    { stem: 'A test that measures what it claims to measure', choices: ['Reliability', 'Validity', 'Standardization', 'Objectivity'], file: 'assessment-reviewer.txt' },
    { stem: 'Which coefficient is commonly used to estimate the internal consistency', choices: ['Phi coefficient', "Cronbach's alpha", 'Coefficient of determination', 'Point-biserial correlation of two raters'], file: 'assessment-reviewer.txt' },
    { stem: 'The classic dopamine hypothesis', choices: ['Dopamine', 'Acetylcholine', 'GABA', 'Oxytocin'], file: 'abnormal-reviewer.txt' },
  ];
  for (let i = 0; i < expected.length; i++) {
    await expect(page.getByText(`Question ${i + 1} of 4`)).toBeVisible();
    await expect(page.getByRole('heading', { level: 2 }).filter({ hasText: expected[i].stem })).toBeVisible();
    // The choices are the reviewer's, in the reviewer's order.
    await expect(choices(page)).toHaveText(expected[i].choices.map((c, k) => new RegExp(`^${'ABCD'[k]}\\s*${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)));
    await expect(page.getByTestId('item-source')).toHaveText(`${expected[i].file}, page 1`);
    await expect(page.getByTestId('item-key')).toHaveText('Answer key verified');
    if (i < expected.length - 1) await page.getByRole('button', { name: /^Next/ }).click();
  }
  await page.getByRole('button', { name: 'Previous' }).click();
  await page.getByRole('button', { name: 'Previous' }).click();
  await page.getByRole('button', { name: 'Previous' }).click();
  // Right (A), wrong (A, key B), right (B), unanswered.
  await answer(page, ['A', 'A', 'B', null]);

  const stats = page.getByTestId('reviewer-stats');
  await expect(stats.locator('[data-stat="Total"]')).toHaveText('4');
  await expect(stats.locator('[data-stat="Correct"]')).toHaveText('2');
  await expect(stats.locator('[data-stat="Incorrect"]')).toHaveText('1');
  await expect(stats.locator('[data-stat="Unanswered"]')).toHaveText('1');
  await expect(stats.locator('[data-stat="Score"]')).toHaveText('50.0%');
  await expect(stats.locator('[data-stat="Time used"]')).toContainText('of 10 min');
  await expect(page.getByTestId('result-outcome')).toHaveText(/Not yet passing/);
  // A plain percentage: no PRC subject weighting of a reviewer's mix of subjects.
  await expect(page.getByTestId('result-percent')).toHaveText(/^50%score$/i);
  const items = page.locator('ol > li article');
  await expect(items).toHaveCount(4);
  // The reviewer's own explanation, labelled as such; an item without one says so.
  await expect(items.nth(0).getByTestId('imported-explanation')).toContainText('Explanation from your reviewer');
  await expect(items.nth(0).getByTestId('imported-explanation')).toContainText('Test-retest reliability shows how stable scores are over time.');
  await expect(items.nth(2).getByTestId('imported-explanation')).toContainText('The reviewer had no explanation for this item.');
  await expect(items.nth(1)).toContainText('Your answer: A. Reliability · Answer key from the reviewer: B. Validity');
  await expect(items.nth(1)).toContainText('Source: assessment-reviewer.txt, page 1');
  await expect(items.nth(0).getByRole('link', { name: 'Ask HIMMEL for an AI explanation' })).toBeVisible();
  const scoredUrl = page.url();
  // Answered items of a scored exam count in the statistics (the blank one does not).
  expect(Object.values(await statsCount(page)).sort()).toEqual([1, 1, 1]);

  // ---- Unscored practice with unverified keys: clearly marked, never counted. ----
  await page.goto('/exams?mode=reviewer-import');
  await source(page, 'assessment-reviewer.txt').getByRole('checkbox').check();
  await source(page, 'abnormal-reviewer.txt').getByRole('checkbox').check();
  await page.getByRole('radio', { name: /Include unverified answer keys/ }).check();
  await page.getByRole('button', { name: 'As in the reviewer' }).click();
  await page.getByRole('checkbox', { name: 'All available' }).check();
  await expect(count).toHaveValue('8');
  await timed.click(); // untimed
  await expect(timed).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByLabel('Time limit (minutes)')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start examination' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Start unscored practice' }).click();
  await expect(page.getByTestId('practice-banner')).toBeVisible();
  // Item 4 of reviewer A was saved without checking its key.
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: /^Next/ }).click();
  await expect(page.getByText('Question 4 of 8')).toBeVisible();
  await expect(page.getByTestId('item-key')).toHaveText(/Answer key not verified/);
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Previous' }).click();
  // Every answer as the saved key says.
  await answer(page, ['A', 'B', 'B', 'B', 'C', 'A', 'B', 'A']);
  await expect(page.getByTestId('result-outcome')).toHaveText('Unscored practice');
  await expect(page.getByTestId('practice-note')).toContainText('4 of 8 answer keys were not verified');
  await expect(page.getByTestId('kyle-encouragement')).toHaveCount(0);
  await expect(page.getByTestId('reviewer-stats').locator('[data-stat="Score"]')).toHaveText('100.0%');
  await expect(page.getByTestId('reviewer-stats').locator('[data-stat="Time used"]')).not.toContainText('of');
  // The item whose reviewer had no answer key says so.
  await expect(page.locator('ol > li article').nth(7).getByTestId('key-note')).toContainText('The reviewer had no answer key for this item');
  // Practice changed no statistics.
  expect(Object.values(await statsCount(page)).sort()).toEqual([1, 1, 1]);

  // History marks the practice; the dashboard average ignores it.
  await page.goto('/exams');
  await expect(page.getByRole('row').filter({ hasText: 'Practice' })).toHaveCount(1);
  await page.goto('/');
  await expect(page.getByText('Recent average').locator('..')).toContainText('50%');

  // ---- 8. The saved reviewer records are exactly as they were. ----
  expect(await reviewerRecords(page)).toBe(before);

  // ---- The result survives deleting the reviewer and its questions. ----
  await page.goto(`/import?id=${idA}`);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete import' }).click();
  await page.getByRole('button', { name: 'Delete them too' }).click();
  await expect(page).toHaveURL(/\/import$/);
  await page.goto(scoredUrl);
  await expect(page.locator('ol > li article')).toHaveCount(4);
  await expect(page.locator('ol > li article').nth(0)).toContainText('Which type of reliability is estimated by correlating the scores');
  await expect(page.getByTestId('reviewer-stats').locator('[data-stat="Score"]')).toHaveText('50.0%');
  // HIMMEL cannot be asked about a question that is gone; the reviewer's text is still shown.
  await expect(page.locator('ol > li article').nth(0).getByRole('link', { name: /Ask HIMMEL/ })).toHaveCount(0);
  await page.goto('/exams?mode=reviewer-import');
  await expect(page.getByTestId('reviewer-source')).toHaveCount(1);
  await expect(page.getByTestId('reviewer-source')).toContainText('abnormal-reviewer.txt');

  // ---- 10. Works offline: an exam from the remaining reviewer is built, taken and scored. ----
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.ready).active, null, { timeout: 60_000 });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30_000 });
  await context.setOffline(true);
  await page.goto(`/exams?mode=reviewer-import&import=${idB}`);
  await expect(source(page, 'abnormal-reviewer.txt').getByRole('checkbox')).toBeChecked();
  await expect(page.getByTestId('reviewer-available')).toHaveText('1 eligible question available with verified answer keys.');
  await page.getByRole('button', { name: 'Start examination' }).click();
  await expect(page.getByRole('heading', { level: 2 }).filter({ hasText: 'The classic dopamine hypothesis' })).toBeVisible();
  await choices(page).nth(0).click();
  await page.getByRole('button', { name: /^Finish/ }).click();
  await page.getByRole('button', { name: 'Submit now' }).click();
  await expect(page.getByTestId('reviewer-stats').locator('[data-stat="Score"]')).toHaveText('100.0%');
  await context.setOffline(false);
});

test('Reviewer Import Examination setup fits a phone screen', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout');
  await openApp(page);
  await skipOnboarding(page);
  await importReviewer(page, 'assessment-reviewer.txt', ASSESSMENT_REVIEWER, 5);
  await page.getByRole('button', { name: 'Approve high-confidence' }).click();
  await checkAnswer(page, 1);
  await checkAnswer(page, 2);
  await page.getByRole('button', { name: /Save approved \(4\)/ }).click();
  await expect(page.getByText(/4 questions saved/)).toBeVisible();
  await page.getByTestId('exam-from-reviewer').click();
  await expect(page).toHaveURL(/mode=reviewer-import/);
  // Opened from the reviewer: that reviewer is already chosen.
  await expect(page.getByTestId('reviewer-source').getByRole('checkbox')).toBeChecked();
  await expect(page.getByTestId('reviewer-available')).toHaveText('2 eligible questions available with verified answer keys.');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const box = await page.getByTestId('reviewer-exam-setup').boundingBox();
  const vw = page.viewportSize()!.width;
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(vw);
  await page.getByRole('button', { name: 'Start examination' }).click();
  await expect(page.getByText('Question 1 of 2')).toBeVisible();
  await expect(page.getByTestId('item-source')).toBeVisible();
});
