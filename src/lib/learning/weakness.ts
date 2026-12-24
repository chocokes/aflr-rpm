/**
 * Weakness analysis: what the examinee's own answers show, calculated on this device. HIMMEL (AI)
 * only puts these results into words; he never calculates or changes them.
 *
 * Blank answers are not counted as wrong anywhere here. Small samples are never called a weakness:
 * a subject needs MIN_SUBJECT_ANSWERS answers and a topic MIN_TOPIC_ANSWERS.
 */
import { SUBJECT_MAP } from '@/data/subjects';
import { repeatedMistakes, subjectPerformance, topicPerformance, type TopicPerf } from '@/lib/analytics';
import type { ExamAttempt, QuestionStat, SubjectId } from '@/types';
import type { Answer, LearningData } from './data';

export const MIN_ANSWERS = 20;
export const MIN_SUBJECT_ANSWERS = 8;
export const MIN_TOPIC_ANSWERS = 4;
export const MIN_TREND_ANSWERS = 30;
/** The board's passing average: below it, a subject or topic needs work. */
export const PASS_MARK = 75;
/** A change smaller than this many points is called steady. */
export const STEADY_POINTS = 5;

export const NOT_ENOUGH_DATA = 'Not enough study data yet. Complete more practice questions or examinations so Himmel can analyze your learning progress.';

export interface SubjectLine { subject: SubjectId; name: string; percent: number; correct: number; total: number; lower: number }
export interface TopicLine { subject: SubjectId; topic: string; percent: number; correct: number; total: number }
export interface ConceptLine { subject: SubjectId; topic: string; concept: string; wrong: number; total: number }
export interface TrendLine { earlier: number; later: number; change: number; direction: 'up' | 'down' | 'steady'; answers: number }

export interface WeaknessAnalysis {
  answered: number;
  exams: number;
  percent: number;
  /** All subjects with enough answers, weakest first. */
  subjects: SubjectLine[];
  weakSubjects: SubjectLine[];
  strongSubjects: SubjectLine[];
  /** Subjects without enough answers to judge. */
  untested: SubjectId[];
  weakTopics: TopicLine[];
  strongTopics: TopicLine[];
  /** Concepts missed most often (two or more wrong answers). */
  concepts: ConceptLine[];
  /** Questions answered wrong two or more times. */
  repeated: QuestionStat[];
  /** Latest answer wrong: still to be corrected. */
  openMistakes: number;
  trend: TrendLine | null;
  subjectTrends: Partial<Record<SubjectId, TrendLine>>;
  /** Few answers: described as a first look. */
  firstLook: boolean;
}

const pct = (c: number, t: number) => Math.round((c / t) * 100);
const line = (t: TopicPerf): TopicLine => ({ subject: t.subject, topic: t.topic, percent: pct(t.correct, t.total), correct: t.correct, total: t.total });

/** Later half of the answers against the earlier half, in percentage points. */
export function answerTrend(answers: Pick<Answer, 'correct'>[], min = MIN_TREND_ANSWERS): TrendLine | null {
  if (answers.length < min) return null;
  const half = Math.floor(answers.length / 2);
  const share = (rows: Pick<Answer, 'correct'>[]) => Math.round((rows.filter((a) => a.correct).length / rows.length) * 100);
  const earlier = share(answers.slice(0, half));
  const later = share(answers.slice(-half));
  const change = later - earlier;
  return { earlier, later, change, direction: change >= STEADY_POINTS ? 'up' : change <= -STEADY_POINTS ? 'down' : 'steady', answers: answers.length };
}

/** Whether any topic has enough answers to be called weak or strong. Without one, "no weak topics" would be a guess. */
export const topicsJudged = (a: Pick<WeaknessAnalysis, 'weakTopics' | 'strongTopics'>) => a.weakTopics.length + a.strongTopics.length > 0;

export const answeredCount = (stats: QuestionStat[]) => stats.reduce((n, s) => n + s.seen, 0);

/** null when there is not enough data for a fair analysis. */
export function analyzeWeakness(data: Pick<LearningData, 'stats' | 'answers'> & { scored: ExamAttempt[] }): WeaknessAnalysis | null {
  const { stats, answers, scored } = data;
  const answered = answeredCount(stats);
  if (answered < MIN_ANSWERS) return null;
  const correct = stats.reduce((n, s) => n + s.correct, 0);

  const perf = subjectPerformance(stats);
  const subjects: SubjectLine[] = perf
    .filter((s) => s.total >= MIN_SUBJECT_ANSWERS)
    .map((s) => ({ subject: s.subject, name: SUBJECT_MAP[s.subject].name, percent: pct(s.correct, s.total), correct: s.correct, total: s.total, lower: s.lower }))
    .sort((a, b) => a.percent - b.percent || b.total - a.total);

  const topics = topicPerformance(stats).filter((t) => t.total >= MIN_TOPIC_ANSWERS);
  const concepts = new Map<string, ConceptLine>();
  for (const a of answers) {
    if (!a.concept) continue;
    const key = `${a.subject}::${a.topic}::${a.concept}`;
    const c = concepts.get(key) ?? { subject: a.subject, topic: a.topic, concept: a.concept, wrong: 0, total: 0 };
    c.total++;
    if (!a.correct) c.wrong++;
    concepts.set(key, c);
  }
  const subjectTrends: WeaknessAnalysis['subjectTrends'] = {};
  for (const s of subjects) {
    const t = answerTrend(answers.filter((a) => a.subject === s.subject));
    if (t) subjectTrends[s.subject] = t;
  }

  return {
    answered, exams: scored.length, percent: pct(correct, answered), subjects,
    weakSubjects: subjects.filter((s) => s.percent < PASS_MARK),
    strongSubjects: subjects.filter((s) => s.percent >= PASS_MARK).sort((a, b) => b.percent - a.percent),
    untested: perf.filter((s) => s.total < MIN_SUBJECT_ANSWERS).map((s) => s.subject),
    // Ranked by the lower bound, so 2 of 8 comes before 1 of 4.
    weakTopics: topics.filter((t) => t.accuracy * 100 < PASS_MARK).sort((a, b) => a.lower - b.lower).slice(0, 8).map(line),
    strongTopics: topics.filter((t) => t.accuracy * 100 >= PASS_MARK).sort((a, b) => b.lower - a.lower).slice(0, 6).map(line),
    concepts: [...concepts.values()].filter((c) => c.wrong >= 2).sort((a, b) => b.wrong - a.wrong || b.wrong / b.total - a.wrong / a.total).slice(0, 8),
    repeated: repeatedMistakes(stats),
    openMistakes: stats.filter((s) => s.wrong > 0 && !s.lastCorrect).length,
    trend: answerTrend(answers),
    subjectTrends,
    firstLook: answered < 60,
  };
}

/** Enough new answers since an explanation was written for it to be worth writing again. */
export function hasNewData(answeredThen: number, answeredNow: number): boolean {
  return answeredNow - answeredThen >= Math.max(10, Math.round(answeredThen * 0.1));
}
