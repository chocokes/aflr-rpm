import { db } from '@/db/db';
import { getAllQuestions, getQuestionsByIds } from '@/db/content';
import { choiceOrders, selectQuestions } from './generator';
import { scoreAttempt } from './scoring';
import { answerKeyNotes, eligiblePool, pickReviewerQuestions, reviewerOrder } from './reviewer';
import { logStudy } from '@/lib/studyTimer';
import { cardsFromExam } from '@/lib/learning/cards';
import { localDate, nowIso, uid } from '@/lib/utils';
import type { ExamAttempt, ExamConfig, ImportRecord, Question, QuestionStat } from '@/types';

/** Unscored practice (unverified answer keys) never counts towards scores, analytics or weakness stats. */
export const isScored = (a: Pick<ExamAttempt, 'config'>) => a.config.scored !== false;

/**
 * The questions of an attempt: the copy taken when it started (Reviewer Import exams), else the
 * current questions. The copy keeps an exam whole if its reviewer is deleted later.
 */
export async function attemptQuestions(attempt: Pick<ExamAttempt, 'questionIds' | 'snapshot'>): Promise<Question[]> {
  if (attempt.snapshot?.length) {
    const byId = new Map(attempt.snapshot.map((q) => [q.id, q]));
    return attempt.questionIds.map((id) => byId.get(id)).filter((q): q is Question => !!q);
  }
  return getQuestionsByIds(attempt.questionIds);
}

export async function loadStatsMap(): Promise<Map<string, QuestionStat>> {
  const rows = await db.questionStats.toArray();
  return new Map(rows.map((r) => [r.questionId, r]));
}

export async function createAttempt(config: ExamConfig, seed = Date.now()): Promise<{ attempt: ExamAttempt | null; warnings: string[] }> {
  if (config.mode === 'reviewer-import') return createReviewerAttempt(config, seed);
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

/**
 * Reviewer Import Examination: only the saved questions of the chosen reviewers, exactly as saved
 * (wording, choices in their original order, answer key, explanation). Never the built-in bank,
 * never more questions than are eligible. The imported records are only read.
 */
export async function createReviewerAttempt(config: ExamConfig, seed = Date.now()): Promise<{ attempt: ExamAttempt | null; warnings: string[] }> {
  const importIds = config.importIds ?? [];
  const answerKeys = config.answerKeys ?? 'verified';
  const [questions, imports] = await Promise.all([getAllQuestions(), db.imports.bulkGet(importIds)]);
  const present = imports.filter((r): r is ImportRecord => !!r);
  const pool = eligiblePool(questions, { importIds: present.map((r) => r.id), answerKeys, subjects: config.subjects, topics: config.topics });
  const warnings: string[] = [];
  if (present.length < importIds.length) warnings.push('One of the chosen reviewers is no longer on this device and was left out.');
  if (!pool.length) return { attempt: null, warnings: [...warnings, 'No eligible questions in the chosen reviewers.'] };
  const ordered = reviewerOrder(pool, present, importIds);
  const picked = pickReviewerQuestions(ordered, config.count, config.questionOrder ?? 'random', seed);
  if (picked.length < config.count) warnings.push(`Only ${picked.length} eligible questions are available (you asked for ${config.count}).`);
  const scored = answerKeys !== 'all';
  const now = nowIso();
  const attempt: ExamAttempt = {
    id: uid('exam'),
    config: { ...config, importIds, answerKeys, scored, shuffleChoices: false, includeImported: true, count: picked.length },
    questionIds: picked.map((q) => q.id),
    // Original choice order, as in the reviewer.
    choiceOrder: picked.map((q) => q.choices.map((_, i) => i)),
    answers: picked.map(() => null),
    marked: picked.map(() => false),
    currentIndex: 0,
    status: 'in-progress',
    startedAt: now,
    updatedAt: now,
    elapsedMs: 0,
    snapshot: picked.map((q) => structuredClone(q)),
    keyNotes: answerKeyNotes(picked, present),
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
  const qs = await attemptQuestions(attempt);
  const qmap = new Map(qs.map((q) => [q.id, q]));
  const result = scoreAttempt(attempt, qmap);
  const now = nowIso();
  const marks = attempt.questionIds.map((qid, i) => {
    const q = qmap.get(qid);
    const a = attempt.answers[i];
    return !q || a == null ? null : a === q.answer;
  });
  const done: ExamAttempt = { ...attempt, status: 'submitted', submittedAt: now, submittedOn: localDate(), updatedAt: now, result, marks };
  // Only from checked answer keys: a card must never teach a wrong answer.
  const makeCards = isScored(attempt) && (await db.settings.get('app'))?.autoFlashcards !== false;

  // The same exam can be open in two tabs: the first submission counts, the second only reads it.
  const already = await db.transaction('rw', db.attempts, db.questionStats, db.flashcards, async () => {
    const cur = await db.attempts.get(id);
    if (cur?.status === 'submitted' && cur.result) return cur;
    await db.attempts.put(done);
    if (!isScored(attempt)) return null; // unverified answer keys: practice only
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
    if (makeCards) await db.flashcards.bulkPut(cardsFromExam(attempt, qmap, await db.flashcards.toArray(), now).cards);
    return null;
  });
  if (already) return already;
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

/**
 * Starts an exam from explicit question ids (e.g. "retake the items I missed"). With `from`, the
 * questions come from that attempt's own copy (a Reviewer Import exam), which it keeps.
 */
export async function createAttemptFromIds(ids: string[], base: ExamConfig, from?: Pick<ExamAttempt, 'snapshot' | 'keyNotes'>): Promise<ExamAttempt | null> {
  const picked = from?.snapshot?.length ? await attemptQuestions({ questionIds: ids, snapshot: from.snapshot }) : await getQuestionsByIds(ids);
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
    ...(from?.snapshot?.length ? { snapshot: picked.map((q) => structuredClone(q)), keyNotes: from.keyNotes } : {}),
  };
  await db.attempts.put(attempt);
  return attempt;
}
