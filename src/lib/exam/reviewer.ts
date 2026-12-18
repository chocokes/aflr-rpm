/**
 * Reviewer Import Examination: exams built only from the questions the examinee extracted and
 * saved with Reviewer Import (db.questions, source 'import'). Nothing here generates, rewrites or
 * re-keys a question: the stem, the choices (in their original order), the answer key and the
 * explanation are used exactly as saved. The built-in question bank is never mixed in.
 *
 * Answer keys:
 *  - verified: the examinee ticked "I checked the answer is correct" when saving, or verified the
 *    item later in Content Review (status VERIFIED). Only these are used in a scored exam.
 *  - review required: saved without that check (status REVIEW_REQUIRED). Used only in unscored
 *    practice, and marked as such on every screen.
 *  - excluded: rejected or draft items, and any record that is incomplete or damaged (no stem,
 *    fewer than two choices, an answer that points at no choice).
 */
import { SUBJECT_MAP } from '@/data/subjects';
import { seededRandom, shuffle } from '@/lib/utils';
import type { ExamConfig, ImportCandidate, ImportRecord, Question, SubjectId } from '@/types';

export type KeyStatus = 'verified' | 'review' | 'excluded';

/** Whether an imported question can be used, and with which kind of answer key. */
export function keyStatus(q: Question): KeyStatus {
  if (q.status === 'REJECTED' || q.status === 'DRAFT') return 'excluded';
  if (!isIntact(q)) return 'excluded';
  return q.status === 'VERIFIED' ? 'verified' : 'review';
}

/** A saved question record that is complete enough to be asked and scored. */
export function isIntact(q: Partial<Question> | null | undefined): q is Question {
  if (!q || typeof q.stem !== 'string' || !q.stem.trim()) return false;
  if (!Array.isArray(q.choices) || q.choices.length < 2 || q.choices.some((c) => typeof c !== 'string' || !c.trim())) return false;
  if (!Number.isInteger(q.answer) || (q.answer as number) < 0 || (q.answer as number) >= q.choices.length) return false;
  return !!q.subject && !!SUBJECT_MAP[q.subject as SubjectId];
}

export interface ReviewerSource {
  importId: string;
  fileName: string;
  createdAt: string;
  /** Questions saved from this reviewer that are still in the database. */
  saved: number;
  verified: number;
  needsReview: number;
  /** Saved but not usable (rejected, draft, or an incomplete record). */
  excluded: number;
  subjects: SubjectId[];
  topics: { subject: SubjectId; topic: string; count: number }[];
}

export interface SourceList {
  /** Reviewers with at least one usable saved question, newest first. */
  sources: ReviewerSource[];
  /** Imports that exist but have no usable saved question yet (not offered as sources). */
  emptyImports: number;
  /** Saved imported questions whose import record was deleted (kept by the examinee, not offered). */
  orphanQuestions: number;
}

/** Groups the saved imported questions by reviewer. Damaged import records are skipped, never thrown on. */
export function listReviewerSources(imports: readonly unknown[], questions: readonly Question[]): SourceList {
  const records = imports.filter(isImportRecord);
  const known = new Set(records.map((r) => r.id));
  const byImport = new Map<string, Question[]>();
  let orphanQuestions = 0;
  for (const q of questions) {
    if (q?.source !== 'import' || !q.importId) continue;
    if (!known.has(q.importId)) { orphanQuestions++; continue; }
    const list = byImport.get(q.importId) ?? [];
    list.push(q);
    byImport.set(q.importId, list);
  }
  const sources: ReviewerSource[] = [];
  let emptyImports = 0;
  for (const r of records) {
    const qs = byImport.get(r.id) ?? [];
    const counts = { verified: 0, review: 0, excluded: 0 };
    const topics = new Map<string, { subject: SubjectId; topic: string; count: number }>();
    for (const q of qs) {
      const k = keyStatus(q);
      counts[k]++;
      if (k === 'excluded') continue;
      const key = `${q.subject}::${q.topic}`;
      const t = topics.get(key) ?? { subject: q.subject, topic: q.topic || 'Imported', count: 0 };
      t.count++;
      topics.set(key, t);
    }
    if (counts.verified + counts.review === 0) { emptyImports++; continue; }
    const topicList = [...topics.values()].sort((a, b) => a.subject.localeCompare(b.subject) || a.topic.localeCompare(b.topic));
    sources.push({
      importId: r.id,
      fileName: r.fileName || 'Untitled reviewer',
      createdAt: r.createdAt || '',
      saved: qs.length,
      verified: counts.verified,
      needsReview: counts.review,
      excluded: counts.excluded,
      subjects: [...new Set(topicList.map((t) => t.subject))],
      topics: topicList,
    });
  }
  sources.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { sources, emptyImports, orphanQuestions };
}

function isImportRecord(r: unknown): r is ImportRecord {
  return !!r && typeof r === 'object' && typeof (r as ImportRecord).id === 'string' && !!(r as ImportRecord).id;
}

export interface PoolFilter {
  importIds: readonly string[];
  answerKeys: 'verified' | 'all';
  subjects?: readonly SubjectId[];
  /** `${subject}::${topic}` keys. */
  topics?: readonly string[];
}

/** The questions an exam with these settings can use. Only saved imports from the chosen reviewers. */
export function eligiblePool(questions: readonly Question[], f: PoolFilter): Question[] {
  const ids = new Set(f.importIds);
  const subjects = new Set(f.subjects ?? []);
  const topics = new Set(f.topics ?? []);
  return questions.filter((q) => {
    if (q.source !== 'import' || !q.importId || !ids.has(q.importId)) return false;
    const k = keyStatus(q);
    if (k === 'excluded' || (k === 'review' && f.answerKeys !== 'all')) return false;
    if (subjects.size && !subjects.has(q.subject)) return false;
    if (topics.size && !topics.has(`${q.subject}::${q.topic}`)) return false;
    return true;
  });
}

/**
 * The order questions appear in their reviewers: the reviewers in the order chosen, then each
 * question's position in its file (the import's candidate list), then page.
 */
export function reviewerOrder(pool: readonly Question[], imports: readonly ImportRecord[], importIds: readonly string[]): Question[] {
  const position = new Map<string, number>();
  for (const r of imports) (r.candidateList ?? []).forEach((c, i) => { if (c.questionId) position.set(c.questionId, i); });
  const rank = new Map(importIds.map((id, i) => [id, i]));
  return [...pool].sort((a, b) =>
    (rank.get(a.importId!) ?? 0) - (rank.get(b.importId!) ?? 0) ||
    (position.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (position.get(b.id) ?? Number.MAX_SAFE_INTEGER) ||
    (a.page ?? 0) - (b.page ?? 0) ||
    a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

/** Picks `count` questions (never more than the pool), shuffled or in reviewer order. */
export function pickReviewerQuestions(ordered: readonly Question[], count: number, order: 'random' | 'sequential', seed: number): Question[] {
  const n = Math.max(0, Math.min(ordered.length, Math.floor(count)));
  if (order === 'sequential') return ordered.slice(0, n);
  return shuffle(ordered, seededRandom(seed)).slice(0, n);
}

/**
 * A note shown with the answer when the reviewer itself had no clear key for the item, so the
 * answer was chosen while importing. Read from the import's own record of what was found.
 */
export function answerKeyNote(candidate: ImportCandidate | undefined): string | undefined {
  if (!candidate) return undefined;
  const answerFlag = candidate.flags?.find((f) => /answer/i.test(f));
  if (!candidate.answerSource) return 'The reviewer had no answer key for this item: the answer was chosen while importing.';
  if (answerFlag) return `Answer key flagged while importing: ${answerFlag}`;
  return undefined;
}

export function answerKeyNotes(questions: readonly Question[], imports: readonly ImportRecord[]): Record<string, string> {
  const byQuestion = new Map<string, ImportCandidate>();
  for (const r of imports) for (const c of r.candidateList ?? []) if (c.questionId) byQuestion.set(c.questionId, c);
  const out: Record<string, string> = {};
  for (const q of questions) {
    const note = answerKeyNote(byQuestion.get(q.id));
    if (note) out[q.id] = note;
  }
  return out;
}

/** Settings check before starting. Returns a message to show, or null when the exam can start. */
export function checkReviewerConfig(c: ExamConfig, available: number): string | null {
  if (!c.importIds?.length) return 'Choose at least one imported reviewer.';
  if (available === 0) return c.answerKeys === 'all'
    ? 'The chosen reviewers have no usable saved questions with these filters.'
    : 'No question in the chosen reviewers has a verified answer key with these filters. Verify answer keys in Reviewer Import or Content Review, or choose unscored practice.';
  if (c.count < 1) return 'Choose at least one question.';
  if (c.count > available) return `Only ${available} eligible questions are available.`;
  return null;
}
