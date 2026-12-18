import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/db';
import { invalidateQuestionCache } from '@/db/content';
import { attemptQuestions, createAttempt, createAttemptFromIds, submitAttempt } from './service';
import { defaultConfig } from './generator';
import type { ImportCandidate, ImportRecord, Question } from '@/types';

/** Saved imported questions, as Reviewer Import stores them, beside built-in bank items. */
function imp(id: string, importId: string, over: Partial<Question> = {}): Question {
  return {
    id, subject: 'assessment', topic: 'Reliability', subtopic: 'Reliability', objective: 'Imported from your reviewer', difficulty: 'moderate',
    stem: `Imported item ${id}`, choices: ['first', 'second', 'third', 'fourth', 'fifth'], answer: 3, explanation: `Reviewer explanation ${id}`,
    references: [`${importId}.pdf, page 2`], status: 'VERIFIED', source: 'import', importId, sourceFile: `${importId}.pdf`, page: 2,
    createdAt: '2026-12-01T00:00:00Z', ...over,
  };
}
function bank(i: number): Question {
  return { ...imp(`BANK${i}`, 'x'), source: 'bank', importId: undefined, sourceFile: undefined, status: 'VERIFIED' };
}
function rec(id: string, questionIds: string[], noKey: string[] = []): ImportRecord {
  const candidateList: ImportCandidate[] = questionIds.map((qid, i) => ({
    key: `${id}-${i}`, page: 2, stem: 's', choices: ['a', 'b'], answer: 0, answerSource: noKey.includes(qid) ? undefined : 'key', explanation: '',
    subject: 'assessment', topic: null, difficulty: 'moderate', confidence: 0.9, flags: [], fromOcr: false, decision: 'approved', answerChecked: true, questionId: qid,
  }));
  return {
    id, fileName: `${id}.pdf`, mimeType: 'application/pdf', size: 10, pages: 3, createdAt: '2026-12-01T00:00:00Z', status: 'reviewed', usedOcr: false,
    text: '', pageTexts: [], candidates: questionIds.length, approved: questionIds.length, useInKnowledge: false, candidateList,
  };
}

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.questions.bulkPut([
    ...Array.from({ length: 30 }, (_, i) => bank(i)),
    imp('A1', 'IMP-A'), imp('A2', 'IMP-A', { answer: 0 }), imp('A3', 'IMP-A', { status: 'REVIEW_REQUIRED' }), imp('A4', 'IMP-A', { status: 'REJECTED' }),
    imp('B1', 'IMP-B', { subject: 'abnormal', topic: 'Mood disorders', choices: ['yes', 'no'], answer: 1 }),
  ]);
  await db.imports.bulkPut([rec('IMP-A', ['A1', 'A2', 'A3', 'A4'], ['A3']), rec('IMP-B', ['B1'])]);
  invalidateQuestionCache();
});

const cfg = (over: Partial<ReturnType<typeof defaultConfig>> = {}) => ({ ...defaultConfig('reviewer-import'), importIds: ['IMP-A'], count: 50, ...over });

describe('Reviewer Import Examination (IndexedDB)', () => {
  it('uses only the saved verified questions of the chosen reviewer, exactly as saved', async () => {
    const before = JSON.stringify(await db.questions.toArray()) + JSON.stringify(await db.imports.toArray());
    const { attempt, warnings } = await createAttempt(cfg({ questionOrder: 'sequential' }), 3);
    expect(attempt!.questionIds).toEqual(['A1', 'A2']); // A3 unverified, A4 rejected, no bank items
    expect(attempt!.config).toMatchObject({ mode: 'reviewer-import', scored: true, count: 2, shuffleChoices: false });
    expect(warnings.join(' ')).toMatch(/Only 2 eligible/);
    // Original choice order (five choices kept), and an untouched copy of each question.
    expect(attempt!.choiceOrder).toEqual([[0, 1, 2, 3, 4], [0, 1, 2, 3, 4]]);
    expect(attempt!.snapshot).toEqual([await db.questions.get('A1'), await db.questions.get('A2')]);
    expect(attempt!.keyNotes).toEqual({});
    const after = JSON.stringify(await db.questions.toArray()) + JSON.stringify(await db.imports.toArray());
    expect(after).toBe(before);
  });

  it('combines several reviewers', async () => {
    const { attempt } = await createAttempt(cfg({ importIds: ['IMP-A', 'IMP-B'], questionOrder: 'sequential' }), 1);
    expect(attempt!.questionIds).toEqual(['A1', 'A2', 'B1']);
    expect(attempt!.choiceOrder[2]).toEqual([0, 1]);
    // Two subjects, but a plain percentage: PRC subject weights do not apply to a reviewer's mix.
    await db.attempts.update(attempt!.id, { answers: [3, null, 1] });
    const done = await submitAttempt(attempt!.id);
    expect(done.result).toMatchObject({ correct: 2, total: 3, percent: 66.67 });
    expect(done.result!.weightedAverage).toBeUndefined();
  });

  it('respects the requested count and never exceeds the eligible pool', async () => {
    const { attempt } = await createAttempt(cfg({ count: 1, questionOrder: 'sequential' }), 1);
    expect(attempt!.questionIds).toEqual(['A1']);
    const none = await createAttempt(cfg({ importIds: ['IMP-DELETED'] }), 1);
    expect(none.attempt).toBeNull();
    expect(await db.attempts.count()).toBe(1);
  });

  it('scores with the imported answer keys and updates stats for a scored exam', async () => {
    const { attempt } = await createAttempt(cfg({ questionOrder: 'sequential' }), 1);
    await db.attempts.update(attempt!.id, { answers: [3, 2] }); // A1 right (key 3), A2 wrong (key 0)
    const done = await submitAttempt(attempt!.id);
    expect(done.result).toMatchObject({ total: 2, correct: 1, answered: 2, percent: 50, passed: false });
    expect(await db.questionStats.get('A1')).toMatchObject({ seen: 1, correct: 1 });
  });

  it('unscored practice includes unverified keys, notes them, and leaves stats alone', async () => {
    const { attempt } = await createAttempt(cfg({ answerKeys: 'all', questionOrder: 'sequential' }), 1);
    expect(attempt!.questionIds).toEqual(['A1', 'A2', 'A3']);
    expect(attempt!.config.scored).toBe(false);
    expect(attempt!.keyNotes).toEqual({ A3: expect.stringMatching(/no answer key/) });
    await db.attempts.update(attempt!.id, { answers: [3, 0, 3] });
    const done = await submitAttempt(attempt!.id);
    expect(done.result).toMatchObject({ total: 3, correct: 3 });
    expect(await db.questionStats.count()).toBe(0);
  });

  it('keeps an exam and its results whole after the reviewer and its questions are deleted', async () => {
    const { attempt } = await createAttempt(cfg({ questionOrder: 'sequential' }), 1);
    await db.attempts.update(attempt!.id, { answers: [3, null] });
    await db.imports.delete('IMP-A');
    await db.questions.where('importId').equals('IMP-A').delete();
    invalidateQuestionCache();
    const done = await submitAttempt(attempt!.id);
    expect(done.result).toMatchObject({ total: 2, correct: 1, answered: 1 });
    const qs = await attemptQuestions(done);
    expect(qs.map((x) => [x.id, x.stem, x.answer, x.explanation])).toEqual([
      ['A1', 'Imported item A1', 3, 'Reviewer explanation A1'], ['A2', 'Imported item A2', 0, 'Reviewer explanation A2'],
    ]);
    // A retake of the missed item still works from the exam's own copy.
    const retake = await createAttemptFromIds(['A2'], { ...done.config, title: 'Retake' }, done);
    expect(retake!.questionIds).toEqual(['A2']);
    expect(retake!.snapshot![0].stem).toBe('Imported item A2');
    expect(retake!.config.mode).toBe('reviewer-import');
    expect(retake!.choiceOrder).toEqual([[0, 1, 2, 3, 4]]); // still the reviewer's choice order
  });
});
