import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/db';
import { invalidateQuestionCache } from '@/db/content';
import { createAttempt, createAttemptFromIds, latestInProgress, saveProgress, submitAttempt, abandonAttempt } from './service';
import { defaultConfig } from './generator';
import type { Question } from '@/types';

function mk(i: number, over: Partial<Question> = {}): Question {
  return {
    id: `Q${i}`, subject: 'assessment', topic: 'Reliability', subtopic: '', objective: '', difficulty: 'moderate',
    stem: `Stem ${i}`, choices: ['a', 'b', 'c', 'd'], answer: i % 4, explanation: '', references: [],
    status: 'AI_GENERATED', source: 'bank', createdAt: '2026-01-01T00:00:00Z', ...over,
  };
}

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.questions.bulkPut([...Array.from({ length: 12 }, (_, i) => mk(i)), mk(99, { status: 'REVIEW_REQUIRED' })]);
  invalidateQuestionCache();
});

describe('exam service (IndexedDB)', () => {
  it('creates an attempt from eligible items only and stores it', async () => {
    const { attempt, warnings } = await createAttempt({ ...defaultConfig('random'), count: 20 }, 5);
    expect(attempt).not.toBeNull();
    expect(attempt!.questionIds).toHaveLength(12);
    expect(attempt!.questionIds).not.toContain('Q99');
    expect(attempt!.config.count).toBe(12);
    expect(warnings.join(' ')).toMatch(/Only 12 eligible/);
    expect(attempt!.choiceOrder.every((o) => o.length === 4)).toBe(true);
    expect(await db.attempts.get(attempt!.id)).toMatchObject({ status: 'in-progress' });
    expect((await latestInProgress())?.id).toBe(attempt!.id);
  });

  it('autosaves progress and scores on submit, updating per-question stats once', async () => {
    const { attempt } = await createAttempt({ ...defaultConfig('random'), count: 4, passingPercent: 50 }, 9);
    const qs = await db.questions.bulkGet(attempt!.questionIds);
    // Right, wrong, right, blank.
    const answers = [qs[0]!.answer, (qs[1]!.answer + 1) % 4, qs[2]!.answer, null];
    await saveProgress(attempt!.id, { answers, currentIndex: 3, elapsedMs: 60_000 });
    expect(await db.attempts.get(attempt!.id)).toMatchObject({ answers, currentIndex: 3, elapsedMs: 60_000 });

    const done = await submitAttempt(attempt!.id);
    expect(done.status).toBe('submitted');
    expect(done.result).toMatchObject({ correct: 2, answered: 3, total: 4, percent: 50, passed: true });
    const stats = await db.questionStats.bulkGet(attempt!.questionIds);
    expect(stats[0]).toMatchObject({ seen: 1, correct: 1, wrong: 0, lastCorrect: true });
    expect(stats[1]).toMatchObject({ seen: 1, correct: 0, wrong: 1, lastCorrect: false });
    expect(stats[3]).toBeUndefined(); // blanks are not counted as seen

    // Submitting twice must not double-count.
    await submitAttempt(attempt!.id);
    expect((await db.questionStats.get(attempt!.questionIds[0]))!.seen).toBe(1);
    // A submitted attempt can no longer be changed by a late autosave.
    await saveProgress(attempt!.id, { answers: [0, 0, 0, 0] });
    expect((await db.attempts.get(attempt!.id))!.answers).toEqual(answers);
    expect(await latestInProgress()).toBeUndefined();
    // The study log records the answered questions.
    const log = await db.studyLog.toArray();
    expect(log.reduce((n, l) => n + (l.questions ?? 0), 0)).toBe(3);
  });

  it('counts an exam once when two tabs submit it at the same moment', async () => {
    const { attempt } = await createAttempt({ ...defaultConfig('random'), count: 3 }, 9);
    await saveProgress(attempt!.id, { answers: [0, 0, 0] });
    const both = await Promise.all([submitAttempt(attempt!.id), submitAttempt(attempt!.id)]);
    expect(both.map((a) => a.status)).toEqual(['submitted', 'submitted']);
    expect((await db.questionStats.toArray()).map((s) => s.seen)).toEqual([1, 1, 1]);
    expect((await db.studyLog.toArray()).reduce((n, l) => n + (l.questions ?? 0), 0)).toBe(3);
  });

  it('retakes explicit ids in the given order and abandons cleanly', async () => {
    const a = await createAttemptFromIds(['Q3', 'missing', 'Q1'], defaultConfig('random'));
    expect(a!.questionIds).toEqual(['Q3', 'Q1']);
    await abandonAttempt(a!.id);
    expect((await db.attempts.get(a!.id))!.status).toBe('abandoned');
    expect(await createAttemptFromIds(['nope'], defaultConfig('random'))).toBeNull();
  });
});
