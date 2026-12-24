import { beforeEach, describe, expect, it } from 'vitest';
import { SUBJECTS } from '@/data/subjects';
import { defaultConfig } from '@/lib/exam/generator';
import { scoreAttempt } from '@/lib/exam/scoring';
import { newCard } from '@/lib/srs';
import { addDays, localDate } from '@/lib/utils';
import type { ExamAttempt, ExamMode, Flashcard, Lesson, PlannerItem, Question, SubjectId } from '@/types';
import { answersOf, overdueCards, waitingCards, type LearningData } from './data';
import { computeReadiness, missingSnapshots, readinessChange, readinessLevel, toSnapshot } from './readiness';
import { analyzeWeakness, answerTrend, hasNewData } from './weakness';
import { badgeProgress, levelFor, xpForLevel, xpFrom } from './xp';
import { cardFromQuestion, cardsFromExam, relatedCards, withQuestion } from './cards';
import { recommend } from './recommend';
import { adaptPlan, buildPlan, PLAN_META_KEY, planBasis, planStatus } from './plan';
import { db } from '@/db/db';
import { composeGreeting, greetingFacts, partOfDay } from './greeting';
import { acceptSection, analysisFacts, claimsNoGaps, localSections, mergeSections } from './explain';
import { activeDatesFrom, longestStreak } from '@/lib/analytics';

const NOW = new Date(2026, 5, 15, 10, 0, 0); // a Monday

/* A small bank: 40 questions per subject, spread over its real topics. */
const bank: Question[] = SUBJECTS.flatMap((s) => Array.from({ length: 40 }, (_, i): Question => ({
  id: `${s.id}-${i}`, subject: s.id, topic: s.topics[i % s.topics.length].name, subtopic: `${s.short} concept ${i % s.topics.length}`, objective: '', difficulty: 'moderate',
  stem: `${s.id} question ${i}?`, choices: ['a', 'b', 'c', 'd'], answer: i % 4, explanation: `Because ${i}.`, references: [], status: 'AI_GENERATED', source: 'bank', createdAt: '',
})));
const byId = new Map(bank.map((q) => [q.id, q]));

let n = 0;
beforeEach(() => { n = 0; });

/** A submitted exam: `mark(i)` true = right, false = wrong, null = blank. */
function exam(daysAgo: number, ids: string[], mark: (i: number, q: Question) => boolean | null, over: { mode?: ExamMode; scored?: boolean; msPer?: number; title?: string } = {}): ExamAttempt {
  const at = addDays(NOW, -daysAgo);
  const answers = ids.map((id, i) => { const q = byId.get(id)!; const m = mark(i, q); return m == null ? null : m ? q.answer : (q.answer + 1) % 4; });
  const answered = answers.filter((a) => a != null).length;
  const config = { ...defaultConfig(over.mode ?? 'random'), scored: over.scored, title: over.title ?? `Exam ${++n}` };
  const a: ExamAttempt = {
    id: `e${daysAgo}-${++n}`, config, questionIds: ids, choiceOrder: [], answers, marked: [], currentIndex: 0, status: 'submitted', startedAt: at.toISOString(), updatedAt: at.toISOString(),
    submittedAt: at.toISOString(), submittedOn: localDate(at), elapsedMs: answered * (over.msPer ?? 20_000), marks: ids.map((id, i) => (answers[i] == null ? null : answers[i] === byId.get(id)!.answer)),
  };
  a.result = scoreAttempt(a, byId);
  return a;
}
const ids = (s: SubjectId, from: number, to: number) => Array.from({ length: to - from }, (_, i) => `${s}-${from + i}`);
const mixed = (from: number, to: number) => SUBJECTS.flatMap((s) => ids(s.id, from, to));

function learning(attempts: ExamAttempt[], over: Partial<LearningData> = {}): LearningData {
  const sorted = [...attempts].sort((a, b) => a.submittedAt!.localeCompare(b.submittedAt!));
  const scored = sorted.filter((a) => a.config.scored !== false);
  const answers = answersOf(scored, byId);
  const stats = new Map<string, LearningData['stats'][number]>();
  for (const a of answers) {
    const p = stats.get(a.questionId);
    stats.set(a.questionId, { questionId: a.questionId, subject: a.subject, topic: a.topic, seen: (p?.seen ?? 0) + 1, correct: (p?.correct ?? 0) + (a.correct ? 1 : 0), wrong: (p?.wrong ?? 0) + (a.correct ? 0 : 1), lastCorrect: a.correct, lastAnsweredAt: a.at });
  }
  const log = over.log ?? sorted.map((a) => ({ date: a.submittedOn!, kind: 'exam' as const, minutes: 10, questions: a.result!.answered }));
  return { now: NOW, attempts: sorted, scored, answers, stats: [...stats.values()], log, cards: [], reviews: [], planner: [], progress: [], lessons: [], snapshots: [], activeDates: activeDatesFrom(log, sorted), ...over };
}

describe('Readiness Score', () => {
  it('gives no score, and says what is missing, until there is enough to judge every subject', () => {
    expect(computeReadiness(learning([]))).toMatchObject({ ready: false });
    // 60 answers in two exams, but nothing from Abnormal Psychology.
    const r = computeReadiness(learning([exam(1, [...ids('assessment', 0, 20), ...ids('industrial', 0, 10)], () => true), exam(0, [...ids('developmental', 0, 20), ...ids('industrial', 10, 20)], () => true)]));
    expect(r.ready).toBe(false);
    if (!r.ready) expect(r.needs).toEqual([{ label: 'Abnormal questions answered', have: 0, need: 5 }]);
  });

  const at = (share: number) => {
    const attempts = [0, 1, 2, 3].map((k) => exam(k, mixed(k * 10, k * 10 + 10), (i) => ((i * 7) % 20) / 20 < share));
    return computeReadiness(learning(attempts));
  };
  const score = (share: number) => { const r = at(share); return r.ready ? r.score : null; };

  it('follows accuracy, not the number of questions answered', () => {
    const [low, mid, high] = [score(0.25)!, score(0.6)!, score(1)!];
    expect(low).toBeLessThan(40);
    expect(mid).toBeGreaterThan(low);
    expect(high).toBeGreaterThan(mid);
    expect(high).toBeGreaterThanOrEqual(75);
    for (const s of [low, mid, high]) { expect(s).toBeGreaterThanOrEqual(0); expect(s).toBeLessThanOrEqual(100); }
  });

  it('gains nothing from answering the same questions again', () => {
    const same = ids('assessment', 0, 5).concat(ids('abnormal', 0, 5), ids('industrial', 0, 5), ids('developmental', 0, 35));
    const few = computeReadiness(learning([exam(1, same, () => true), exam(0, same, () => true)]));
    const many = computeReadiness(learning([exam(1, same, () => true), ...Array.from({ length: 6 }, () => exam(0, same, () => true))]));
    expect(few.ready && many.ready).toBe(true);
    if (few.ready && many.ready) for (const s of SUBJECTS) expect(many.subjects[s.id]).toEqual(few.subjects[s.id]);
  });

  it('does not count blank answers as wrong', () => {
    const a = [exam(1, mixed(0, 15), () => true), exam(0, mixed(15, 30), (i) => (i % 2 ? null : true))];
    const r = computeReadiness(learning(a));
    if (!r.ready) throw new Error('not ready');
    expect(r.parts.recent).toBe(100);
    expect(r.answered).toBe(90);
  });

  it('is held below Strong Preparation while one subject is below 60%', () => {
    const attempts = [0, 1, 2, 3].map((k) => exam(k, mixed(k * 10, k * 10 + 10), (i, q) => q.subject !== 'abnormal' || i % 5 === 0));
    const r = computeReadiness(learning(attempts));
    if (!r.ready) throw new Error('not ready');
    expect(r.weakest).toBe('abnormal');
    expect(r.score).toBeLessThanOrEqual(74);
    expect(r.subjects.abnormal.mastery).toBeLessThan(60);
  });

  it('labels the levels as specified', () => {
    expect([0, 39, 40, 59, 60, 74, 75, 89, 90, 100].map(readinessLevel)).toEqual(['Needs More Preparation', 'Needs More Preparation', 'Developing', 'Developing', 'Improving', 'Improving', 'Strong Preparation', 'Strong Preparation', 'Excellent Preparation', 'Excellent Preparation']);
  });

  it('rebuilds earlier days from the answers known then, and compares with a week and a month ago', () => {
    const attempts = [exam(40, mixed(0, 10), (i) => i % 3 !== 0), exam(32, mixed(10, 20), (i) => i % 3 !== 0), exam(8, mixed(20, 30), () => true), exam(0, mixed(30, 40), () => true)];
    const d = learning(attempts);
    const past = missingSnapshots(d);
    expect(past.map((s) => s.date)).toEqual([32, 8].map((x) => localDate(addDays(NOW, -x)))); // one exam is not enough yet
    const now = computeReadiness(d);
    if (!now.ready) throw new Error('not ready');
    const c = readinessChange(now.score, past, NOW);
    expect(c.previous?.date).toBe(localDate(addDays(NOW, -8)));
    expect(c.week).toBe(now.score - past[1].score);
    expect(c.month).toBe(now.score - past[0].score);
    expect(readinessChange(now.score, past.slice(1), NOW).month).toBeNull();
    expect(missingSnapshots({ ...d, snapshots: past })).toEqual([]);
    expect(toSnapshot(now, localDate(NOW), 'x')!.subjects.assessment).toBe(Math.round(now.subjects.assessment.mastery));
  });
});

describe('Weakness Analysis', () => {
  it('needs at least 20 real answers; blanks do not count', () => {
    expect(analyzeWeakness(learning([exam(0, mixed(0, 10), (i) => (i < 19 ? false : null))]))).toBeNull();
    expect(analyzeWeakness(learning([exam(0, mixed(0, 10), (i) => (i < 20 ? false : null))]))).not.toBeNull();
  });
  it('finds the weak and strong subjects, topics and concepts from the answers', () => {
    const a = analyzeWeakness(learning([exam(3, mixed(0, 40), (i, q) => (q.subject === 'abnormal' ? i % 4 === 0 : i % 10 !== 0))]))!;
    expect(a.weakSubjects.map((s) => s.subject)).toEqual(['abnormal']);
    expect(a.weakSubjects[0]).toMatchObject({ percent: 25, correct: 10, total: 40 });
    expect(a.strongSubjects).toHaveLength(3);
    expect(a.weakTopics.every((t) => t.subject === 'abnormal' && t.total >= 4)).toBe(true);
    expect(a.concepts[0]).toMatchObject({ subject: 'abnormal' });
    expect(a.untested).toEqual([]);
  });
  it('does not call a subject weak on a handful of answers', () => {
    const a = analyzeWeakness(learning([exam(0, [...ids('assessment', 0, 20), ...ids('abnormal', 0, 3)], (_, q) => q.subject === 'assessment')]))!;
    expect(a.weakSubjects).toEqual([]);
    expect(a.untested).toEqual(['developmental', 'abnormal', 'industrial']);
  });
  it('shows a trend only with enough answers, and calls small changes steady', () => {
    const row = (c: boolean) => ({ correct: c });
    expect(answerTrend(Array.from({ length: 29 }, () => row(true)))).toBeNull();
    expect(answerTrend([...Array.from({ length: 20 }, () => row(false)), ...Array.from({ length: 20 }, () => row(true))])).toMatchObject({ earlier: 0, later: 100, direction: 'up' });
    expect(answerTrend(Array.from({ length: 40 }, (_, i) => row(i % 2 === 0)))).toMatchObject({ direction: 'steady' });
  });
  it('asks for a new explanation only after meaningful new data', () => {
    expect(hasNewData(100, 105)).toBe(false);
    expect(hasNewData(100, 110)).toBe(true);
    expect(hasNewData(400, 420)).toBe(false);
  });
});

describe('XP, levels and badges', () => {
  it('pays for real answers once a day per question, and nothing for clicking through or blanks', () => {
    const q = ids('assessment', 0, 10);
    const xp = (a: ExamAttempt[]) => xpFrom(learning(a)).filter((e) => e.kind === 'exam').map((e) => e.amount);
    expect(xp([exam(0, q, (i) => i < 6)])).toEqual([6 * 2 + 4 + 10]);
    expect(xp([exam(0, q, () => true, { msPer: 500 })])).toEqual([]);
    expect(xp([exam(0, q, () => null)])).toEqual([]);
    // The same questions again the same day add nothing.
    expect(xp([exam(0, q, () => true), exam(0, q, () => true)])).toEqual([30]);
    // Unverified answer keys: practice counts, "correct" does not.
    expect(xp([exam(0, q, () => true, { scored: false })])).toEqual([20]);
  });
  it('limits exam XP per day', () => {
    const e = xpFrom(learning([0, 10, 20, 30].map((k) => exam(0, mixed(k, k + 10), () => true)))).filter((x) => x.kind === 'exam');
    expect(e.reduce((s, x) => s + x.amount, 0)).toBe(250);
  });
  it('pays for cards, plan tasks and lessons only within their limits and with real study', () => {
    const today = localDate(NOW);
    const reviews = Array.from({ length: 90 }, (_, i) => ({ id: `r${i}`, cardId: `c${i % 60}`, rating: 2 as const, at: NOW.toISOString(), date: today, interval: 1 }));
    const planner: PlannerItem[] = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, date: today, title: 't', kind: 'study', done: true, doneAt: NOW.toISOString(), createdAt: '' }));
    const progress = [{ lessonId: 'L1', subject: 'abnormal' as const, lastOpenedAt: '', completedAt: NOW.toISOString() }];
    const kinds = (log: LearningData['log']) => {
      const e = xpFrom(learning([], { reviews, planner, progress, log, activeDates: new Set() }));
      return Object.fromEntries(['flashcards', 'planner', 'lesson'].map((k) => [k, e.filter((x) => x.kind === k).reduce((s, x) => s + x.amount, 0)]));
    };
    expect(kinds([])).toEqual({ flashcards: 40, planner: 0, lesson: 0 });
    expect(kinds([{ date: today, kind: 'lesson', minutes: 12 }])).toEqual({ flashcards: 40, planner: 40, lesson: 15 });
  });
  it('has the same keys every time, so nothing is paid twice', () => {
    const d = learning([exam(1, mixed(0, 10), () => true), exam(0, mixed(10, 20), () => true)]);
    const keys = xpFrom(d).map((e) => e.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(xpFrom(d).map((e) => e.key)).toEqual(keys);
  });
  it('rewards improvement only on mostly new questions', () => {
    const improved = (a: ExamAttempt[]) => xpFrom(learning(a)).filter((e) => e.kind === 'improvement').length;
    expect(improved([exam(2, mixed(0, 10), (i) => i % 2 === 0), exam(0, mixed(10, 20), () => true)])).toBe(1);
    expect(improved([exam(2, mixed(0, 10), (i) => i % 2 === 0), exam(0, mixed(0, 10), () => true)])).toBe(0);
  });
  it('levels need 0, 100, 300, 600, 1000 XP', () => {
    expect([1, 2, 3, 4, 5].map(xpForLevel)).toEqual([0, 100, 300, 600, 1000]);
    expect(levelFor(0)).toMatchObject({ level: 1, toNext: 100 });
    expect(levelFor(99).level).toBe(1);
    expect(levelFor(100)).toMatchObject({ level: 2, into: 0, size: 200, toNext: 200 });
    expect(levelFor(450)).toMatchObject({ level: 3, into: 150, percent: 50 });
  });
  it('awards badges only when their conditions are met', () => {
    const met = (d: LearningData) => badgeProgress(d).filter((b) => b.met).map((b) => b.id);
    expect(met(learning([]))).toEqual([]);
    expect(met(learning([exam(0, mixed(0, 10), (i) => (i < 3 ? true : null))]))).toEqual([]); // 3 answers are not an exam
    expect(met(learning([exam(0, mixed(0, 10), () => false)]))).toEqual(['first-exam']);
    expect(met(learning([exam(0, mixed(0, 25), () => false)]))).toEqual(['first-exam', 'first-100']);
    expect(met(learning([exam(0, mixed(0, 25), (i) => (i < 60 ? true : null), { mode: 'mock-board' })]))).not.toContain('mock-finisher');
    expect(met(learning([exam(0, mixed(0, 25), () => true, { mode: 'mock-board' })]))).toContain('mock-finisher');
    const week = learning(Array.from({ length: 7 }, (_, k) => exam(k, mixed(k, k + 2), () => false)));
    expect(met(week)).toContain('seven-day-streak');
    expect(met(learning(Array.from({ length: 6 }, (_, k) => exam(5 - k, mixed(k * 5, k * 5 + 5), (i) => (k < 3 ? i % 2 === 0 : i % 5 !== 0)))))).toContain('improvement-champion');
  });
});

describe('streaks', () => {
  it('uses the local date saved with the exam, so a new time zone does not move a study day', () => {
    // Submitted at 23:30 local on the 9th; read later in a zone where that instant is the 10th.
    const a = { submittedAt: '2026-06-09T22:30:00.000Z', submittedOn: '2026-06-09' } as ExamAttempt;
    expect([...activeDatesFrom([], [a])]).toEqual(['2026-06-09']);
  });
  it('finds the longest run across months and gaps', () => {
    expect(longestStreak(new Set(['2026-01-30', '2026-01-31', '2026-02-01', '2026-02-03']))).toEqual({ days: 3, end: '2026-02-01' });
    expect(longestStreak(new Set())).toEqual({ days: 0, end: null });
  });
});

describe('Smart Flashcards', () => {
  const at = NOW.toISOString();
  it('makes one card per question answered wrong, none for right or blank answers', () => {
    const a = exam(0, ids('abnormal', 0, 6), (i) => (i < 2 ? false : i < 4 ? true : null));
    const r = cardsFromExam(a, byId, [], at);
    expect(r.added).toBe(2);
    expect(r.cards[0]).toMatchObject({
      id: 'q-abnormal-0', source: 'mistake', questionId: 'abnormal-0', front: 'abnormal question 0?', correctAnswer: 'a', wrongAnswers: ['b'], timesMissed: 1,
      explanation: 'Because 0.', concept: 'Abnormal concept 0', subject: 'abnormal', difficulty: 'moderate',
    });
  });
  it('missing the same question again updates its card instead of adding one, and makes it due', () => {
    const a = exam(0, ids('abnormal', 0, 1), () => false);
    const [first] = cardsFromExam(a, byId, [], at).cards;
    const learned = { ...first, reps: 3, interval: 20, due: addDays(NOW, 20).toISOString(), note: 'my note' };
    const r = cardsFromExam({ ...a, answers: [2] }, byId, [learned], at);
    expect(r).toMatchObject({ added: 0, updated: 1 });
    expect(r.cards[0]).toMatchObject({ id: first.id, timesMissed: 2, wrongAnswers: ['b', 'c'], due: at, reps: 0, lapses: 1, note: 'my note' });
  });
  it('recognises the same question under another id', () => {
    const copy: Question = { ...byId.get('abnormal-0')!, id: 'IMP-9', source: 'import' };
    const [first] = cardsFromExam(exam(0, ['abnormal-0'], () => false), byId, [], at).cards;
    const r = cardsFromExam({ questionIds: ['IMP-9'], answers: [3] }, new Map([[copy.id, copy]]), [first], at);
    expect(r).toMatchObject({ added: 0, updated: 1 });
  });
  it('follows a corrected answer key but keeps the schedule and note', () => {
    const q = byId.get('abnormal-0')!;
    const card = { ...cardFromQuestion(q, 'b', at), interval: 9, reps: 3, note: 'keep' };
    const fixed = withQuestion(card, { ...q, answer: 1, explanation: 'Corrected.' });
    expect(fixed).toMatchObject({ correctAnswer: 'b', wrongAnswers: [], explanation: 'Corrected.', interval: 9, reps: 3, note: 'keep' });
    expect(fixed.back).toBe('b\n\nCorrected.');
  });
  it('suggests cards on the same concept first', () => {
    const c = (id: string, concept: string): Flashcard => newCard({ id, front: id, back: '', source: 'mistake', subject: 'abnormal', topic: 'T', concept });
    expect(relatedCards(c('a', 'X'), [c('b', 'Y'), c('c', 'X'), c('a', 'X')]).map((x) => x.id)).toEqual(['c', 'b']);
  });
  it('counts only reviewed cards and mistakes as waiting', () => {
    const fresh = newCard({ id: 'gl', front: '', back: '', source: 'glossary' }, addDays(NOW, -5));
    const seen = { ...fresh, id: 'seen', lastReviewedAt: 'x', due: addDays(NOW, -2).toISOString() };
    const miss = { ...fresh, id: 'q-1', source: 'mistake' as const, due: NOW.toISOString() };
    expect(waitingCards([fresh, seen, miss], NOW).map((c) => c.id)).toEqual(['seen', 'q-1']);
    expect(overdueCards([fresh, seen, miss], NOW).map((c) => c.id)).toEqual(['seen']);
  });
});

const lesson = (id: string, subject: SubjectId, order: number, topics: string[]): Lesson => ({ id, subject, order, title: `Lesson ${id}`, summary: '', topics, sections: [], keyTerms: [], theorists: [], examples: [], references: [], readingMinutes: 10 });
const lessons = SUBJECTS.flatMap((s) => s.topics.map((t, i) => lesson(`${s.id}-L${i}`, s.id, i, [t.name])));

describe('recommendations and plan', () => {
  it('suggests a first exam when there is no history, and the weakest topic when there is', () => {
    expect(recommend(learning([], { lessons }))[0].id).toBe('first-exam');
    const d = learning([exam(1, mixed(0, 40), (_, q) => q.topic !== SUBJECTS[1].topics[2].name)], { lessons });
    const r = recommend(d);
    expect(r[0]).toMatchObject({ task: { type: 'lesson', lessonId: 'abnormal-L2' } });
    expect(r[1]).toMatchObject({ task: { type: 'quiz', subject: 'abnormal', topic: SUBJECTS[1].topics[2].name } });
    expect(new Set(r.map((x) => x.id)).size).toBe(r.length);
  });
  it('plans real tasks that fit the minutes given, with reasons', () => {
    const d = learning([0, 1, 2, 3].map((k) => exam(k + 1, mixed(k * 10, k * 10 + 10), (i, q) => q.subject !== 'industrial' && i % 9 !== 0)), { lessons, cards: Array.from({ length: 12 }, (_, i) => ({ ...newCard({ id: `q-${i}`, front: '', back: '', source: 'mistake' }), due: NOW.toISOString() })) });
    const items = buildPlan(d, { days: 14, minutesPerDay: 90, restWeekday: 0, startDate: NOW });
    for (const date of new Set(items.map((i) => i.date))) {
      const day = items.filter((i) => i.date === date);
      if (day[0].kind === 'rest') continue;
      expect(day.reduce((s, i) => s + i.minutes!, 0), date).toBe(90);
      expect(day.every((i) => i.task && i.reason && i.minutes! >= 5)).toBe(true);
    }
    expect(items.filter((i) => i.kind === 'flashcards')).toHaveLength(1);
    const study = (s: SubjectId) => items.filter((i) => i.kind === 'study' && i.subject === s).length;
    expect(study('industrial')).toBeGreaterThan(study('developmental'));
    expect(items.some((i) => i.task?.type === 'mistakes')).toBe(true);
  });
  it('is lighter for the first days after a pause and leaves room for the student’s own items', () => {
    const away = learning([exam(20, mixed(0, 10), () => true)], { lessons });
    const days = (d: LearningData, taken?: Map<string, number>) => {
      const m = new Map<string, number>();
      for (const i of buildPlan(d, { days: 5, minutesPerDay: 60, restWeekday: 7, startDate: NOW, taken })) m.set(i.date, (m.get(i.date) ?? 0) + (i.minutes ?? 0));
      return [...m.values()];
    };
    expect(days(away)).toEqual([40, 40, 40, 60, 60]);
    const active = learning([0, 1, 2, 3].map((k) => exam(k, mixed(k * 5, k * 5 + 5), () => true)), { lessons });
    expect(days(active, new Map([[localDate(NOW), 60], [localDate(addDays(NOW, 1)), 30]]))).toEqual([30, 60, 60, 60]);
  });
  it('gives an improving subject less time again', () => {
    const start = learning([exam(5, mixed(0, 20), (_, q) => q.subject !== 'industrial')], { lessons });
    const later = learning([exam(5, mixed(0, 20), (_, q) => q.subject !== 'industrial'), exam(1, ids('industrial', 0, 40), () => true), exam(0, ids('industrial', 0, 40), () => true)], { lessons });
    const count = (d: LearningData) => buildPlan(d, { days: 28, minutesPerDay: 60, restWeekday: 7, startDate: NOW }).filter((i) => i.kind === 'study' && i.subject === 'industrial').length;
    expect(count(later)).toBeLessThan(count(start));
    const o = { minutesPerDay: 60, restWeekday: 0 };
    expect(planBasis(start, o)).not.toBe(planBasis(later, o));
    expect(planBasis(start, o)).toBe(planBasis(start, o));
  });
  it('knows done, skipped, overdue and pending', () => {
    const it0 = (over: Partial<PlannerItem>): PlannerItem => ({ id: 'x', date: '2026-06-14', title: '', kind: 'study', done: false, createdAt: '', ...over });
    const s = (o: Partial<PlannerItem>) => planStatus(it0(o), '2026-06-15');
    expect([s({}), s({ done: true }), s({ skipped: true }), s({ date: '2026-06-15' }), s({ kind: 'rest' })]).toEqual(['overdue', 'done', 'skipped', 'pending', 'rest']);
  });
});

describe('adapting a saved plan', () => {
  const o = { minutesPerDay: 60, restWeekday: 0, sessionMinutes: 25 };
  const weakIn = (s: SubjectId) => learning([exam(1, mixed(0, 20), (_i, q) => q.subject !== s)]);
  const saved = async () => (await db.planner.toArray()).sort((a, b) => a.id.localeCompare(b.id));
  beforeEach(async () => { await db.planner.clear(); await db.meta.clear(); });

  it('keeps a plan from before the update, then changes only untouched future items when results change', async () => {
    const before = weakIn('abnormal');
    await db.planner.bulkPut(buildPlan(before, { ...o, days: 7, startDate: NOW }));
    const [mine, done, moved] = [
      { id: 'mine', date: localDate(addDays(NOW, 2)), title: 'My own task', kind: 'custom', done: false, minutes: 30, origin: 'user' },
      { id: 'done', date: localDate(addDays(NOW, 1)), title: 'Finished', kind: 'review', done: true, minutes: 20, origin: 'auto' },
      { id: 'moved', date: localDate(addDays(NOW, 3)), title: 'Moved', kind: 'review', done: false, minutes: 20, origin: 'auto', movedFrom: localDate(NOW) },
    ] as unknown as PlannerItem[];
    await db.planner.bulkPut([mine, done, moved]);
    const first = await saved();
    expect(await adaptPlan({ ...before, planner: first }, o)).toBeNull();
    expect(await saved()).toEqual(first);
    expect(await db.meta.get(PLAN_META_KEY)).toBeTruthy();
    // Same results again: nothing to do.
    expect(await adaptPlan({ ...before, planner: first }, o)).toBeNull();
    expect(await saved()).toEqual(first);

    const meta = await adaptPlan({ ...weakIn('industrial'), planner: first }, o);
    expect(meta?.why).toBeTruthy();
    const after = await saved();
    expect(after).toEqual(expect.arrayContaining([mine, done, moved, ...first.filter((it) => it.date <= localDate(NOW))]));
    expect(after).not.toEqual(first);
  });
});

describe('welcome greeting', () => {
  const profile = { nickname: 'Francine', fullName: 'X Y', examDate: undefined as string | undefined };
  const settings = { language: 'en' as const, greetingLanguage: 'app' as const, greetingStyle: 'personal' as const, dailyGoalQuestions: 40 };
  it('greets by name and time of day', () => {
    expect([5, 11, 12, 17, 18, 23, 2].map(partOfDay)).toEqual(['morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening', 'evening']);
    expect(composeGreeting({ data: learning([]), profile, settings }).text).toMatch(/^Good morning, Francine! /);
    expect(composeGreeting({ data: learning([]), profile: { ...profile, nickname: '' }, settings }).text).toMatch(/^Good morning, X! /);
    expect(composeGreeting({ data: learning([]), profile, settings: { ...settings, greetingLanguage: 'fil' } }).text).toMatch(/^Magandang umaga, Francine! /);
  });
  it('claims nothing when nothing is recorded', () => {
    const g = composeGreeting({ data: learning([]), profile, settings });
    expect(g.topic).toBe('new');
    expect(g.text).not.toMatch(/\d|streak|scored/i);
  });
  it('mentions only what the records show', () => {
    const facts = (d: LearningData, p = profile) => greetingFacts(d, p, settings).map((f) => f.topic);
    expect(facts(learning([exam(5, mixed(0, 10), () => true)]))).toEqual(['away']);
    expect(facts(learning([exam(0, mixed(0, 5), () => true), exam(1, mixed(5, 10), () => true)]))).toEqual(['good-exam', 'streak']);
    expect(facts(learning([exam(0, mixed(0, 5), () => false)]))).toEqual(['hard-exam']);
    expect(facts(learning([exam(4, mixed(0, 5), () => true)]), { ...profile, examDate: localDate(addDays(NOW, 12)) })).toEqual(['away', 'exam-soon']);
    const text = composeGreeting({ data: learning([exam(5, mixed(0, 10), () => true)]), profile, settings }).text;
    expect(text).toContain('It has been 5 days');
  });
  it('does not repeat the same topic when something else is true too', () => {
    const d = learning([exam(0, mixed(0, 5), () => true), exam(1, mixed(5, 10), () => true)]);
    const one = composeGreeting({ data: d, profile, settings });
    expect(composeGreeting({ data: d, profile, settings, last: one.topic }).topic).not.toBe(one.topic);
  });
});

describe('HIMMEL’s explanation', () => {
  const a = analyzeWeakness(learning([exam(3, mixed(0, 40), (i, q) => (q.subject === 'abnormal' ? i % 4 === 0 : i % 10 !== 0))]))!;
  const facts = analysisFacts(a, []);
  it('refuses a section with a number that is not in the results', () => {
    expect(acceptSection('Abnormal Psychology is at 25%, so let us start there.', facts)).toBeTruthy();
    expect(acceptSection('Abnormal Psychology is at 31%, so let us start there.', facts)).toBeNull();
    expect(acceptSection('Hi', facts)).toBeNull();
    expect(acceptSection('<script>alert(1)</script> hello there friend', facts)).toBeNull();
    expect(acceptSection({ a: 1 }, facts)).toBeNull();
  });
  it('keeps the good sections and uses this device’s own wording for the rest', () => {
    const own = localSections(a, [], 'Anne', 'en');
    const ai = { weaknesses: 'Abnormal Psychology is at 25% right now.', why: 'You may be mixing up similar terms.', strengths: 'You scored 99% everywhere, amazing!', trend: 'Results look steady at the moment.' };
    const merged = mergeSections(ai, facts, own, a)!;
    expect(merged.find((s) => s.id === 'weaknesses')!.text).toBe(ai.weaknesses);
    expect(merged.find((s) => s.id === 'strengths')!.text).toBe(own.find((s) => s.id === 'strengths')!.text);
    expect(merged).toHaveLength(6);
    expect(mergeSections({ weaknesses: 'x' }, facts, own, a)).toBeNull();
    expect(mergeSections(null, facts, own, a)).toBeNull();
  });
  it.each(['en', 'fil', 'taglish'] as const)('its own wording (%s) uses only numbers from the results', (lang) => {
    for (const s of localSections(a, recommend(learning([]), 3), 'Anne', lang)) expect(acceptSection(s.text, `${facts}\n${recommend(learning([]), 3).map((r) => r.title).join()}`), s.text).toBeTruthy();
  });
});

describe('HIMMEL’s explanation with few answers', () => {
  // 20 answers in one subject, 25% correct, never more than two in a topic: nothing can be said about topics yet.
  const few = analyzeWeakness(learning([exam(0, ids('assessment', 0, 20), (i) => i % 4 === 0)]))!;
  const facts = analysisFacts(few, []);
  const good = 'Psychological Assessment is at 25% right now.';
  const base = { weaknesses: good, why: 'You may be mixing up similar terms.', trend: 'It is too early to see a trend.', next: 'Start with a short exam.', encouragement: 'We do this together, step by step.' };

  it('tells the AI that topics cannot be judged, not that none is weak', () => {
    expect(few).toMatchObject({ percent: 25, weakTopics: [], strongTopics: [] });
    expect(facts).toContain('Topics: none can be judged yet');
    expect(facts).toContain('Overall is below the 75% passing mark');
    expect(facts).not.toMatch(/No topic with .* is below 75%/);
  });
  it.each([
    'Overall 25% correct ka na, kaya wala ka pang major gaps.', 'Walang major gaps sa ngayon!', 'You have no major gaps so far.', 'Wala kang malaking problema.', 'There are no weak topics.', 'You don’t have any weaknesses.',
  ])('does not accept: %s', (strengths) => {
    expect(claimsNoGaps(strengths)).toBe(true);
    const own = localSections(few, [], 'Juan', 'en');
    const merged = mergeSections({ ...base, strengths }, facts, own, few)!;
    expect(merged.find((s) => s.id === 'strengths')!.text).toBe(own.find((s) => s.id === 'strengths')!.text);
    expect(merged.find((s) => s.id === 'weaknesses')!.text).toBe(good);
  });
  it.each(['Wala pang weak topic na masusuri dahil kulang pa ang sagot.', 'No weak topics can be judged yet.', 'Nagsisimula ka pa lang, at normal ang score na ito.', 'You know the basics of reliability.'])('accepts: %s', (t) => expect(claimsNoGaps(t)).toBe(false));
  it('lets HIMMEL say it when every judged subject and topic is at the passing mark', () => {
    const strong = analyzeWeakness(learning([exam(0, mixed(0, 40), (i) => i % 20 !== 0)]))!;
    const own = localSections(strong, [], 'Juan', 'en');
    const text = 'You have no major gaps right now.';
    expect(mergeSections({ ...base, weaknesses: text, strengths: text }, analysisFacts(strong, []), own, strong)!.find((s) => s.id === 'strengths')!.text).toBe(text);
  });
  it.each(['en', 'fil', 'taglish'] as const)('its own wording (%s) says it is too early, and claims nothing else', (lang) => {
    const next = recommend(learning([]), 3);
    const own = localSections(few, next, 'Juan', lang);
    const known = analysisFacts(few, next);
    expect(own[0].text).toMatch(lang === 'en' ? /too early to say which topics are weak/ : /hindi pa masasabi kung aling topic/);
    expect(own[1].text).not.toMatch(/spread out|Kalat/);
    for (const s of own) { expect(claimsNoGaps(s.text)).toBe(false); expect(acceptSection(s.text, known), s.text).toBeTruthy(); }
  });
});
