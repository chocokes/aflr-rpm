/**
 * What to do next, from the examinee's own results. One ranked list, shared by the dashboard, the
 * planner, Weakness Analysis, the welcome greeting and HIMMEL, so they never contradict each other.
 */
import { SUBJECTS, SUBJECT_MAP } from '@/data/subjects';
import { overdueCards, waitingCards, type LearningData } from './data';
import { analyzeWeakness, MIN_SUBJECT_ANSWERS, PASS_MARK } from './weakness';
import { subjectPerformance, topicPerformance } from '@/lib/analytics';
import type { Lesson, QuestionStat, StudyTask, SubjectId } from '@/types';

export interface Recommendation {
  id: string;
  title: string;
  /** Why, with the numbers behind it. */
  reason: string;
  minutes: number;
  task: StudyTask;
}

/** Questions whose latest answer was wrong, most often missed first. */
export function openMistakes(stats: QuestionStat[]): QuestionStat[] {
  return stats.filter((s) => s.wrong > 0 && !s.lastCorrect).sort((a, b) => b.wrong - a.wrong || b.lastAnsweredAt.localeCompare(a.lastAnsweredAt));
}

export interface WeakSpot { subject: SubjectId; topic: string; percent: number; total: number }
/** Topics below the passing mark with enough answers, weakest first. */
export function weakSpots(stats: QuestionStat[], subject?: SubjectId): WeakSpot[] {
  return topicPerformance(stats)
    .filter((t) => t.total >= 4 && t.accuracy * 100 < PASS_MARK && (!subject || t.subject === subject))
    .sort((a, b) => a.lower - b.lower)
    .map((t) => ({ subject: t.subject, topic: t.topic, percent: Math.round(t.accuracy * 100), total: t.total }));
}

export function lessonFor(lessons: Lesson[], subject: SubjectId, topic: string): Lesson | undefined {
  return lessons.filter((l) => l.subject === subject && l.topics.includes(topic)).sort((a, b) => a.order - b.order)[0];
}

export const completedLessons = (data: Pick<LearningData, 'progress'>) => new Set(data.progress.filter((p) => p.completedAt).map((p) => p.lessonId));

export function recommend(data: LearningData, limit = 5): Recommendation[] {
  const out: Recommendation[] = [];
  const done = completedLessons(data);
  const analysis = analyzeWeakness(data);
  const perf = subjectPerformance(data.stats);
  const spots = weakSpots(data.stats);
  const mistakes = openMistakes(data.stats);
  const waiting = waitingCards(data.cards, data.now);
  const overdue = overdueCards(data.cards, data.now);
  const add = (r: Recommendation) => { if (!out.some((x) => x.id === r.id)) out.push(r); };

  if (data.inProgress) {
    const left = data.inProgress.answers.filter((a) => a == null).length;
    add({ id: 'resume', title: `Finish “${data.inProgress.config.title}”`, reason: `${left} of ${data.inProgress.questionIds.length} questions still open.`, minutes: Math.max(5, left), task: { type: 'resume', attemptId: data.inProgress.id } });
  }
  if (overdue.length >= 5) add(cardsRec(overdue.length, waiting.length, true));
  if (!analysis) {
    add({ id: 'first-exam', title: 'Take a 20-question practice exam', reason: 'It shows HIMMEL where to start: there are not enough answers yet to find your weak areas.', minutes: 25, task: { type: 'exam', mode: 'random', count: 20 } });
  }
  const spot = spots[0];
  if (spot) {
    const lesson = lessonFor(data.lessons, spot.subject, spot.topic);
    if (lesson && !done.has(lesson.id)) add({ id: `lesson:${lesson.id}`, title: `Study “${lesson.title}”`, reason: `Covers ${spot.topic}, where you are at ${spot.percent}% (${spot.total} answers).`, minutes: lessonMinutes(lesson), task: { type: 'lesson', lessonId: lesson.id } });
    add({ id: `quiz:${spot.subject}:${spot.topic}`, title: `Practice ${spot.topic}`, reason: `Your weakest topic: ${spot.percent}% of ${spot.total} answers correct.`, minutes: 20, task: { type: 'quiz', subject: spot.subject, topic: spot.topic, count: 15 } });
  }
  if (mistakes.length >= 5) {
    const count = Math.min(mistakes.length, 15);
    add({ id: 'mistakes', title: `Answer ${count} missed questions again`, reason: `${mistakes.length} questions were wrong the last time you answered them.`, minutes: count, task: { type: 'mistakes', count } });
  }
  if (waiting.length) add(cardsRec(overdue.length, waiting.length, false));
  // A subject that cannot be judged yet matters more than polishing one that can.
  const untested = analysis ? perf.filter((p) => p.total < MIN_SUBJECT_ANSWERS) : [];
  for (const p of untested) add({ id: `quiz:${p.subject}`, title: `Try ${SUBJECT_MAP[p.subject].name}`, reason: p.total ? `Only ${p.total} answers so far.` : 'Not practised yet.', minutes: 20, task: { type: 'quiz', subject: p.subject, count: 15 } });
  const weakest = analysis?.weakSubjects[0];
  if (weakest) add({ id: `quiz:${weakest.subject}`, title: `Practice ${weakest.name}`, reason: `${weakest.percent}% of ${weakest.total} answers correct, your lowest subject.`, minutes: 25, task: { type: 'quiz', subject: weakest.subject, count: 20 } });
  if (analysis && data.scored.every((a) => a.config.mode !== 'mock-board')) add({ id: 'mock', title: 'Try a mock board exam', reason: 'All four subjects in the board exam’s proportions. You have not taken one yet.', minutes: 240, task: { type: 'exam', mode: 'mock-board', count: 200 } });
  const next = SUBJECTS.flatMap((s) => data.lessons.filter((l) => l.subject === s.id && !done.has(l.id)).sort((a, b) => a.order - b.order).slice(0, 1))
    .sort((a, b) => (perf.find((p) => p.subject === a.subject)?.lower ?? 0) - (perf.find((p) => p.subject === b.subject)?.lower ?? 0))[0];
  if (next) add({ id: `lesson:${next.id}`, title: `Study “${next.title}”`, reason: `Next lesson in ${SUBJECT_MAP[next.subject].name}.`, minutes: lessonMinutes(next), task: { type: 'lesson', lessonId: next.id } });
  add({ id: 'mixed', title: 'Take a mixed practice exam', reason: 'Keeps every subject fresh.', minutes: 25, task: { type: 'exam', mode: 'random', count: 20 } });
  return out.slice(0, limit);
}

/** Reading time with room for notes. */
export const lessonMinutes = (l: Lesson) => Math.max(10, Math.round((l.readingMinutes * 1.5) / 5) * 5);
export const cardMinutes = (n: number) => Math.max(5, Math.min(30, Math.round(n / 2 / 5) * 5));

function cardsRec(overdue: number, waiting: number, urgent: boolean): Recommendation {
  return {
    id: 'cards', title: `Review ${waiting} due ${waiting === 1 ? 'card' : 'cards'}`,
    reason: urgent ? `${overdue} ${overdue === 1 ? 'is' : 'are'} overdue: the longer they wait, the more is forgotten.` : 'Due today by spaced repetition.',
    minutes: cardMinutes(waiting), task: { type: 'flashcards' },
  };
}
