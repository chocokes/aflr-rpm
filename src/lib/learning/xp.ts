/**
 * XP, levels and badges, worked out from the study records themselves. Each award has a key naming
 * what earned it, so repeating a step, restoring a backup or having two tabs open never pays twice.
 * Nothing here is a task to complete: XP follows from ordinary studying.
 *
 * What earns XP (daily limits in XP_RULES):
 *  - exam: 2 per correct and 1 per wrong answer, each question once a day; +10 for finishing an exam
 *    of 10 or more questions (+40 for a mock board). Nothing for exams clicked through faster than
 *    MIN_MS_PER_ANSWER per answer. Blank answers earn nothing.
 *  - flashcards: 1 per different card reviewed that day.
 *  - planner: 10 per finished plan task, on a day with real study.
 *  - lesson: 15 the first time a lesson is completed, on a day with reading time.
 *  - improvement: 25 when an exam of 20+ mostly new questions beats the best earlier one of its kind by 5 points.
 *  - consistency: 5 per study day, 25 for every 7 days in a row.
 *  - mastery: 100 once per subject, at 80% mastery over 60 different questions.
 */
import { SUBJECTS } from '@/data/subjects';
import { longestStreak, studyStreak, submissionDate } from '@/lib/analytics';
import { headlineScore } from '@/lib/exam/scoring';
import { addDays, localDate, parseLocalDate } from '@/lib/utils';
import type { BadgeId, EarnedBadge, ExamAttempt, SubjectId, XpEvent } from '@/types';
import { latestAnswers, type LearningData } from './data';
import { isFullPractice, mastery } from './readiness';

export const XP_RULES = { examPerDay: 250, cardsPerDay: 40, planTasksPerDay: 4, lessonsPerDay: 4, masteryQuestions: 60, masteryPercent: 80 };
export const MIN_MS_PER_ANSWER = 3000;

export const XP_LABEL: Record<XpEvent['kind'], string> = {
  exam: 'Practice exams', flashcards: 'Flashcards', planner: 'Study plan', lesson: 'Lessons', improvement: 'Improvement', consistency: 'Consistency', mastery: 'Subject mastery',
};

const answeredOf = (a: ExamAttempt) => a.answers.filter((x) => x != null).length;

/** Every award the records support. Saving them is `syncLearning`'s job; amounts for a day only ever grow. */
export function xpFrom(data: Pick<LearningData, 'attempts' | 'reviews' | 'planner' | 'progress' | 'lessons' | 'log' | 'activeDates' | 'answers' | 'stats' | 'now'>): XpEvent[] {
  const out: XpEvent[] = [];
  const at = data.now.toISOString();
  const add = (key: string, date: string, kind: XpEvent['kind'], amount: number, label: string, when = at) => { if (amount > 0) out.push({ key, date, kind, amount, label, at: when }); };

  /* Exams */
  const perDay = new Map<string, { xp: number; questions: Set<string> }>();
  const seenBefore = new Set<string>();
  const best = new Map<string, number>();
  const improvedOn = new Set<string>();
  for (const a of data.attempts) {
    const date = submissionDate(a);
    const day = perDay.get(date) ?? { xp: 0, questions: new Set<string>() };
    perDay.set(date, day);
    const answered = answeredOf(a);
    const honest = answered > 0 && a.elapsedMs / answered >= MIN_MS_PER_ANSWER;
    if (honest) {
      let xp = 0;
      a.questionIds.forEach((id, i) => {
        if (a.answers[i] == null || day.questions.has(id)) return;
        day.questions.add(id);
        xp += a.config.scored !== false && a.marks?.[i] ? 2 : 1;
      });
      if (xp && isFullPractice(a)) xp += a.config.mode === 'mock-board' ? 40 : 10;
      xp = Math.min(xp, XP_RULES.examPerDay - day.xp);
      day.xp += xp;
      add(`exam:${a.id}`, date, 'exam', xp, a.config.title, a.submittedAt);
    }
    if (a.config.scored !== false && isFullPractice(a) && a.result!.total >= 20) {
      const kind = `${a.config.mode}|${[...a.config.subjects].sort().join(',')}`;
      const score = headlineScore(a);
      const before = best.get(kind);
      const fresh = a.questionIds.filter((id) => !seenBefore.has(id)).length / a.questionIds.length;
      if (honest && before != null && score >= before + 5 && fresh >= 0.5 && !improvedOn.has(date)) {
        improvedOn.add(date);
        add(`improve:${a.id}`, date, 'improvement', 25, `Best score yet: ${Math.floor(score)}%`, a.submittedAt);
      }
      best.set(kind, Math.max(before ?? 0, score));
    }
    a.questionIds.forEach((id) => seenBefore.add(id));
  }

  /* Flashcards */
  const cardsOn = new Map<string, Set<string>>();
  for (const r of data.reviews) (cardsOn.get(r.date) ?? cardsOn.set(r.date, new Set()).get(r.date)!).add(r.cardId);
  for (const [date, cards] of cardsOn) add(`cards:${date}`, date, 'flashcards', Math.min(cards.size, XP_RULES.cardsPerDay), `${cards.size} ${cards.size === 1 ? 'card' : 'cards'} reviewed`);

  /* Plan tasks and lessons: only on days with real study */
  const minutes = new Map<string, number>();
  const lessonMinutes = new Map<string, number>();
  const questions = new Map<string, number>();
  for (const l of data.log) {
    minutes.set(l.date, (minutes.get(l.date) ?? 0) + l.minutes);
    questions.set(l.date, (questions.get(l.date) ?? 0) + (l.questions ?? 0));
    if (l.kind === 'lesson') lessonMinutes.set(l.date, (lessonMinutes.get(l.date) ?? 0) + l.minutes);
  }
  const studied = (date: string) => (minutes.get(date) ?? 0) >= 5 || (questions.get(date) ?? 0) >= 5;
  const tasksOn = new Map<string, number>();
  for (const p of data.planner.filter((x) => x.done && x.doneAt && x.kind !== 'rest').sort((a, b) => a.doneAt!.localeCompare(b.doneAt!))) {
    const date = localDate(new Date(p.doneAt!));
    const n = tasksOn.get(date) ?? 0;
    if (n >= XP_RULES.planTasksPerDay || !studied(date)) continue;
    tasksOn.set(date, n + 1);
    add(`plan:${p.id}`, date, 'planner', 10, p.title, p.doneAt);
  }
  const lessonsOn = new Map<string, number>();
  const titles = new Map(data.lessons.map((l) => [l.id, l.title]));
  for (const p of data.progress.filter((x) => x.completedAt).sort((a, b) => a.completedAt!.localeCompare(b.completedAt!))) {
    const date = localDate(new Date(p.completedAt!));
    const n = lessonsOn.get(date) ?? 0;
    // About a minute and a half of reading for each lesson claimed that day.
    if (n >= XP_RULES.lessonsPerDay || (lessonMinutes.get(date) ?? 0) < 1.5 * (n + 1)) continue;
    lessonsOn.set(date, n + 1);
    add(`lesson:${p.lessonId}`, date, 'lesson', 15, titles.get(p.lessonId) ?? 'Lesson completed', p.completedAt);
  }

  /* Consistency */
  let run = 0;
  let prev: string | null = null;
  for (const d of [...data.activeDates].sort()) {
    run = prev && localDate(addDays(parseLocalDate(prev), 1)) === d ? run + 1 : 1;
    prev = d;
    add(`day:${d}`, d, 'consistency', 5, 'Study day');
    if (run % 7 === 0) add(`streak:${d}`, d, 'consistency', 25, `${run} study days in a row`);
  }

  /* Subject mastery */
  for (const m of subjectMastery(data)) {
    if (m.questions >= XP_RULES.masteryQuestions && m.percent >= XP_RULES.masteryPercent) add(`mastery:${m.subject}`, localDate(data.now), 'mastery', 100, `${m.name} mastered`);
  }
  return out;
}

export function subjectMastery(data: Pick<LearningData, 'answers' | 'stats'>): { subject: SubjectId; name: string; questions: number; percent: number }[] {
  const latest = latestAnswers(data);
  return SUBJECTS.map((s) => {
    const rows = latest.filter((a) => a.subject === s.id);
    return { subject: s.id, name: s.name, questions: rows.length, percent: rows.length ? Math.floor(mastery(rows.filter((a) => a.correct).length, rows.length)) : 0 };
  });
}

/* ---------- Levels ---------- */

/** XP needed to reach a level: 0, 100, 300, 600, 1000, … (each level takes 100 more than the last). */
export const xpForLevel = (level: number) => 50 * (level - 1) * level;
const TITLES: [number, string][] = [[20, 'Master Reviewer'], [15, 'Expert Reviewer'], [10, 'Advanced Reviewer'], [7, 'Skilled Reviewer'], [4, 'Focused Reviewer'], [2, 'Steady Reviewer'], [1, 'New Reviewer']];

export interface LevelInfo { level: number; title: string; total: number; into: number; size: number; toNext: number; percent: number }
export function levelFor(total: number): LevelInfo {
  let level = 1;
  while (xpForLevel(level + 1) <= total) level++;
  const into = total - xpForLevel(level);
  const size = xpForLevel(level + 1) - xpForLevel(level);
  return { level, title: TITLES.find(([l]) => level >= l)![1], total, into, size, toNext: size - into, percent: (into / size) * 100 };
}

/* ---------- Badges ---------- */

export const BADGE_NAME: Record<BadgeId, string> = {
  'first-exam': 'First Practice Exam', 'first-100': 'First 100 Questions', 'flashcard-beginner': 'Flashcard Beginner', 'consistent-learner': 'Consistent Learner',
  'seven-day-streak': 'Seven-Day Study Streak', 'subject-master': 'Subject Master', 'improvement-champion': 'Improvement Champion', 'mock-finisher': 'Mock Exam Finisher',
};

export interface BadgeProgress { id: BadgeId; name: string; how: string; value: number; target: number; unit: string; met: boolean; detail: string }

/** Where the records stand for each badge. A badge is met only when its own condition is. */
export function badgeProgress(data: Pick<LearningData, 'attempts' | 'scored' | 'reviews' | 'activeDates' | 'answers' | 'stats'>): BadgeProgress[] {
  const real = data.attempts.filter((a) => answeredOf(a) >= 5);
  const answered = data.attempts.reduce((n, a) => n + answeredOf(a), 0);
  const longest = longestStreak(data.activeDates);
  const busiest = busiestWindow(data.activeDates, 28);
  const subjects = subjectMastery(data).sort((a, b) => Number(b.questions >= 60) - Number(a.questions >= 60) || b.percent - a.percent);
  const top = subjects[0];
  const topMet = !!top && top.questions >= 60 && top.percent >= 85;
  const comparable = data.scored.filter(isFullPractice).map(headlineScore);
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const gain = comparable.length >= 6 ? Math.floor(mean(comparable.slice(-3)) - mean(comparable.slice(0, 3))) : 0;
  const mocks = data.scored.filter((a) => a.config.mode === 'mock-board' && a.result!.answered / a.result!.total >= 0.9);
  const make = (id: BadgeId, how: string, value: number, target: number, unit: string, detail: string, met = value >= target): BadgeProgress => ({ id, name: BADGE_NAME[id], how, value: met ? Math.max(value, target) : Math.min(value, target), target, unit, met, detail });
  return [
    make('first-exam', 'Finish a practice exam with at least 5 questions answered.', real.length ? 1 : 0, 1, 'exam', real[0]?.config.title ?? ''),
    make('first-100', 'Answer 100 exam questions.', answered, 100, 'questions', `${answered} questions answered`),
    make('flashcard-beginner', 'Review flashcards 25 times.', data.reviews.length, 25, 'reviews', `${data.reviews.length} card reviews`),
    make('consistent-learner', 'Study on 12 days within any 4 weeks.', busiest, 12, 'days', `${busiest} study days within 4 weeks`),
    make('seven-day-streak', 'Study 7 days in a row.', longest.days, 7, 'days', `${longest.days} days in a row`),
    make('subject-master', 'Reach 85% mastery in a subject over 60 different questions.', top && top.questions >= 60 ? top.percent : 0, 85, '% mastery', top ? `${top.name}: ${top.percent}% over ${top.questions} questions` : '', topMet),
    make('improvement-champion', 'Average 10 points more in your last 3 exams than in your first 3 (6 or more scored exams).', Math.max(0, gain), 10, 'points', `${gain} points higher`),
    make('mock-finisher', 'Finish a full mock board exam with at least 90% of it answered.', mocks.length ? 1 : 0, 1, 'mock board', mocks[0] ? `${mocks[0].result!.total} items` : ''),
  ];
}

/** Most study days inside any window of `days` days. */
function busiestWindow(dates: Set<string>, days: number): number {
  const sorted = [...dates].sort();
  let best = 0;
  for (let i = 0, j = 0; j < sorted.length; j++) {
    while (sorted[i] <= localDate(addDays(parseLocalDate(sorted[j]), -days))) i++;
    best = Math.max(best, j - i + 1);
  }
  return best;
}

export function newBadges(progress: BadgeProgress[], have: Set<string>, at: string): EarnedBadge[] {
  return progress.filter((b) => b.met && !have.has(b.id)).map((b) => ({ id: b.id, earnedAt: at, detail: b.detail }));
}

export const currentStreak = (data: Pick<LearningData, 'activeDates' | 'now'>) => studyStreak(data.activeDates, data.now);
