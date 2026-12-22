import { SUBJECTS } from '@/data/subjects';
import { addDays, localDate, parseLocalDate } from '@/lib/utils';
import type { ExamAttempt, QuestionStat, StudyLogEntry, SubjectId } from '@/types';

/** Lower bound of the Wilson score interval (95%): penalises accuracies based on few attempts. */
export function wilsonLowerBound(correct: number, total: number, z = 1.96): number {
  if (!total) return 0;
  const p = correct / total;
  const denom = 1 + (z * z) / total;
  const centre = p + (z * z) / (2 * total);
  const margin = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * total)) / total);
  return Math.max(0, (centre - margin) / denom);
}

export interface TopicPerf { subject: SubjectId; topic: string; correct: number; total: number; accuracy: number; lower: number; questions: number }

export function topicPerformance(stats: QuestionStat[]): TopicPerf[] {
  const map = new Map<string, TopicPerf>();
  for (const s of stats) {
    const key = `${s.subject}::${s.topic}`;
    const t = map.get(key) ?? { subject: s.subject, topic: s.topic, correct: 0, total: 0, accuracy: 0, lower: 0, questions: 0 };
    t.correct += s.correct;
    t.total += s.seen;
    t.questions++;
    map.set(key, t);
  }
  for (const t of map.values()) {
    t.accuracy = t.total ? t.correct / t.total : 0;
    t.lower = wilsonLowerBound(t.correct, t.total);
  }
  return [...map.values()];
}

export function subjectPerformance(stats: QuestionStat[]) {
  return SUBJECTS.map((s) => {
    const rows = stats.filter((x) => x.subject === s.id);
    const correct = rows.reduce((n, r) => n + r.correct, 0);
    const total = rows.reduce((n, r) => n + r.seen, 0);
    return { subject: s.id, name: s.short, correct, total, accuracy: total ? correct / total : 0, lower: wilsonLowerBound(correct, total), coverage: rows.length / s.questionTarget };
  });
}

/** Weak topics: enough evidence (>= minAttempts answers) and a low Wilson lower bound. */
export function weakTopics(stats: QuestionStat[], minAttempts = 4, limit = 8): TopicPerf[] {
  return topicPerformance(stats)
    .filter((t) => t.total >= minAttempts && t.accuracy < 0.75)
    .sort((a, b) => a.lower - b.lower)
    .slice(0, limit);
}

export function repeatedMistakes(stats: QuestionStat[], minWrong = 2): QuestionStat[] {
  return stats.filter((s) => s.wrong >= minWrong).sort((a, b) => b.wrong - a.wrong || b.lastAnsweredAt.localeCompare(a.lastAnsweredAt));
}

/** Consecutive days with study activity ending today (or yesterday if nothing logged today yet). */
export function studyStreak(activeDates: Set<string>, today = new Date()): number {
  let d = today;
  if (!activeDates.has(localDate(d))) d = addDays(d, -1);
  let streak = 0;
  while (activeDates.has(localDate(d))) {
    streak++;
    d = addDays(d, -1);
  }
  return streak;
}

export function activeDatesFrom(log: StudyLogEntry[], attempts: ExamAttempt[]): Set<string> {
  const set = new Set<string>();
  for (const l of log) if (l.minutes >= 1 || (l.questions ?? 0) > 0) set.add(l.date);
  for (const a of attempts) if (a.submittedAt) set.add(submissionDate(a));
  return set;
}

/** The local day an exam was submitted: the date recorded then, so travelling to another time zone never moves it. */
export function submissionDate(a: Pick<ExamAttempt, 'submittedAt' | 'submittedOn'>): string {
  return a.submittedOn ?? localDate(new Date(a.submittedAt!));
}

/** The longest run of consecutive study days, and its last day. */
export function longestStreak(activeDates: Set<string>): { days: number; end: string | null } {
  let best = { days: 0, end: null as string | null };
  let run = 0;
  let prev: string | null = null;
  for (const d of [...activeDates].sort()) {
    run = prev && localDate(addDays(parseLocalDate(prev), 1)) === d ? run + 1 : 1;
    if (run > best.days) best = { days: run, end: d };
    prev = d;
  }
  return best;
}

export function minutesByDate(log: StudyLogEntry[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of log) m.set(l.date, (m.get(l.date) ?? 0) + l.minutes);
  return m;
}

export function lastNDays(n: number, today = new Date()): string[] {
  return Array.from({ length: n }, (_, i) => localDate(addDays(today, i - n + 1)));
}

/** Improvement = mean of the later half of scores minus the earlier half (percentage points). */
export function improvementTrend(scores: number[]): number | null {
  if (scores.length < 4) return null;
  const half = Math.floor(scores.length / 2);
  const early = scores.slice(0, half);
  const late = scores.slice(scores.length - half);
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  return Math.round((mean(late) - mean(early)) * 10) / 10;
}

export function weekStart(date = new Date()): string {
  const d = parseLocalDate(localDate(date));
  const day = (d.getDay() + 6) % 7; // Monday = 0
  return localDate(addDays(d, -day));
}
