import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SUBJECTS } from '@/data/subjects';
import { choiceOrders, defaultConfig, mockBoardDistribution, selectQuestions, stratifiedSample } from './generator';
import { isExamEligible, isMockEligible } from '@/db/content';
import { seededRandom } from '@/lib/utils';
import type { Difficulty, ExamConfig, Question, QuestionStat, QuestionStatus, SubjectId } from '@/types';

let n = 0;
function q(over: Partial<Question> = {}): Question {
  n++;
  return {
    id: `Q${n}`,
    subject: 'assessment',
    topic: 'Reliability',
    subtopic: 's',
    objective: 'o',
    difficulty: 'moderate',
    stem: `Stem ${n}?`,
    choices: ['a', 'b', 'c', 'd'],
    answer: 0,
    explanation: 'e',
    references: [],
    status: 'AI_GENERATED',
    source: 'bank',
    createdAt: '2026-01-01T00:00:00Z',
    ...over,
  };
}

const CHECKED: Question['validation'] = { structural: true, humanReviewed: false, audit: { status: 'verified', basis: 'reference', sources: [{ title: 'Source', url: 'https://example.org' }] } };

function bank(): Question[] {
  const out: Question[] = [];
  const diffs: Difficulty[] = ['easy', 'moderate', 'difficult'];
  for (const s of SUBJECTS) {
    s.topics.forEach((t, ti) => {
      for (let i = 0; i < 12; i++) out.push(q({ subject: s.id, topic: t.name, difficulty: diffs[(i + ti) % 3], validation: CHECKED }));
    });
  }
  return out;
}

const cfg = (over: Partial<ExamConfig>): ExamConfig => ({ ...defaultConfig('random'), ...over });

describe('mockBoardDistribution', () => {
  it('splits 200 items 40/40/40/80 like the PRC weights', () => {
    expect(mockBoardDistribution(200)).toEqual({ developmental: 40, abnormal: 40, industrial: 40, assessment: 80 });
  });
  it('always sums to the requested total', () => {
    for (const total of [1, 3, 7, 13, 50, 99, 101]) {
      const d = mockBoardDistribution(total);
      expect(Object.values(d).reduce((a, b) => a + b, 0)).toBe(total);
    }
  });
});

describe('stratifiedSample', () => {
  it('samples topics in proportion to the pool and never repeats an item', () => {
    const pool = [
      ...Array.from({ length: 60 }, () => q({ topic: 'A' })),
      ...Array.from({ length: 30 }, () => q({ topic: 'B' })),
      ...Array.from({ length: 10 }, () => q({ topic: 'C' })),
    ];
    const s = stratifiedSample(pool, 20, seededRandom(1));
    expect(s).toHaveLength(20);
    expect(new Set(s.map((x) => x.id)).size).toBe(20);
    const count = (t: string) => s.filter((x) => x.topic === t).length;
    expect(count('A')).toBe(12);
    expect(count('B')).toBe(6);
    expect(count('C')).toBe(2);
  });
  it('returns the whole pool (shuffled) when asked for more than it has', () => {
    const pool = [q(), q(), q()];
    expect(stratifiedSample(pool, 10, seededRandom(2)).map((x) => x.id).sort()).toEqual(pool.map((x) => x.id).sort());
  });
});

describe('selectQuestions', () => {
  const questions = bank();

  it('is deterministic for a given seed', () => {
    const a = selectQuestions(questions, cfg({ count: 30 }), new Map(), 42);
    const b = selectQuestions(questions, cfg({ count: 30 }), new Map(), 42);
    const c = selectQuestions(questions, cfg({ count: 30 }), new Map(), 43);
    expect(a.ids).toEqual(b.ids);
    expect(a.ids).not.toEqual(c.ids);
  });

  it('only uses exam-ready bank items and leaves out unreviewed or rejected ones', () => {
    const statuses: QuestionStatus[] = ['REVIEW_REQUIRED', 'DRAFT', 'REJECTED'];
    const extra = statuses.map((status) => q({ status, id: `X-${status}` }));
    const r = selectQuestions([...questions, ...extra], cfg({ count: 10_000 }), new Map(), 1);
    expect(r.ids).toHaveLength(questions.length);
    for (const s of statuses) expect(r.ids).not.toContain(`X-${s}`);
  });

  it('includes unreviewed imported questions only when the examinee opts in', () => {
    const imp = q({ id: 'IMP', source: 'import', status: 'REVIEW_REQUIRED' });
    const off = selectQuestions([imp, ...questions], cfg({ count: 10_000 }), new Map(), 1);
    const on = selectQuestions([imp, ...questions], cfg({ count: 10_000, includeImported: true }), new Map(), 1);
    expect(off.ids).not.toContain('IMP');
    expect(on.ids).toContain('IMP');
  });

  it('respects subject, topic and difficulty filters', () => {
    const r = selectQuestions(questions, cfg({ count: 10_000, subjects: ['abnormal'], difficulties: ['difficult'] }), new Map(), 1);
    const picked = questions.filter((x) => r.ids.includes(x.id));
    expect(picked.length).toBeGreaterThan(0);
    expect(picked.every((x) => x.subject === 'abnormal' && x.difficulty === 'difficult')).toBe(true);
    const topic = SUBJECTS[0].topics[2].name;
    const t = selectQuestions(questions, cfg({ count: 10_000, topics: [topic] }), new Map(), 1);
    expect(questions.filter((x) => t.ids.includes(x.id)).every((x) => x.topic === topic)).toBe(true);
  });

  it('mock board keeps PRC weights and puts subjects in board order', () => {
    const r = selectQuestions(questions, defaultConfig('mock-board'), new Map(), 7);
    expect(r.ids).toHaveLength(200);
    expect(r.warnings).toEqual([]);
    const subj = r.ids.map((id) => questions.find((x) => x.id === id)!.subject);
    const counts = subj.reduce<Record<string, number>>((m, s) => ({ ...m, [s]: (m[s] ?? 0) + 1 }), {});
    expect(counts).toEqual({ developmental: 40, abnormal: 40, industrial: 40, assessment: 80 });
    const order = SUBJECTS.map((s) => s.id);
    for (let i = 1; i < subj.length; i++) expect(order.indexOf(subj[i])).toBeGreaterThanOrEqual(order.indexOf(subj[i - 1]));
  });

  it('mock board leaves out items without a reference check, other modes keep them', () => {
    const unchecked = questions.map((x, i) => (i % 3 ? x : { ...x, validation: { structural: true, humanReviewed: false, audit: { status: 'unverified' as const } } }));
    const ids = new Set(unchecked.filter((x) => x.validation?.audit?.status === 'unverified').map((x) => x.id));
    expect(selectQuestions(unchecked, defaultConfig('mock-board'), new Map(), 7).ids.some((id) => ids.has(id))).toBe(false);
    expect(selectQuestions(unchecked, cfg({ count: 10_000 }), new Map(), 7).ids.some((id) => ids.has(id))).toBe(true);
  });

  it('custom distribution warns when a subject has too few items', () => {
    const r = selectQuestions(questions, cfg({ mode: 'custom', count: 10, distribution: { industrial: 5, assessment: 10_000 } as Partial<Record<SubjectId, number>> }), new Map(), 3);
    expect(r.warnings.some((w) => /only \d+ eligible questions for the 10000 requested/.test(w))).toBe(true);
  });

  it('sequential mode serves unseen items first, in blueprint order', () => {
    const pool = questions.filter((x) => x.subject === 'developmental');
    const first = pool.filter((x) => x.topic === SUBJECTS[0].topics[0].name);
    const stats = new Map<string, QuestionStat>([[first[0].id, stat(first[0], 1, 1)]]);
    const r = selectQuestions(questions, cfg({ mode: 'sequential', count: 5, subjects: ['developmental'] }), stats, 1);
    expect(r.ids).not.toContain(first[0].id);
    expect(r.ids.every((id) => first.some((x) => x.id === id))).toBe(true);
  });

  it('weakness mode prioritises missed items and says when there is no history', () => {
    const cold = selectQuestions(questions, cfg({ mode: 'weakness', count: 10 }), new Map(), 1);
    expect(cold.warnings.join(' ')).toMatch(/No exam history yet/);
    const missed = questions.slice(0, 6);
    const stats = new Map(missed.map((x) => [x.id, stat(x, 2, 0)]));
    const r = selectQuestions(questions, cfg({ mode: 'weakness', count: 6 }), stats, 1);
    expect(new Set(r.ids)).toEqual(new Set(missed.map((x) => x.id)));
    expect(r.warnings).toEqual([]);
  });

  it('difficult mode uses difficult items plus ones the examinee keeps missing', () => {
    const easyMissed = questions.find((x) => x.difficulty === 'easy')!;
    const stats = new Map([[easyMissed.id, stat(easyMissed, 3, 0)]]);
    const r = selectQuestions(questions, cfg({ mode: 'difficult', count: 10_000 }), stats, 1);
    const picked = questions.filter((x) => r.ids.includes(x.id));
    expect(r.ids).toContain(easyMissed.id);
    expect(picked.filter((x) => x.id !== easyMissed.id).every((x) => x.difficulty === 'difficult')).toBe(true);
  });

  it('reports when nothing matches', () => {
    const r = selectQuestions([], cfg({ count: 5 }), new Map(), 1);
    expect(r.ids).toEqual([]);
    expect(r.warnings).toContain('No eligible questions match these settings.');
  });
});

describe('isMockEligible', () => {
  const audit = (status: NonNullable<NonNullable<Question['validation']>['audit']>['status']) => ({ structural: true, humanReviewed: false, audit: { status } });
  it('needs a verified reference check or a human verification', () => {
    expect(isMockEligible(q({ validation: CHECKED }))).toBe(true);
    expect(isMockEligible(q({ status: 'VERIFIED' }))).toBe(true);
    expect(isMockEligible(q())).toBe(false);
    for (const s of ['unverified', 'academic-review', 'needs-revision', 'duplicate', 'outdated'] as const) expect(isMockEligible(q({ validation: audit(s) }))).toBe(false);
  });
  it('keeps out rejected, flagged and imported items even when a reference is recorded', () => {
    expect(isMockEligible(q({ validation: CHECKED, status: 'REJECTED' }))).toBe(false);
    expect(isMockEligible(q({ validation: CHECKED, status: 'REVIEW_REQUIRED' }))).toBe(false);
    expect(isMockEligible(q({ validation: CHECKED, source: 'import' }))).toBe(false);
  });
  it('does not change what practice exams accept', () => {
    expect(isExamEligible(q(), false)).toBe(true);
    expect(isExamEligible(q({ status: 'REVIEW_REQUIRED' }), true)).toBe(false);
  });
});

describe('choiceOrders', () => {
  it('keeps the original order when shuffling is off and permutes it when on', () => {
    const qs = Array.from({ length: 30 }, () => q());
    expect(choiceOrders(qs, false, 1).every((o) => o.join() === '0,1,2,3')).toBe(true);
    const shuffled = choiceOrders(qs, true, 1);
    expect(shuffled.every((o) => [...o].sort().join() === '0,1,2,3')).toBe(true);
    expect(shuffled.some((o) => o.join() !== '0,1,2,3')).toBe(true);
    expect(choiceOrders(qs, true, 1)).toEqual(shuffled);
  });
});

describe('the built question bank', () => {
  const file = 'public/data/questions.json';
  it.skipIf(!existsSync(file))('can fill a 200-item mock board with exam-ready items only', () => {
    const all = JSON.parse(readFileSync(file, 'utf8')) as Question[];
    expect(all).toHaveLength(1500);
    const r = selectQuestions(all, defaultConfig('mock-board'), new Map(), 11);
    expect(r.ids).toHaveLength(200);
    expect(r.warnings).toEqual([]);
    const byId = new Map(all.map((x) => [x.id, x]));
    expect(r.ids.every((id) => ['AI_GENERATED', 'VERIFIED'].includes(byId.get(id)!.status))).toBe(true);
    expect(r.ids.every((id) => isMockEligible(byId.get(id)!))).toBe(true);
  });
  it.skipIf(!existsSync(file))('names a source or a calculation for every verified answer', () => {
    const all = JSON.parse(readFileSync(file, 'utf8')) as Question[];
    const verified = all.filter((x) => x.validation?.audit?.status === 'verified');
    expect(verified.length).toBeGreaterThan(0);
    for (const x of verified) {
      const a = x.validation!.audit!;
      expect(a.basis === 'computed' ? /^Calculation: /.test(a.note ?? '') : !!a.sources?.length && a.sources.every((s) => s.title && /^https?:/.test(s.url ?? '')), x.id).toBe(true);
    }
  });
});

function stat(x: Question, seen: number, correct: number): QuestionStat {
  return { questionId: x.id, subject: x.subject, topic: x.topic, seen, correct, wrong: seen - correct, lastCorrect: correct === seen, lastAnsweredAt: '2026-01-01T00:00:00Z' };
}
