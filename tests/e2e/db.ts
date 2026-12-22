import type { Page } from '@playwright/test';

/** Every row of one table, read straight from the browser's own IndexedDB (not through the app). */
export const rows = <T = Record<string, unknown>>(page: Page, table: string) => page.evaluate((name) => new Promise<unknown[]>((resolve, reject) => {
  const open = indexedDB.open('aflr-rpm');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const req = open.result.transaction(name).objectStore(name).getAll();
    req.onsuccess = () => { open.result.close(); resolve(req.result); };
    req.onerror = () => reject(req.error);
  };
}), table) as Promise<T[]>;

export interface Attempt {
  id: string; status: string; questionIds: string[]; choiceOrder: number[][]; answers: (number | null)[]; marked: boolean[]; currentIndex: number;
  config: { mode: string; title: string; scored?: boolean; count: number; timeLimitMinutes: number | null };
  result?: { correct: number; total: number; answered: number; percent: number; weightedAverage?: number; passed: boolean };
}
export interface Item { id: string; subject: string; topic: string; difficulty: string; stem: string; choices: string[]; answer: number; explanation: string; status: string; source: string }

/** The exam open in the page. */
export async function currentAttempt(page: Page): Promise<Attempt> {
  const id = new URL(page.url()).pathname.split('/').pop();
  return (await rows<Attempt>(page, 'attempts')).find((a) => a.id === id)!;
}

/**
 * Answers the open exam through the page: 'right', 'wrong' or null (left blank) per question,
 * using the answer keys in the database to know which button is which. Then submits it.
 */
export async function takeExam(page: Page, plan: (i: number) => 'right' | 'wrong' | null) {
  const attempt = await currentAttempt(page);
  const bank = new Map((await rows<Item>(page, 'questions')).map((q) => [q.id, q]));
  const total = attempt.questionIds.length;
  const choices = page.getByRole('radiogroup', { name: 'Answer choices' }).getByRole('radio');
  for (let i = 0; i < total; i++) {
    await page.getByText(new RegExp(`^Question ${i + 1} of ${total}\\b`)).waitFor();
    const key = bank.get(attempt.questionIds[i])!.answer;
    const pick = plan(i);
    if (pick) await choices.nth(attempt.choiceOrder[i].findIndex((o) => (pick === 'right') === (o === key))).click();
    if (i < total - 1) await page.getByRole('button', { name: 'Next', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await page.getByRole('button', { name: 'Submit now' }).click();
  await page.waitForURL(/\/exams\/results\//);
  return { attempt, bank };
}
