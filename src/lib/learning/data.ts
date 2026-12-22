/**
 * The one set of study records every learning feature reads: the Readiness Score, Weakness
 * Analysis, the planner, XP and badges, the welcome greeting and HIMMEL. Everything comes from
 * what is stored on this device; nothing here is estimated or sent anywhere.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { getAllQuestions } from '@/db/content';
import { activeDatesFrom, submissionDate } from '@/lib/analytics';
import { isMistakeCard } from '@/lib/srs';
import { localDate } from '@/lib/utils';
import type { Difficulty, ExamAttempt, Flashcard, FlashcardReview, Lesson, LessonProgress, PlannerItem, Question, QuestionStat, ReadinessSnapshot, StudyLogEntry, SubjectId } from '@/types';

/** One answered question in a scored exam. Questions left blank are not here: blank is not wrong. */
export interface Answer {
  attemptId: string;
  at: string;
  date: string;
  questionId: string;
  subject: SubjectId;
  topic: string;
  concept: string;
  difficulty: Difficulty;
  correct: boolean;
}

export interface LearningData {
  now: Date;
  /** Submitted exams, oldest first, including unscored practice. */
  attempts: ExamAttempt[];
  /** Submitted exams that count (answer keys checked). */
  scored: ExamAttempt[];
  inProgress?: ExamAttempt;
  answers: Answer[];
  stats: QuestionStat[];
  log: StudyLogEntry[];
  cards: Flashcard[];
  reviews: FlashcardReview[];
  planner: PlannerItem[];
  progress: LessonProgress[];
  lessons: Lesson[];
  snapshots: ReadinessSnapshot[];
  activeDates: Set<string>;
}

type QuestionInfo = Pick<Question, 'id' | 'subject' | 'topic' | 'subtopic' | 'difficulty' | 'answer'>;

/** Every answered question of the scored exams, oldest first, marked as it was at submission. */
export function answersOf(scored: ExamAttempt[], questions: Map<string, QuestionInfo>): Answer[] {
  const out: Answer[] = [];
  for (const a of scored) {
    const own = a.snapshot?.length ? new Map(a.snapshot.map((q) => [q.id, q])) : null;
    const date = submissionDate(a);
    a.questionIds.forEach((id, i) => {
      const chosen = a.answers[i];
      const q = own?.get(id) ?? questions.get(id);
      if (chosen == null || !q) return;
      out.push({
        attemptId: a.id, at: a.submittedAt!, date, questionId: id, subject: q.subject, topic: q.topic, concept: q.subtopic, difficulty: q.difficulty,
        correct: a.marks?.[i] ?? chosen === q.answer,
      });
    });
  }
  return out;
}

export async function loadLearning(now = new Date()): Promise<LearningData> {
  const [all, stats, log, cards, reviews, planner, progress, lessons, snapshots, questions] = await Promise.all([
    db.attempts.toArray(), db.questionStats.toArray(), db.studyLog.toArray(), db.flashcards.toArray(), db.flashcardReviews.toArray(),
    db.planner.toArray(), db.lessonProgress.toArray(), db.lessons.toArray(), db.readiness.orderBy('date').toArray(), getAllQuestions(),
  ]);
  const attempts = all.filter((a) => a.status === 'submitted' && a.result && a.submittedAt).sort((a, b) => a.submittedAt!.localeCompare(b.submittedAt!));
  const scored = attempts.filter((a) => a.config.scored !== false);
  return {
    now, attempts, scored, stats, log, cards, reviews, planner, progress, lessons, snapshots,
    inProgress: all.filter((a) => a.status === 'in-progress').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0],
    answers: answersOf(scored, new Map(questions.map((q) => [q.id, q]))),
    activeDates: activeDatesFrom(log, attempts),
  };
}

/** Live study records: re-read whenever any of them changes. `undefined` until first loaded. */
export function useLearning(): LearningData | undefined {
  return useLiveQuery(() => loadLearning(), []);
}

/** The latest answer to each question up to `until` (a local date): what the examinee knows now. */
export function latestAnswers(data: Pick<LearningData, 'answers' | 'stats'>, until?: string): Pick<Answer, 'questionId' | 'subject' | 'topic' | 'correct' | 'at'>[] {
  const latest = new Map<string, Pick<Answer, 'questionId' | 'subject' | 'topic' | 'correct' | 'at'>>();
  // Answers whose exam is no longer stored still count, through the per-question record.
  if (!until) for (const s of data.stats) if (s.seen > 0) latest.set(s.questionId, { questionId: s.questionId, subject: s.subject, topic: s.topic, correct: s.lastCorrect, at: s.lastAnsweredAt });
  for (const a of data.answers) if (!until || a.date <= until) latest.set(a.questionId, a);
  return [...latest.values()];
}

/** Cards waiting for review: reviewed before, or made from a mistake. New glossary cards are not "waiting". */
export function waitingCards(cards: Flashcard[], at = new Date()): Flashcard[] {
  const t = at.getTime();
  return cards.filter((c) => (c.lastReviewedAt || isMistakeCard(c)) && new Date(c.due).getTime() <= t);
}
/** Waiting since before today. */
export function overdueCards(cards: Flashcard[], now = new Date()): Flashcard[] {
  const today = localDate(now);
  return waitingCards(cards, now).filter((c) => localDate(new Date(c.due)) < today);
}
