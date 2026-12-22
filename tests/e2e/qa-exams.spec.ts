import type { Page } from '@playwright/test';
import { currentAttempt, rows, takeExam, type Attempt, type Item } from './db';
import { expect, test } from './fixtures';
import { openApp, skipOnboarding } from './helpers';

/** Exams end to end: every mode, scoring checked against the database, history, retakes, two tabs, failed saves. */

test.skip(({ isMobile }) => isMobile, 'covered on desktop; phone layouts are in layout-audit');
test.describe.configure({ timeout: 240_000 });

async function start(page: Page) { await openApp(page); await skipOnboarding(page); }

async function begin(page: Page, mode: RegExp, count: number, setup?: () => Promise<void>) {
  await page.goto('/exams');
  await page.getByRole('radio', { name: mode }).click();
  await setup?.();
  await page.getByRole('spinbutton', { name: 'Questions' }).fill(String(count));
  await page.getByRole('button', { name: 'Start examination' }).click();
  await page.waitForURL(/\/exams\/take\//);
}

const stat = (page: Page, label: string) => page.locator('.glass').filter({ has: page.getByText(label, { exact: true }) }).last();

test('every exam mode builds the right questions, scores them by their keys and keeps the result', async ({ page }) => {
  await start(page);
  const bank = new Map((await rows<Item>(page, 'questions')).map((q) => [q.id, q]));
  const check = async (n: number, right: number, about: (qs: Item[]) => void) => {
    const { attempt } = await takeExam(page, (i) => (i < right ? 'right' : i === n - 1 ? null : 'wrong'));
    const qs = attempt.questionIds.map((id) => bank.get(id)!);
    expect(qs).toHaveLength(n);
    expect(new Set(attempt.questionIds).size, 'no question twice').toBe(n);
    about(qs);
    await expect(page.getByText(`${right} of ${n} correct · ${n - 1} answered`)).toBeVisible();
    const saved = (await rows<Attempt>(page, 'attempts')).find((a) => a.id === attempt.id)!;
    expect(saved.status).toBe('submitted');
    expect(saved.result).toMatchObject({ correct: right, total: n, answered: n - 1 });
    return saved;
  };

  await test.step('random', async () => { await begin(page, /Random Examination/, 6); await check(6, 3, () => {}); });
  await test.step('subject', async () => {
    await begin(page, /^Subject Examination/, 5, async () => { await page.getByRole('group', { name: 'Subject', exact: true }).getByRole('button', { name: 'Developmental' }).click(); });
    await check(5, 4, (qs) => expect(new Set(qs.map((q) => q.subject))).toEqual(new Set(['developmental'])));
  });
  await test.step('topic', async () => {
    let topic = '';
    await begin(page, /Topic Examination/, 5, async () => {
      const box = page.getByRole('group', { name: /^Topics/ }).locator('label').first();
      topic = (await box.locator('span').first().innerText()).split(' ·')[0].trim();
      await box.getByRole('checkbox').check();
    });
    await check(5, 2, (qs) => expect(new Set(qs.map((q) => q.topic))).toEqual(new Set([topic])));
  });
  await test.step('sequential', async () => { await begin(page, /Sequential Examination/, 4); await check(4, 4 - 1, () => {}); });
  await test.step('difficult', async () => { await begin(page, /Difficult Questions/, 5); await check(5, 1, (qs) => expect(qs.some((q) => q.difficulty === 'difficult')).toBe(true)); });
  await test.step('custom, with a subject distribution', async () => {
    await page.goto('/exams');
    await page.getByRole('radio', { name: /Custom Examination/ }).click();
    const dist = page.getByRole('group', { name: 'Subject distribution (optional)' }).getByRole('spinbutton');
    await dist.nth(0).fill('2'); await dist.nth(1).fill('3');
    await page.getByRole('button', { name: 'Start examination' }).click();
    await page.waitForURL(/\/exams\/take\//);
    await check(5, 3, (qs) => expect(Object.values(Object.groupBy(qs, (q) => q.subject)).map((g) => g!.length).sort()).toEqual([2, 3]));
  });
  await test.step('weakness: brings back missed questions', async () => {
    const missed = new Set((await rows<{ questionId: string; lastCorrect: boolean }>(page, 'questionStats')).filter((s) => !s.lastCorrect).map((s) => s.questionId));
    expect(missed.size).toBeGreaterThan(5);
    await begin(page, /Weakness-Based Examination/, 6);
    await check(6, 5, (qs) => expect(qs.filter((q) => missed.has(q.id)).length).toBeGreaterThanOrEqual(5));
  });
  await test.step('mock board: PRC weights, scored on the weighted average', async () => {
    await begin(page, /Full Mock Board/, 10);
    const saved = await check(10, 8, (qs) => expect(Object.values(Object.groupBy(qs, (q) => q.subject)).map((g) => g!.length).sort()).toEqual([2, 2, 2, 4]));
    await expect(page.getByTestId('result-percent')).toContainText('weighted avg');
    await expect(page.getByTestId('result-percent')).toContainText(`${Math.floor(saved.result!.weightedAverage!)}`);
  });

  await test.step('all of them are in the history', async () => {
    await page.goto('/exams');
    await expect(page.locator('table tbody tr')).toHaveCount(8);
  });
});

test('the dashboard and analytics show what the database holds after real exams', async ({ page }) => {
  await start(page);
  await expect(stat(page, 'Recent average')).toContainText('—');
  await begin(page, /Random Examination/, 8); await takeExam(page, (i) => (i < 6 ? 'right' : 'wrong'));
  await begin(page, /Random Examination/, 5); await takeExam(page, (i) => (i < 2 ? 'right' : i < 4 ? 'wrong' : null));

  // Recomputed here from the raw records, by the rules the app states.
  const bank = new Map((await rows<Item>(page, 'questions')).map((q) => [q.id, q]));
  const attempts = await rows<Attempt>(page, 'attempts');
  const per: Record<string, { right: number; n: number }> = {};
  const scores = attempts.map((a) => {
    let right = 0;
    a.questionIds.forEach((id, i) => {
      if (a.answers[i] == null) return; // a blank lowers the exam's score but is not an answered question
      const q = bank.get(id)!; const ok = a.answers[i] === q.answer;
      per[q.subject] ??= { right: 0, n: 0 }; per[q.subject].n++; if (ok) { right++; per[q.subject].right++; }
    });
    return (right / a.questionIds.length) * 100;
  });
  expect(scores.sort()).toEqual([40, 75]);

  await page.goto('/');
  await expect(stat(page, "Today's questions")).toContainText('12/40');
  await expect(stat(page, 'Recent average')).toContainText('58%');
  await expect(stat(page, 'Recent average')).toContainText('2 exams taken');
  await expect(stat(page, 'Study streak')).toContainText('1 day');
  const names: Record<string, string> = { developmental: 'Developmental Psychology', abnormal: 'Abnormal Psychology', assessment: 'Psychological Assessment' };
  for (const [subject, s] of Object.entries(per)) {
    const link = page.locator(`main a[href="/subjects/${subject}"]`).first();
    if (names[subject]) await expect(link).toContainText(names[subject]);
    await expect(link).toContainText(`Accuracy ${Math.round((s.right / s.n) * 100)}%`);
  }
  await expect(page.locator('main a[href^="/exams/results/"]')).toHaveCount(2);

  await page.goto('/analytics');
  await expect(stat(page, 'Exams taken')).toContainText('2');
  await expect(stat(page, 'Exams taken')).toContainText('Best: 75%');
  await expect(stat(page, 'Questions answered')).toContainText('Questions answered12');
});

test('previous, next, marking and a whole-exam retake', async ({ page }) => {
  await start(page);
  await begin(page, /Random Examination/, 4);
  const choices = page.getByRole('radiogroup', { name: 'Answer choices' }).getByRole('radio');
  await choices.nth(2).click();
  await page.getByRole('button', { name: 'Mark for review' }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText(/^Question 2 of 4/)).toBeVisible();
  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(page.getByText(/^Question 1 of 4/)).toBeVisible();
  await expect(choices.nth(2)).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('button', { name: 'Marked', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Submit examination?' });
  await expect(dialog).toContainText('3 unanswered');
  await expect(dialog).toContainText('1 marked for review');
  await dialog.getByRole('button', { name: 'Keep answering' }).click();
  await expect(dialog).toBeHidden();
  const first = (await takeExam(page, () => 'wrong')).attempt;

  await page.getByRole('button', { name: 'Retake exam' }).click();
  await page.waitForURL(/\/exams\/take\//);
  const again = await currentAttempt(page);
  expect(again.id).not.toBe(first.id);
  expect(again.questionIds).toEqual(first.questionIds);
  expect(again.config).toMatchObject({ mode: 'random', timeLimitMinutes: first.config.timeLimitMinutes });
  expect(again.answers).toEqual([null, null, null, null]);
  await takeExam(page, () => 'right');
  await expect(page.getByTestId('result-percent')).toContainText('100%');
  expect((await rows<Attempt>(page, 'attempts')).filter((a) => a.status === 'submitted'), 'the first result is kept').toHaveLength(2);
});

test('one exam open in two tabs is counted once', async ({ page, context }) => {
  await start(page);
  await begin(page, /Random Examination/, 4);
  const other = await context.newPage();
  await other.addInitScript(() => { (window as unknown as { __aflrLaunchMinMs: number }).__aflrLaunchMinMs = 0; });
  await other.goto(page.url());
  await other.getByText(/^Question 1 of 4/).waitFor();
  for (const p of [page, other]) {
    for (let i = 0; i < 4; i++) {
      await p.getByRole('radiogroup', { name: 'Answer choices' }).getByRole('radio').first().click();
      if (i < 3) await p.getByRole('button', { name: 'Next', exact: true }).click();
    }
    await p.getByRole('button', { name: 'Submit', exact: true }).click();
  }
  await Promise.all([page, other].map((p) => p.getByRole('button', { name: 'Submit now' }).click()));
  for (const p of [page, other]) await p.waitForURL(/\/exams\/results\//);
  const seen = await rows<{ seen: number }>(page, 'questionStats');
  expect(seen.map((s) => s.seen)).toEqual([1, 1, 1, 1]);
  await expect.poll(async () => (await rows<{ kind: string; questions?: number }>(page, 'studyLog')).filter((l) => l.kind === 'exam').reduce((n, l) => n + (l.questions ?? 0), 0)).toBe(4);
});

test('when an answer cannot be saved the examinee is told, and submitting still scores every answer', async ({ page }) => {
  await start(page);
  await begin(page, /Random Examination/, 3);
  // The device refuses writes to the exam (as a full disk does) until storage is freed.
  await page.evaluate(() => {
    const w = window as unknown as { __put?: typeof IDBObjectStore.prototype.put };
    w.__put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...a: Parameters<typeof IDBObjectStore.prototype.put>) {
      if (this.name === 'attempts') throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      return w.__put!.apply(this, a);
    } as typeof IDBObjectStore.prototype.put;
  });
  const attempt = await currentAttempt(page);
  const bank = new Map((await rows<Item>(page, 'questions')).map((q) => [q.id, q]));
  const choices = page.getByRole('radiogroup', { name: 'Answer choices' }).getByRole('radio');
  for (let i = 0; i < 3; i++) {
    await choices.nth(attempt.choiceOrder[i].indexOf(bank.get(attempt.questionIds[i])!.answer)).click();
    if (i === 0) await expect(page.getByTestId('toast').filter({ hasText: 'could not be saved' })).toBeVisible();
    if (i < 2) await page.getByRole('button', { name: 'Next', exact: true }).click();
  }
  expect((await currentAttempt(page)).answers, 'nothing was written').toEqual([null, null, null]);
  await page.evaluate(() => { IDBObjectStore.prototype.put = (window as unknown as { __put: typeof IDBObjectStore.prototype.put }).__put; });
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await page.getByRole('button', { name: 'Submit now' }).click();
  await page.waitForURL(/\/exams\/results\//);
  await expect(page.getByTestId('result-percent')).toContainText('100%');
});

test('the question count can be cleared and typed again', async ({ page }) => {
  await start(page);
  await page.goto('/exams');
  await page.getByRole('radio', { name: /Random Examination/ }).click();
  const box = page.getByRole('spinbutton', { name: 'Questions' });
  await box.click();
  await page.keyboard.press('End');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Backspace');
  await page.keyboard.type('20');
  await expect(box).toHaveValue('20');
  await box.fill('');
  await box.blur();
  await expect(box, 'an empty box keeps the last number').toHaveValue('20');
  await box.fill('9999');
  await expect(box).toHaveValue('500');
});

test('the question bank: 1,500 complete, unique items with honest labels, counted from the database', async ({ page }) => {
  await start(page);
  const bank = (await rows<Item>(page, 'questions')).filter((q) => q.source === 'bank');
  expect(bank).toHaveLength(1500);
  expect(new Set(bank.map((q) => q.id)).size).toBe(1500);
  expect(new Set(bank.map((q) => q.stem.trim().toLowerCase())).size, 'no question appears twice').toBe(1500);
  expect(Object.fromEntries(Object.entries(Object.groupBy(bank, (q) => q.subject)).map(([k, v]) => [k, v!.length]))).toEqual({ developmental: 300, abnormal: 300, industrial: 300, assessment: 600 });
  for (const q of bank) {
    expect(q.choices, q.id).toHaveLength(4);
    expect(new Set(q.choices.map((c) => c.trim().toLowerCase())).size, `${q.id}: four different choices`).toBe(4);
    expect(q.answer, q.id).toBeGreaterThanOrEqual(0); expect(q.answer, q.id).toBeLessThan(4);
    expect(q.explanation.trim().length, q.id).toBeGreaterThan(20);
    expect(['easy', 'moderate', 'difficult'], q.id).toContain(q.difficulty);
    expect(q.status, `${q.id}: nobody has verified it by hand, so it must not say so`).not.toBe('VERIFIED');
  }
  test.info().annotations.push({ type: 'bank', description: JSON.stringify(Object.fromEntries(Object.entries(Object.groupBy(bank, (q) => q.status)).map(([k, v]) => [k, v!.length]))) });
});
