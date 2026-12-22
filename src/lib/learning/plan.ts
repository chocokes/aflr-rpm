/**
 * My Study Planner: builds daily tasks from the examinee's own results and preferences, and adjusts
 * the days ahead when those results change. No AI is involved, so it works offline.
 *
 * Each study day has one focus subject. Subjects take turns by their share of the board exam times
 * how much they need work (below 80% correct counts for more; `needWeight`), so a subject that keeps
 * going badly gets more days and gradually fewer as it improves. Inside the day: due cards, a lesson
 * on the weakest topic not yet studied, practice questions on it, missed questions, and once a week a
 * mixed exam (a mock board in the last three weeks before the exam date).
 */
import { db, plannerOrigin } from '@/db/db';
import { SUBJECTS, SUBJECT_MAP } from '@/data/subjects';
import { subjectPerformance } from '@/lib/analytics';
import { addDays, daysBetween, localDate, parseLocalDate, uid } from '@/lib/utils';
import type { Lesson, PlannerItem, SubjectId } from '@/types';
import { loadLearning, waitingCards, type LearningData } from './data';
import { completedLessons, lessonFor, openMistakes, weakSpots, type WeakSpot } from './recommend';

export interface PlanOptions {
  days: number;
  minutesPerDay: number;
  /** 0 Sunday … 6 Saturday, 7 none. */
  restWeekday: number;
  /** Preferred length of one task. */
  sessionMinutes?: number;
  startDate?: Date;
  examDate?: string;
  /** "HH:MM" of the first task of the day; the others follow one after another. */
  startTime?: string;
  /** Minutes already taken by the examinee's own items, by date. */
  taken?: Map<string, number>;
}

/** How much a subject needs work, from 1 (at 80% or better) up to 2.6. Not enough answers yet: slightly raised. */
export function needWeight(p?: { total: number; accuracy: number }): number {
  return p && p.total >= 10 ? 1 + Math.max(0, 0.8 - p.accuracy) * 2 : 1.15;
}

const to5 = (n: number) => Math.round(n / 5) * 5;

export function buildPlan(data: LearningData, opts: PlanOptions): PlannerItem[] {
  const session = opts.sessionMinutes ?? 25;
  const perf = new Map(subjectPerformance(data.stats).map((s) => [s.subject, s]));
  const weights = SUBJECTS.map((s) => ({ id: s.id, w: s.prcWeight * needWeight(perf.get(s.id)) }));
  const total = weights.reduce((n, w) => n + w.w, 0);
  /** Weighted turns: every turn each subject earns its share, and the one with the most credit is next. */
  const rotation = () => {
    const credit = new Map<SubjectId, number>(weights.map((w) => [w.id, 0]));
    return (not?: SubjectId): SubjectId => {
      for (const w of weights) credit.set(w.id, credit.get(w.id)! + w.w / total);
      const [pick] = [...credit.entries()].filter(([id]) => id !== not).sort((a, b) => b[1] - a[1])[0];
      credit.set(pick, credit.get(pick)! - 1);
      return pick;
    };
  };
  const nextFocus = rotation();
  const nextSecond = rotation();

  const lessons = new Map(SUBJECTS.map((s) => [s.id, lessonQueue(data, s.id)]));
  const spots = new Map(SUBJECTS.map((s) => [s.id, weakSpots(data.stats, s.id)]));
  const topicTurn = new Map<SubjectId, number>();
  let mistakesLeft = openMistakes(data.stats).length;
  const reviewed = data.cards.filter((c) => waitingCards([c], addDays(data.now, 365)).length);
  const planned = new Set<string>();

  // Coming back after a pause: the first days are lighter, so the plan is one that can be kept.
  const active14 = [...data.activeDates].filter((d) => d > localDate(addDays(data.now, -14))).length;
  const lightDays = data.activeDates.size > 0 && active14 < 3 ? 3 : 0;

  const start = opts.startDate ?? addDays(new Date(), 1);
  const exam = opts.examDate ? parseLocalDate(opts.examDate) : null;
  const createdAt = new Date().toISOString();
  const items: PlannerItem[] = [];
  let studySince = 0;
  let studyDays = 0;
  for (let i = 0; i < opts.days; i++) {
    const day = addDays(start, i);
    const date = localDate(day);
    if (exam && day >= exam) break;
    const add = (it: Omit<PlannerItem, 'id' | 'date' | 'done' | 'createdAt' | 'origin'>) => { items.push({ id: uid('plan'), date, done: false, createdAt, origin: 'auto', ...it }); };
    if (day.getDay() === opts.restWeekday) {
      add({ title: 'Rest day: recharge, sleep well, light review only', kind: 'rest' });
      continue;
    }
    let left = opts.minutesPerDay - (opts.taken?.get(date) ?? 0);
    if (studyDays < lightDays) left = to5(left * 0.7);
    if (left < 10) { studySince++; studyDays++; continue; } // the examinee's own items fill this day
    studyDays++;
    studySince++;

    const subject = nextFocus();
    const s = SUBJECT_MAP[subject];
    const p = perf.get(subject);
    const spot = nextSpot(spots.get(subject)!, topicTurn, subject);
    const why = p && p.total >= 10 ? `${s.short}: ${Math.round(p.accuracy * 100)}% correct so far` : p?.total ? `${s.short}: only ${p.total} answers so far` : `${s.short}: not practised yet`;

    // Cards due by that day (a card is planned once; it comes back by its own schedule).
    const due = reviewed.filter((c) => !planned.has(c.id) && localDate(new Date(c.due)) <= date).slice(0, 40);
    if (due.length && left >= 30) {
      due.forEach((c) => planned.add(c.id));
      const m = Math.max(5, Math.min(to5(left * 0.25), to5(due.length / 2)));
      add({ title: `Review due flashcards (${due.length})`, kind: 'flashcards', minutes: m, task: { type: 'flashcards' }, reason: 'Due by spaced repetition.' });
      left -= m;
    }

    const nextIsRest = addDays(day, 1).getDay() === opts.restWeekday;
    const weekEnd = nextIsRest ? studySince >= 3 : studySince >= 7;
    if (weekEnd) {
      studySince = 0;
      const last = exam ? daysBetween(day, exam) <= 21 : false;
      const minutes = left >= 75 ? to5(left * 0.65) : left;
      const count = Math.max(10, Math.min(last ? 200 : 100, Math.floor(minutes / 1.25 / 10) * 10));
      const rest = left - minutes;
      if (rest >= 15) studyItem(rest);
      add(last
        ? { title: `Mock board exam (${count} items, timed)`, kind: 'exam', minutes, task: { type: 'exam', mode: 'mock-board', count }, reason: 'The board exam is close: practise its subject mix under time.' }
        : { title: `Weekly mixed exam (${count} items, timed)`, kind: 'exam', minutes, task: { type: 'exam', mode: 'random', count }, reason: 'Once a week, all subjects together. The plan adjusts to the result.' });
      continue;
    }

    // Missed questions every second study day while there are some.
    if (mistakesLeft >= 5 && studyDays % 2 === 0 && left >= 45) {
      const count = Math.min(15, mistakesLeft);
      mistakesLeft -= count;
      const m = Math.max(10, to5(count));
      add({ title: `Answer ${count} missed questions again`, kind: 'review', minutes: m, task: { type: 'mistakes', count }, reason: 'Wrong the last time you answered them.' });
      left -= m;
    }

    const study = left < 25 ? 0 : Math.max(10, Math.min(to5(left * 0.55), session * 2));
    if (study) studyItem(study);
    let practice = left - study;
    // A long practice block is split with a second subject, close to the preferred task length.
    if (practice >= session * 2) {
      const second = nextSecond(subject);
      const m = to5(practice / 2);
      quizItem(second, practice - m, nextSpot(spots.get(second)!, topicTurn, second), 'A second subject keeps the review mixed.');
      practice = m;
    }
    if (practice >= 5) quizItem(subject, practice, spot, why);

    function studyItem(minutes: number) {
      const lesson = lessons.get(subject)!.shift();
      const weak = spot && lesson?.topics.includes(spot.topic) ? `; ${spot.topic} is at ${spot.percent}%` : '';
      add(lesson
        ? { title: `Study: ${lesson.title}`, kind: 'study', subject, minutes, task: { type: 'lesson', lessonId: lesson.id }, reason: `${why}${weak}` }
        : { title: `Review ${spot ? spot.topic : s.name}: lessons and notes`, kind: 'study', subject, minutes, task: spot && lessonFor(data.lessons, subject, spot.topic) ? { type: 'lesson', lessonId: lessonFor(data.lessons, subject, spot.topic)!.id } : { type: 'subject', subject }, reason: why });
    }
    function quizItem(sub: SubjectId, minutes: number, at: WeakSpot | undefined, reason: string) {
      const count = Math.max(5, Math.min(50, to5(minutes / 1.25)));
      add({ title: `Practice: ${count} questions on ${at ? at.topic : SUBJECT_MAP[sub].name}`, kind: 'review', subject: sub, minutes, task: { type: 'quiz', subject: sub, ...(at ? { topic: at.topic } : {}), count }, reason: at ? `${at.topic}: ${at.percent}% of ${at.total} answers correct` : reason });
    }
  }
  return opts.startTime ? withTimes(items, opts.startTime, opts.taken) : items;
}

/** Gives the tasks of each day times, one after another; none after 23:00. */
function withTimes(items: PlannerItem[], startTime: string, taken?: Map<string, number>): PlannerItem[] {
  const [h, m] = startTime.split(':').map(Number);
  const next = new Map<string, number>();
  return items.map((it) => {
    if (it.kind === 'rest') return it;
    const at = next.get(it.date) ?? h * 60 + m + (taken?.get(it.date) ?? 0);
    next.set(it.date, at + (it.minutes ?? 0));
    return at < 23 * 60 ? { ...it, time: `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}` } : it;
  });
}

/** Lessons not completed yet: those on weak topics first, then in order. */
function lessonQueue(data: LearningData, subject: SubjectId): Lesson[] {
  const done = completedLessons(data);
  const weak = weakSpots(data.stats, subject).map((w) => w.topic);
  const rank = (l: Lesson) => { const i = Math.min(...l.topics.map((t) => weak.indexOf(t)).filter((x) => x >= 0), 99); return i; };
  return data.lessons.filter((l) => l.subject === subject && !done.has(l.id)).sort((a, b) => rank(a) - rank(b) || a.order - b.order);
}

/** Weak topics take turns, the weakest most often: 1st, 1st, 2nd, 1st, 2nd, 3rd. */
function nextSpot(spots: WeakSpot[], turn: Map<SubjectId, number>, subject: SubjectId): WeakSpot | undefined {
  if (!spots.length) return undefined;
  const n = turn.get(subject) ?? 0;
  turn.set(subject, n + 1);
  return spots[Math.min([0, 0, 1, 0, 1, 2][n % 6], spots.length - 1)];
}

export async function generatePlan(opts: PlanOptions): Promise<PlannerItem[]> {
  return buildPlan(await loadLearning(), opts);
}

/**
 * Makes a new plan starting today. It replaces only the planner's own open items on those days;
 * finished tasks and everything the examinee added or changed are kept, and their time is counted.
 */
export async function createPlan(opts: Omit<PlanOptions, 'startDate' | 'taken'>): Promise<{ added: number; kept: number }> {
  const data = await loadLearning();
  const start = parseLocalDate(localDate(data.now));
  const from = localDate(start);
  const to = localDate(addDays(start, opts.days - 1));
  return db.transaction('rw', db.planner, db.meta, async () => {
    const there = await db.planner.where('date').aboveOrEqual(from).toArray();
    const old = there.filter((it) => plannerOrigin(it) === 'auto' && !it.done && !it.skipped && !it.movedFrom);
    const kept = there.filter((it) => !old.includes(it) && it.date <= to);
    const taken = new Map<string, number>();
    for (const it of kept) if (!it.skipped) taken.set(it.date, (taken.get(it.date) ?? 0) + (it.minutes ?? 0));
    const items = buildPlan(data, { ...opts, startDate: start, taken });
    await db.planner.bulkDelete(old.map((it) => it.id));
    await db.planner.bulkPut(items);
    await db.meta.put({ key: PLAN_META_KEY, value: { basis: planBasis(data, opts), updatedAt: data.now.toISOString(), why: 'Made from your results so far.' } satisfies PlanMeta });
    return { added: items.length, kept: kept.length };
  });
}

/* ---------- Status ---------- */

export type PlanStatus = 'done' | 'skipped' | 'overdue' | 'pending' | 'rest';
export function planStatus(it: PlannerItem, today = localDate()): PlanStatus {
  if (it.kind === 'rest') return 'rest';
  return it.done ? 'done' : it.skipped ? 'skipped' : it.date < today ? 'overdue' : 'pending';
}

/** How far back unfinished tasks are still offered; older ones stay in the calendar only. */
export const OVERDUE_DAYS = 14;
export function overdueTasks(items: PlannerItem[], now = new Date()): PlannerItem[] {
  const today = localDate(now);
  const from = localDate(addDays(now, -OVERDUE_DAYS));
  return items.filter((it) => it.date >= from && planStatus(it, today) === 'overdue').sort((a, b) => a.date.localeCompare(b.date));
}

/** Moves a task to another day, remembering the day it was first planned for. */
export async function moveTask(it: PlannerItem, date: string): Promise<void> {
  if (date === it.date) return;
  await db.planner.update(it.id, { date, movedFrom: it.movedFrom ?? it.date, skipped: false });
}
export async function setTaskDone(it: PlannerItem, done: boolean): Promise<void> {
  await db.planner.update(it.id, { done, doneAt: done ? new Date().toISOString() : undefined, skipped: false });
}

/* ---------- Adapting ---------- */

export const PLAN_META_KEY = 'planner.auto';
export interface PlanMeta { basis: string; updatedAt: string; why: string }

/** What the plan depends on. When it is unchanged, so is the plan. */
export function planBasis(data: LearningData, opts: Pick<PlanOptions, 'minutesPerDay' | 'restWeekday' | 'sessionMinutes' | 'examDate' | 'startTime'>): string {
  const need = subjectPerformance(data.stats).map((p) => `${p.subject}:${needWeight(p).toFixed(1)}`).join(',');
  const topics = SUBJECTS.map((s) => weakSpots(data.stats, s.id).slice(0, 2).map((w) => w.topic).join('+')).join(',');
  return [need, topics, [...completedLessons(data)].sort().join(','), opts.minutesPerDay, opts.restWeekday, opts.sessionMinutes ?? 25, opts.examDate ?? '', opts.startTime ?? ''].join('|');
}

/** Untouched items the planner made: the only ones it may change. */
export const isAdjustable = (it: PlannerItem, today: string) => plannerOrigin(it) === 'auto' && !it.done && !it.skipped && !it.movedFrom && it.date > today;

function whyChanged(before: string, now: string, data: LearningData): string {
  const [need0, topics0, lessons0] = before.split('|');
  const [need1, topics1, lessons1] = now.split('|');
  if (need0 !== need1) {
    const old = new Map(need0.split(',').map((x) => x.split(':') as [SubjectId, string]));
    const moved = need1.split(',').map((x) => x.split(':') as [SubjectId, string]).map(([id, w]) => ({ id, d: Number(w) - Number(old.get(id) ?? w) })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0];
    const p = subjectPerformance(data.stats).find((x) => x.subject === moved.id);
    if (moved.d && p) return `${SUBJECT_MAP[moved.id].name} is now at ${Math.round(p.accuracy * 100)}%, so it gets ${moved.d > 0 ? 'more' : 'less'} time.`;
  }
  if (topics0 !== topics1) return 'Your weakest topics changed after your latest answers.';
  if (lessons0 !== lessons1) return 'You completed a lesson, so the next one moved up.';
  return 'Your study preferences changed.';
}

/**
 * Rebuilds the planner's own untouched items from tomorrow to the end of the existing plan when the
 * results they were based on have changed. Today's list, finished, skipped, moved and edited items,
 * and everything the examinee added, stay exactly as they are.
 */
export async function adaptPlan(data: LearningData, opts: Omit<PlanOptions, 'days' | 'startDate' | 'taken'>): Promise<PlanMeta | null> {
  const today = localDate(data.now);
  if (!data.planner.some((it) => isAdjustable(it, today))) return null;
  const basis = planBasis(data, opts);
  return db.transaction('rw', db.planner, db.meta, async () => {
    // Read again here: something may have been ticked off or edited since `data` was loaded.
    const planner = await db.planner.toArray();
    const auto = planner.filter((it) => isAdjustable(it, today));
    if (!auto.length) return null;
    const prev = (await db.meta.get(PLAN_META_KEY))?.value as PlanMeta | undefined;
    if (prev?.basis === basis) return null;
    if (!prev) {
      // A plan from before the planner adapted: keep it as it is, and adjust it when results next change.
      await db.meta.put({ key: PLAN_META_KEY, value: { basis, updatedAt: data.now.toISOString(), why: 'Made from your results so far.' } satisfies PlanMeta });
      return null;
    }
    const last = auto.reduce((m, it) => (it.date > m ? it.date : m), today);
    const start = addDays(parseLocalDate(today), 1);
    const taken = new Map<string, number>();
    for (const it of planner) if (!isAdjustable(it, today) && it.date > today && !it.skipped) taken.set(it.date, (taken.get(it.date) ?? 0) + (it.minutes ?? 0));
    const fresh = buildPlan(data, { ...opts, days: daysBetween(start, parseLocalDate(last)) + 1, startDate: start, taken });
    const meta: PlanMeta = { basis, updatedAt: data.now.toISOString(), why: whyChanged(prev.basis, basis, data) };
    await db.planner.bulkDelete(auto.map((it) => it.id));
    await db.planner.bulkPut(fresh);
    await db.meta.put({ key: PLAN_META_KEY, value: meta });
    return meta;
  });
}
