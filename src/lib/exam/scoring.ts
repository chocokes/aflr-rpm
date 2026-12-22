import { PRC_PASSING, SUBJECT_MAP } from '@/data/subjects';
import type { ExamAttempt, ExamResult, Question, SubjectId } from '@/types';

/**
 * Scores an attempt entirely on-device. Unanswered items count as incorrect (as on the board exam).
 * Multi-subject exams also get a PRC-style weighted general average using the official weights.
 */
export function scoreAttempt(attempt: Pick<ExamAttempt, 'questionIds' | 'answers' | 'config' | 'elapsedMs'>, questions: Map<string, Question>): ExamResult {
  let correct = 0;
  let answered = 0;
  let total = 0;
  const bySubject: ExamResult['bySubject'] = {};
  const byTopic: ExamResult['byTopic'] = {};

  attempt.questionIds.forEach((id, i) => {
    const q = questions.get(id);
    if (!q) return; // question removed from bank since the attempt started
    total++;
    const a = attempt.answers[i];
    const ok = a != null && a === q.answer;
    if (a != null) answered++;
    if (ok) correct++;
    const s = (bySubject[q.subject] ??= { correct: 0, total: 0, percent: 0 });
    s.total++;
    if (ok) s.correct++;
    const t = (byTopic[`${q.subject}::${q.topic}`] ??= { subject: q.subject, correct: 0, total: 0 });
    t.total++;
    if (ok) t.correct++;
  });

  for (const s of Object.values(bySubject)) s!.percent = s!.total ? round2((s!.correct / s!.total) * 100) : 0;
  const percent = total ? round2((correct / total) * 100) : 0;
  const subjects = Object.keys(bySubject) as SubjectId[];

  let weightedAverage: number | undefined;
  // Not for Reviewer Import exams: their subject mix is the reviewer's, so the PRC weights do not apply.
  if (subjects.length > 1 && attempt.config.mode !== 'reviewer-import') {
    const wSum = subjects.reduce((n, s) => n + SUBJECT_MAP[s].prcWeight, 0);
    weightedAverage = round2(subjects.reduce((n, s) => n + SUBJECT_MAP[s].prcWeight * bySubject[s]!.percent, 0) / wSum);
  }

  let passed: boolean;
  let passRule: string;
  let failedSubjects: SubjectId[] = [];
  if (attempt.config.mode === 'mock-board') {
    failedSubjects = subjects.filter((s) => bySubject[s]!.percent < PRC_PASSING.subjectFloor);
    passed = (weightedAverage ?? percent) >= PRC_PASSING.weightedAverage && failedSubjects.length === 0;
    passRule = `RA 10029 §18: weighted general average ≥ ${PRC_PASSING.weightedAverage}% with no subject below ${PRC_PASSING.subjectFloor}%`;
  } else {
    passed = percent >= attempt.config.passingPercent;
    passRule = `Score ≥ ${attempt.config.passingPercent}%`;
  }

  return { correct, total, answered, percent, bySubject, byTopic, weightedAverage, passed, passRule, failedSubjects, durationMs: attempt.elapsedMs };
}

/**
 * The one score shown for an exam everywhere (results, history, dashboard, analytics, reports):
 * the figure its pass rule uses. Mock boards pass on the PRC weighted average, all others on the
 * share of correct answers.
 */
export function headlineScore(a: Pick<ExamAttempt, 'config' | 'result'>): number {
  if (!a.result) return 0;
  return a.config.mode === 'mock-board' ? a.result.weightedAverage ?? a.result.percent : a.result.percent;
}

/** headlineScore as shown: a whole percent, except that a score just under its passing mark is never rounded up to it (74.7%, not 75%). */
export function scoreText(a: Pick<ExamAttempt, 'config' | 'result'>): string {
  const s = headlineScore(a);
  return `${!a.result?.passed && Math.round(s) > s ? Math.floor(s * 10) / 10 : Math.round(s)}%`;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
