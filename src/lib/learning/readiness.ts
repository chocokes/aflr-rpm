/**
 * RPm Readiness Score: how far preparation has come, from 0 to 100, worked out on this device from
 * the examinee's own exam answers. It is not a prediction of passing the board exam.
 *
 * Score = weighted average of six parts (READINESS_WEIGHTS), each 0–100:
 *  - subjects (45): mastery of the four subjects, weighted as on the board exam (40/20/20/20).
 *    Mastery = share correct on the latest answer to each different question, pulled towards 50%
 *    while there are few answers (`mastery`), so answering the same items again adds nothing.
 *  - topics (20): the same mastery for every topic of the outline; a topic with fewer than
 *    MIN_TOPIC_ANSWERS answered questions counts as 0 because it is still untested.
 *  - recent (20): share correct over the last RECENT_ANSWERS answers.
 *  - exams (5): practice exams finished in the last 60 days (8 for full marks) and mock boards (2).
 *  - consistency (5): study days in the last 14 (10 for full marks).
 *  - improvement (5): later answers against earlier ones; left out (its weight shared by the other
 *    parts) until there are MIN_IMPROVEMENT_ANSWERS.
 * Activity alone can add 15 points at most: without correct answers the score stays low.
 *
 * While any subject's mastery is below SUBJECT_FLOOR the score is held at FLOOR_CAP, because the
 * board exam also needs every subject at 60% or more (RA 10029, section 18).
 */
import { PRC_PASSING, SUBJECTS } from '@/data/subjects';
import { submissionDate } from '@/lib/analytics';
import { addDays, clamp, localDate, parseLocalDate } from '@/lib/utils';
import type { ExamAttempt, ReadinessPart, ReadinessSnapshot, SubjectId } from '@/types';
import { latestAnswers, type LearningData } from './data';

export const READINESS_WEIGHTS: Record<ReadinessPart, number> = { subjects: 45, topics: 20, recent: 20, exams: 5, consistency: 5, improvement: 5 };
export const READINESS_NEEDS = { exams: 2, answered: 50, perSubject: 5 };
export const MIN_TOPIC_ANSWERS = 3;
export const RECENT_ANSWERS = 100;
export const MIN_IMPROVEMENT_ANSWERS = 40;
export const SUBJECT_FLOOR = PRC_PASSING.subjectFloor;
export const FLOOR_CAP = 74;

export const PART_LABEL: Record<ReadinessPart, string> = {
  subjects: 'Subject mastery', topics: 'Topic mastery', recent: 'Recent answers', exams: 'Practice exams', consistency: 'Study consistency', improvement: 'Improvement',
};

export type ReadinessLevel = 'Needs More Preparation' | 'Developing' | 'Improving' | 'Strong Preparation' | 'Excellent Preparation';
export function readinessLevel(score: number): ReadinessLevel {
  return score >= 90 ? 'Excellent Preparation' : score >= 75 ? 'Strong Preparation' : score >= 60 ? 'Improving' : score >= 40 ? 'Developing' : 'Needs More Preparation';
}

/** Share correct (0–100), pulled towards 50% while there are few answers. */
export function mastery(correct: number, total: number): number {
  return ((correct + 2) / (total + 4)) * 100;
}

/** A practice exam that was really taken: at least 10 questions, at least 80% of them answered. */
export function isFullPractice(a: ExamAttempt): boolean {
  return !!a.result && a.result.total >= 10 && a.result.answered / a.result.total >= 0.8;
}

export interface ReadinessNeed { label: string; have: number; need: number }
export type Readiness =
  | { ready: false; needs: ReadinessNeed[]; answered: number; exams: number }
  | {
    ready: true; score: number; level: ReadinessLevel; parts: Partial<Record<ReadinessPart, number>>;
    subjects: Record<SubjectId, { mastery: number; answered: number }>;
    strongest: SubjectId; weakest: SubjectId;
    /** The score is held at FLOOR_CAP by these subjects. */
    heldBy: SubjectId[];
    answered: number; exams: number;
  };

/** The score at the end of `until` (a local date; default today). */
export function computeReadiness(data: Pick<LearningData, 'answers' | 'stats' | 'scored' | 'activeDates' | 'now'>, until?: string): Readiness {
  const end = until ?? localDate(data.now);
  const latest = latestAnswers(data, until);
  const answers = until ? data.answers.filter((a) => a.date <= until) : data.answers;
  const exams = data.scored.filter((a) => submissionDate(a) <= end);
  const per = SUBJECTS.map((s) => {
    const rows = latest.filter((a) => a.subject === s.id);
    return { s, rows, correct: rows.filter((a) => a.correct).length };
  });

  const needs: ReadinessNeed[] = [
    { label: 'scored practice exams', have: exams.length, need: READINESS_NEEDS.exams },
    { label: 'different questions answered', have: latest.length, need: READINESS_NEEDS.answered },
    ...per.map((p) => ({ label: `${p.s.short} questions answered`, have: p.rows.length, need: READINESS_NEEDS.perSubject })),
  ].filter((n) => n.have < n.need);
  if (needs.length) return { ready: false, needs, answered: latest.length, exams: exams.length };

  const subjects = Object.fromEntries(per.map((p) => [p.s.id, { mastery: mastery(p.correct, p.rows.length), answered: p.rows.length }])) as Record<SubjectId, { mastery: number; answered: number }>;
  const weightSum = SUBJECTS.reduce((n, s) => n + s.prcWeight, 0);
  const parts: Partial<Record<ReadinessPart, number>> = {};
  parts.subjects = SUBJECTS.reduce((n, s) => n + s.prcWeight * subjects[s.id].mastery, 0) / weightSum;

  parts.topics = per.reduce((sum, p) => {
    const targets = p.s.topics.reduce((n, t) => n + t.target, 0);
    const inSubject = p.s.topics.reduce((n, t) => {
      const rows = p.rows.filter((a) => a.topic === t.name);
      return n + (rows.length >= MIN_TOPIC_ANSWERS ? t.target * mastery(rows.filter((a) => a.correct).length, rows.length) : 0);
    }, 0) / targets;
    return sum + p.s.prcWeight * inSubject;
  }, 0) / weightSum;

  const recent = answers.slice(-RECENT_ANSWERS);
  if (recent.length) parts.recent = percentCorrect(recent);

  const since60 = localDate(addDays(parseLocalDate(end), -59));
  const full = exams.filter((a) => submissionDate(a) >= since60 && isFullPractice(a));
  parts.exams = 60 * Math.min(1, full.length / 8) + 40 * Math.min(1, full.filter((a) => a.config.mode === 'mock-board').length / 2);

  const since14 = localDate(addDays(parseLocalDate(end), -13));
  parts.consistency = 100 * Math.min(1, [...data.activeDates].filter((d) => d >= since14 && d <= end).length / 10);

  const window = answers.filter((a) => a.date >= since60);
  if (window.length >= MIN_IMPROVEMENT_ANSWERS) {
    const half = Math.floor(window.length / 2);
    const early = percentCorrect(window.slice(0, half));
    const late = percentCorrect(window.slice(-half));
    // No change = 50. Already at 85% or more there is little left to improve, which is not held against anyone.
    parts.improvement = late >= 85 ? 100 : clamp(50 + (late - early) * 2.5, 0, 100);
  }

  const used = Object.entries(parts) as [ReadinessPart, number][];
  const raw = used.reduce((n, [k, v]) => n + READINESS_WEIGHTS[k] * v, 0) / used.reduce((n, [k]) => n + READINESS_WEIGHTS[k], 0);
  const heldBy = raw > FLOOR_CAP ? SUBJECTS.filter((s) => subjects[s.id].mastery < SUBJECT_FLOOR).map((s) => s.id) : [];
  const score = Math.round(clamp(heldBy.length ? FLOOR_CAP : raw, 0, 100));
  const ranked = [...SUBJECTS].sort((a, b) => subjects[b.id].mastery - subjects[a.id].mastery);
  return {
    ready: true, score, level: readinessLevel(score), subjects, heldBy, strongest: ranked[0].id, weakest: ranked[ranked.length - 1].id,
    parts: Object.fromEntries(used.map(([k, v]) => [k, Math.round(v)])), answered: latest.length, exams: exams.length,
  };
}

const percentCorrect = (rows: { correct: boolean }[]) => (rows.filter((a) => a.correct).length / rows.length) * 100;

export function toSnapshot(r: Readiness, date: string, at: string): ReadinessSnapshot | null {
  if (!r.ready) return null;
  return {
    date, at, score: r.score, parts: r.parts, answered: r.answered, exams: r.exams,
    subjects: Object.fromEntries(SUBJECTS.map((s) => [s.id, Math.round(r.subjects[s.id].mastery)])),
  };
}

/**
 * Results for earlier exam days that have none yet, worked out from the answers given up to each of
 * those days. Real history from before the score existed (or from a restored backup), not a guess.
 */
export function missingSnapshots(data: LearningData, days = 120): ReadinessSnapshot[] {
  const today = localDate(data.now);
  const from = localDate(addDays(data.now, -days));
  const have = new Set(data.snapshots.map((s) => s.date));
  const dates = [...new Set(data.scored.map(submissionDate))].filter((d) => d >= from && d < today && !have.has(d));
  return dates.map((d) => toSnapshot(computeReadiness(data, d), d, data.now.toISOString())).filter((s): s is ReadinessSnapshot => !!s);
}

export interface ReadinessChange {
  /** The latest result from an earlier day. */
  previous: ReadinessSnapshot | null;
  /** Points gained or lost since the previous result, a week ago and a month ago. */
  since: number | null;
  week: number | null;
  month: number | null;
}
/** Compares today's score with saved results. A period with no result old enough stays null. */
export function readinessChange(score: number, snapshots: ReadinessSnapshot[], now: Date): ReadinessChange {
  const today = localDate(now);
  const earlier = snapshots.filter((s) => s.date < today).sort((a, b) => a.date.localeCompare(b.date));
  // The last result on or before the start of the period.
  const at = (days: number) => earlier.filter((s) => s.date <= localDate(addDays(now, -days))).pop();
  const diff = (s?: ReadinessSnapshot) => (s ? score - s.score : null);
  const previous = earlier[earlier.length - 1] ?? null;
  return { previous, since: diff(previous ?? undefined), week: diff(at(7)), month: diff(at(30)) };
}

/** The score just before and just after one exam, from the answers given up to then. */
export function readinessAround(data: LearningData, attempt: Pick<ExamAttempt, 'id' | 'submittedAt'>): { before: Readiness; after: Readiness } {
  const at = attempt.submittedAt ?? '';
  const upTo = (keep: (id: string, when: string) => boolean) => computeReadiness({
    ...data, answers: data.answers.filter((a) => keep(a.attemptId, a.at)), scored: data.scored.filter((a) => keep(a.id, a.submittedAt!)),
  }, localDate(new Date(at)));
  return { before: upTo((id, when) => id !== attempt.id && when <= at), after: upTo((_id, when) => when <= at) };
}
