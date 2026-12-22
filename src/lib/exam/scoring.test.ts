import { describe, expect, it } from 'vitest';
import { headlineScore, scoreAttempt, scoreText } from './scoring';
import { defaultConfig } from './generator';
import type { ExamConfig, Question, SubjectId } from '@/types';

function mk(subject: SubjectId, i: number, topic = 'T'): Question {
  return {
    id: `${subject}-${i}`, subject, topic, subtopic: '', objective: '', difficulty: 'moderate', stem: 's', choices: ['a', 'b', 'c', 'd'],
    answer: 1, explanation: '', references: [], status: 'AI_GENERATED', source: 'bank', createdAt: '',
  };
}

/** Builds an attempt with `right` of `n` items correct in each subject (the rest wrong or blank). */
function attempt(spec: Partial<Record<SubjectId, { n: number; right: number; blank?: number }>>, config: ExamConfig) {
  const qs: Question[] = [];
  const answers: (number | null)[] = [];
  for (const [subject, s] of Object.entries(spec) as [SubjectId, { n: number; right: number; blank?: number }][]) {
    for (let i = 0; i < s.n; i++) {
      qs.push(mk(subject, i));
      answers.push(i < s.right ? 1 : i < s.right + (s.blank ?? 0) ? null : 0);
    }
  }
  return {
    result: scoreAttempt({ questionIds: qs.map((q) => q.id), answers, config, elapsedMs: 1234 }, new Map(qs.map((q) => [q.id, q]))),
  };
}

describe('scoreAttempt', () => {
  it('counts blanks as wrong but not as answered', () => {
    const { result } = attempt({ assessment: { n: 10, right: 6, blank: 2 } }, defaultConfig('random'));
    expect(result).toMatchObject({ correct: 6, total: 10, answered: 8, percent: 60, passed: false, durationMs: 1234 });
    expect(result.weightedAverage).toBeUndefined();
  });

  it('uses the exam passing percent outside mock boards', () => {
    const cfg = { ...defaultConfig('random'), passingPercent: 60 };
    expect(attempt({ assessment: { n: 10, right: 6 } }, cfg).result.passed).toBe(true);
    expect(attempt({ assessment: { n: 10, right: 5 } }, cfg).result.passed).toBe(false);
  });

  it('applies RA 10029: weighted average of at least 75% with no subject below 60%', () => {
    const mb = defaultConfig('mock-board');
    // 80/80/80/80 → passes
    const pass = attempt({ developmental: { n: 40, right: 32 }, abnormal: { n: 40, right: 32 }, industrial: { n: 40, right: 32 }, assessment: { n: 80, right: 64 } }, mb).result;
    expect(pass.weightedAverage).toBe(80);
    expect(pass.passed).toBe(true);
    expect(pass.failedSubjects).toEqual([]);

    // Weighted average 83.5 but I-O at 57.5% → fails on the subject floor.
    const floor = attempt({ developmental: { n: 40, right: 36 }, abnormal: { n: 40, right: 36 }, industrial: { n: 40, right: 23 }, assessment: { n: 80, right: 72 } }, mb).result;
    expect(floor.weightedAverage).toBeGreaterThanOrEqual(75);
    expect(floor.failedSubjects).toEqual(['industrial']);
    expect(floor.passed).toBe(false);

    // Exactly 60% in a subject is allowed; 74.5% weighted average is not.
    const edge = attempt({ developmental: { n: 40, right: 24 }, abnormal: { n: 40, right: 32 }, industrial: { n: 40, right: 32 }, assessment: { n: 80, right: 61 } }, mb).result;
    expect(edge.failedSubjects).toEqual([]);
    expect(edge.weightedAverage).toBeLessThan(75);
    expect(edge.passed).toBe(false);
  });

  it('weights the general average 20/20/20/40', () => {
    const r = attempt({ developmental: { n: 10, right: 10 }, abnormal: { n: 10, right: 10 }, industrial: { n: 10, right: 10 }, assessment: { n: 10, right: 0 } }, defaultConfig('custom')).result;
    expect(r.percent).toBe(75);
    expect(r.weightedAverage).toBe(60);
  });

  it('skips items that no longer exist in the bank', () => {
    const q = mk('assessment', 1);
    const r = scoreAttempt({ questionIds: [q.id, 'gone'], answers: [1, 1], config: defaultConfig('random'), elapsedMs: 0 }, new Map([[q.id, q]]));
    expect(r).toMatchObject({ total: 1, correct: 1, percent: 100 });
  });
});

describe('the score shown', () => {
  const shown = (mode: 'random' | 'mock-board', spec: Parameters<typeof attempt>[0]) => {
    const config = defaultConfig(mode);
    const { result } = attempt(spec, config);
    return { score: headlineScore({ config, result }), text: scoreText({ config, result }), result };
  };
  it('is the figure the pass rule uses: percent, or the weighted average on a mock board', () => {
    const spec = { assessment: { n: 10, right: 10 }, developmental: { n: 10, right: 5 } } as Parameters<typeof attempt>[0];
    expect(shown('random', spec).score).toBe(75);
    expect(shown('mock-board', spec).score).toBeCloseTo(83.33, 1);
  });
  it('never rounds a failing score up to the passing mark', () => {
    const near = shown('random', { assessment: { n: 75, right: 56 } });
    expect([near.result.passed, near.text]).toEqual([false, '74.6%']);
    expect(shown('random', { assessment: { n: 8, right: 7 } }).text).toBe('88%');
  });
});
