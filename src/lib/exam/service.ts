import { db } from '@/db/db';
import { getAllQuestions, getQuestionsByIds } from '@/db/content';
import { choiceOrders, selectQuestions } from './generator';
import { scoreAttempt } from './scoring';
import { logStudy } from '@/lib/studyTimer';
import { nowIso, uid } from '@/lib/utils';
import type { ExamAttempt, ExamConfig, QuestionStat } from '@/types';

export async function loadStatsMap(): Promise<Map<string, QuestionStat>> {
  const rows = await db.questionStats.toArray();
  return new Map(rows.map((r) => [r.questionId, r]));
}

export async function createAttempt(config: ExamConfig, seed = Date.now()): Promise<{ attempt: ExamAttempt | null; warnings: string[] }> {
  const [questions, stats] = await Promise.all([getAllQuestions(), loadStatsMap()]);
  const { ids, warnings } = selectQuestions(questions, config, stats, seed);
  if (!ids.length) return { attempt: null, warnings };
  const picked = await getQuestionsByIds(ids);
  const now = nowIso();
  const attempt: ExamAttempt = {
    id: uid('exam'),
    config: { ...config, count: ids.length },
    questionIds: ids,
    choiceOrder: choiceOrders(picked, config.shuffleChoices, seed),
    answers: ids.map(() => null),
    marked: ids.map(() => false),
    currentIndex: 0,
    status: 'in-progress',
    startedAt: now,
    updatedAt: now,
    elapsedMs: 0,
  };
  await db.attempts.put(attempt);
  return { attempt, warnings };
}

/** Autosave: every answer/mark/navigation is written immediately in a transaction. */
export async function saveProgress(id: string, patch: Partial<Pick<ExamAttempt, 'answers' | 'marked' | 'currentIndex' | 'elapsedMs'>>): Promise<void> {
  await db.transaction('rw', db.attempts, async () => {
    const a = await db.attempts.get(id);
    if (!a || a.status !== 'in-progress') return;
    await db.attempts.put({ ...a, ...patch, updatedAt: nowIso() });
  });
}

export async function submitAttempt(id: string): Promise<ExamAttempt> {
  const attempt = await db.attempts.get(id);
  if (!attempt) throw new Error('Exam not found');
  if (attempt.status === 'submitted' && attempt.result) return attempt;
  const qs = await getQuestionsByIds(attempt.questionIds);
  const qmap = new Map(qs.map((q) => [q.id, q]));
  const result = scoreAttempt(attempt, qmap);
  const now = nowIso();
  const done: ExamAttempt = { ...attempt, status: 'submitted', submittedAt: now, updatedAt: now, result };

  await db.transaction('rw', db.attempts, db.questionStats, async () => {
    await db.attempts.put(done);
    const existing = await db.questionStats.bulkGet(attempt.questionIds);
    const updates: QuestionStat[] = [];
    attempt.questionIds.forEach((qid, i) => {
      const q = qmap.get(qid);
      const a = attempt.answers[i];
      if (!q || a == null) return; // unanswered items don't count as "seen" for weakness stats
      const ok = a === q.answer;
      const prev = existing[i];
      updates.push({
        questionId: qid,
        subject: q.subject,
        topic: q.topic,
        seen: (prev?.seen ?? 0) + 1,
        correct: (prev?.correct ?? 0) + (ok ? 1 : 0),
        wrong: (prev?.wrong ?? 0) + (ok ? 0 : 1),
        lastCorrect: ok,
        lastAnsweredAt: now,
      });
    });
    await db.questionStats.bulkPut(updates);
  });
  await logStudy('exam', 0, result.answered);
  return done;
}

export async function abandonAttempt(id: string): Promise<void> {
  await db.attempts.update(id, { status: 'abandoned', updatedAt: nowIso() });
}

export async function latestInProgress(): Promise<ExamAttempt | undefined> {
  const list = await db.attempts.where('status').equals('in-progress').toArray();
  return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}

/** Starts an exam from explicit question ids (e.g. "retake the items I missed"). */
export async function createAttemptFromIds(ids: string[], base: ExamConfig): Promise<ExamAttempt | null> {
  const picked = await getQuestionsByIds(ids);
  if (!picked.length) return null;
  const now = nowIso();
  const seed = Date.now();
  const attempt: ExamAttempt = {
    id: uid('exam'),
    config: { ...base, count: picked.length },
    questionIds: picked.map((q) => q.id),
    choiceOrder: choiceOrders(picked, base.shuffleChoices, seed),
    answers: picked.map(() => null),
    marked: picked.map(() => false),
    currentIndex: 0,
    status: 'in-progress',
    startedAt: now,
    updatedAt: now,
    elapsedMs: 0,
  };
  await db.attempts.put(attempt);
  return attempt;
}
