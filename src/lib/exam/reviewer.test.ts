import { describe, expect, it } from 'vitest';
import { answerKeyNote, answerKeyNotes, checkReviewerConfig, eligiblePool, isIntact, keyStatus, listReviewerSources, pickReviewerQuestions, reviewerOrder } from './reviewer';
import { defaultConfig } from './generator';
import type { ImportCandidate, ImportRecord, Question } from '@/types';

function q(id: string, over: Partial<Question> = {}): Question {
  return {
    id, subject: 'assessment', topic: 'Reliability', subtopic: '', objective: 'Imported from your reviewer', difficulty: 'moderate',
    stem: `Item ${id}`, choices: ['one', 'two', 'three', 'four'], answer: 1, explanation: 'Because.', references: ['file.pdf, page 1'],
    status: 'VERIFIED', source: 'import', importId: 'IMPORT-A', sourceFile: 'file.pdf', page: 1, createdAt: '2026-12-01T00:00:00Z', ...over,
  };
}
function rec(id: string, over: Partial<ImportRecord> = {}): ImportRecord {
  return {
    id, fileName: `${id}.pdf`, mimeType: 'application/pdf', size: 1, pages: 1, createdAt: '2026-12-01T00:00:00Z', status: 'reviewed', usedOcr: false,
    text: '', pageTexts: [], candidates: 0, approved: 0, useInKnowledge: false, ...over,
  };
}
function cand(key: string, questionId: string, over: Partial<ImportCandidate> = {}): ImportCandidate {
  return {
    key, page: 1, stem: 'x', choices: ['a', 'b'], answer: 0, answerSource: 'inline', explanation: '', subject: 'assessment', topic: null,
    difficulty: 'moderate', confidence: 0.9, flags: [], fromOcr: false, decision: 'approved', answerChecked: true, questionId, ...over,
  };
}

describe('answer-key status of imported questions', () => {
  it('verified, needs review, and excluded', () => {
    expect(keyStatus(q('1'))).toBe('verified');
    expect(keyStatus(q('2', { status: 'REVIEW_REQUIRED' }))).toBe('review');
    expect(keyStatus(q('3', { status: 'REJECTED' }))).toBe('excluded');
    expect(keyStatus(q('4', { status: 'DRAFT' }))).toBe('excluded');
  });
  it('excludes damaged records instead of guessing', () => {
    expect(isIntact(q('1'))).toBe(true);
    expect(isIntact(q('1', { stem: '  ' }))).toBe(false);
    expect(isIntact(q('1', { choices: ['only one'] }))).toBe(false);
    expect(isIntact(q('1', { choices: ['a', ''] }))).toBe(false);
    expect(isIntact(q('1', { answer: 4 }))).toBe(false);
    expect(isIntact(q('1', { answer: -1 }))).toBe(false);
    expect(isIntact(q('1', { answer: 1.5 }))).toBe(false);
    expect(isIntact(q('1', { subject: 'nonsense' as never }))).toBe(false);
    expect(isIntact(null)).toBe(false);
    expect(keyStatus(q('1', { answer: 9 }))).toBe('excluded');
  });
});

describe('listReviewerSources', () => {
  const imports = [rec('IMPORT-A', { createdAt: '2026-12-01T00:00:00Z' }), rec('IMPORT-B', { createdAt: '2026-12-05T00:00:00Z', fileName: '' }), rec('IMPORT-EMPTY')];
  const questions = [
    q('a1'), q('a2', { status: 'REVIEW_REQUIRED' }), q('a3', { status: 'REJECTED' }), q('a4', { topic: 'Validity' }),
    q('b1', { importId: 'IMPORT-B', subject: 'abnormal', topic: 'Mood disorders' }),
    q('gone', { importId: 'IMPORT-DELETED' }),
    q('bank', { source: 'bank', importId: undefined }),
  ];
  const list = listReviewerSources([...imports, null, 42, { nope: true }], questions);

  it('counts saved, verified and needs-review questions per reviewer', () => {
    const a = list.sources.find((s) => s.importId === 'IMPORT-A')!;
    expect(a).toMatchObject({ fileName: 'IMPORT-A.pdf', saved: 4, verified: 2, needsReview: 1, excluded: 1, subjects: ['assessment'] });
    expect(a.topics).toEqual([{ subject: 'assessment', topic: 'Reliability', count: 2 }, { subject: 'assessment', topic: 'Validity', count: 1 }]);
  });
  it('lists newest first, names untitled files, skips damaged and empty records', () => {
    expect(list.sources.map((s) => s.importId)).toEqual(['IMPORT-B', 'IMPORT-A']);
    expect(list.sources[0].fileName).toBe('Untitled reviewer');
    expect(list.emptyImports).toBe(1);
    expect(list.orphanQuestions).toBe(1);
  });
  it('never treats bank questions as a reviewer', () => {
    expect(list.sources.flatMap((s) => s.topics).reduce((n, t) => n + t.count, 0)).toBe(4);
  });
});

describe('eligiblePool', () => {
  const questions = [
    q('a1'), q('a2', { status: 'REVIEW_REQUIRED' }), q('a3', { status: 'REJECTED' }), q('a4', { topic: 'Validity' }),
    q('b1', { importId: 'IMPORT-B', subject: 'abnormal', topic: 'Mood disorders' }),
    q('bank', { source: 'bank', importId: undefined }), q('ai', { source: 'ai', importId: undefined }),
  ];
  const ids = (xs: Question[]) => xs.map((x) => x.id).sort();
  it('scored: verified keys from the chosen reviewers only', () => {
    expect(ids(eligiblePool(questions, { importIds: ['IMPORT-A'], answerKeys: 'verified' }))).toEqual(['a1', 'a4']);
    expect(ids(eligiblePool(questions, { importIds: ['IMPORT-A', 'IMPORT-B'], answerKeys: 'verified' }))).toEqual(['a1', 'a4', 'b1']);
  });
  it('unscored practice adds the unverified keys, never rejected ones', () => {
    expect(ids(eligiblePool(questions, { importIds: ['IMPORT-A'], answerKeys: 'all' }))).toEqual(['a1', 'a2', 'a4']);
  });
  it('filters by subject and topic', () => {
    const both = ['IMPORT-A', 'IMPORT-B'];
    expect(ids(eligiblePool(questions, { importIds: both, answerKeys: 'all', subjects: ['abnormal'] }))).toEqual(['b1']);
    expect(ids(eligiblePool(questions, { importIds: both, answerKeys: 'all', topics: ['assessment::Validity'] }))).toEqual(['a4']);
  });
  it('nothing chosen → nothing eligible', () => {
    expect(eligiblePool(questions, { importIds: [], answerKeys: 'all' })).toEqual([]);
  });
});

describe('order and count', () => {
  const imports = [
    rec('IMPORT-A', { candidateList: [cand('k1', 'a3'), cand('k2', 'a1'), cand('k3', 'a2')] }),
    rec('IMPORT-B', { candidateList: [cand('k1', 'b2'), cand('k2', 'b1')] }),
  ];
  const pool = [q('a1'), q('a2'), q('a3'), q('b1', { importId: 'IMPORT-B' }), q('b2', { importId: 'IMPORT-B' })];
  it('sequential follows the chosen reviewers, then each file’s own order', () => {
    expect(reviewerOrder(pool, imports, ['IMPORT-B', 'IMPORT-A']).map((x) => x.id)).toEqual(['b2', 'b1', 'a3', 'a1', 'a2']);
    expect(reviewerOrder(pool, imports, ['IMPORT-A', 'IMPORT-B']).map((x) => x.id)).toEqual(['a3', 'a1', 'a2', 'b2', 'b1']);
  });
  it('never picks more than the pool, and random picks are distinct', () => {
    const ordered = reviewerOrder(pool, imports, ['IMPORT-A', 'IMPORT-B']);
    expect(pickReviewerQuestions(ordered, 3, 'sequential', 1).map((x) => x.id)).toEqual(['a3', 'a1', 'a2']);
    expect(pickReviewerQuestions(ordered, 50, 'sequential', 1)).toHaveLength(5);
    const r = pickReviewerQuestions(ordered, 50, 'random', 7);
    expect(r).toHaveLength(5);
    expect(new Set(r.map((x) => x.id)).size).toBe(5);
    expect(pickReviewerQuestions(ordered, 0, 'random', 7)).toEqual([]);
  });
});

describe('answer-key notes from the import record', () => {
  it('notes an answer chosen while importing or flagged by the parser', () => {
    expect(answerKeyNote(undefined)).toBeUndefined();
    expect(answerKeyNote(cand('k', 'x'))).toBeUndefined();
    expect(answerKeyNote(cand('k', 'x', { answerSource: undefined }))).toMatch(/no answer key/);
    expect(answerKeyNote(cand('k', 'x', { flags: ['The answer letter does not match any choice.'] }))).toMatch(/flagged while importing/);
    const notes = answerKeyNotes([q('a1'), q('a2')], [rec('IMPORT-A', { candidateList: [cand('k1', 'a1', { answerSource: undefined }), cand('k2', 'a2')] })]);
    expect(Object.keys(notes)).toEqual(['a1']);
  });
});

describe('checkReviewerConfig', () => {
  const base = { ...defaultConfig('reviewer-import'), importIds: ['IMPORT-A'], count: 10 };
  it('requires a reviewer, eligible questions, and a count within what is available', () => {
    expect(checkReviewerConfig({ ...base, importIds: [] }, 10)).toMatch(/Choose at least one/);
    expect(checkReviewerConfig(base, 0)).toMatch(/verified answer key/);
    expect(checkReviewerConfig({ ...base, answerKeys: 'all' }, 0)).toMatch(/no usable saved questions/);
    expect(checkReviewerConfig({ ...base, count: 11 }, 10)).toMatch(/Only 10/);
    expect(checkReviewerConfig({ ...base, count: 0 }, 10)).toMatch(/at least one question/);
    expect(checkReviewerConfig(base, 10)).toBeNull();
  });
  it('defaults: scored, verified keys, original choice order', () => {
    expect(defaultConfig('reviewer-import')).toMatchObject({ mode: 'reviewer-import', answerKeys: 'verified', scored: true, shuffleChoices: false, questionOrder: 'random' });
  });
});
