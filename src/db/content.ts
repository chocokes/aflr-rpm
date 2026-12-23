import { db, getMeta, setMeta } from './db';
import type { Flashcard, Lesson, Question, ReviewOverride } from '@/types';
import { normalizeText } from '@/lib/utils';
import { withQuestion } from '@/lib/learning/cards';

export interface ContentManifest {
  version: string;
  generatedAt: string;
  questions: string;
  lessons: string;
  counts: { questions: number; lessons: number; bySubject: Record<string, number> };
  /** Uncompressed byte sizes of the content files (absent in manifests built before v0.9). */
  bytes?: { questions: number; lessons: number };
}

/** A real initialisation step; `fraction` is how much of that step is done (when measurable). */
export type ContentStep = 'check' | 'download' | 'save';
export type ContentProgress = (step: ContentStep, fraction?: number) => void;

/**
 * Reads a JSON response while counting bytes, so the first launch can show real download progress.
 * `expected` is the uncompressed size from the manifest (the stream yields decompressed bytes).
 */
async function readJsonWithProgress<T>(res: Response, expected: number | undefined, onBytes: (n: number) => void): Promise<T> {
  if (!res.body || !expected) return (await res.json()) as T;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    onBytes(received);
  }
  const all = new Uint8Array(received);
  let offset = 0;
  for (const c of chunks) { all.set(c, offset); offset += c.byteLength; }
  return JSON.parse(new TextDecoder().decode(all)) as T;
}

const ALLOWED_POOL_STATUSES = new Set(['VERIFIED', 'AI_GENERATED']);

let manifestCache: ContentManifest | null = null;

/** `timeoutMs`: give up on a connection that never answers. */
export async function fetchManifest(timeoutMs?: number): Promise<ContentManifest> {
  const stop = new AbortController();
  const timer = timeoutMs ? setTimeout(() => stop.abort(new Error('The connection did not answer in time')), timeoutMs) : undefined;
  try {
    return await readManifest(stop.signal);
  } finally { clearTimeout(timer); }
}

async function readManifest(signal: AbortSignal): Promise<ContentManifest> {
  const res = await fetch('/data/manifest.json', { cache: 'no-cache', signal });
  if (!res.ok) throw new Error(`Content manifest unavailable (${res.status})`);
  manifestCache = (await res.json()) as ContentManifest;
  return manifestCache;
}

/**
 * Seeds (or upgrades) the built-in lessons and question bank into IndexedDB.
 * User data (attempts, stats, reviews, imported questions, flashcard progress) is never touched.
 * Works offline once the service worker has cached /data/*.
 * `checkMs`: how long an app that already has its study materials waits to hear about newer ones.
 */
export async function ensureContent(onProgress?: ContentProgress, checkMs = 6000): Promise<{ version: string; updated: boolean }> {
  onProgress?.('check');
  const current = await getMeta<string>('contentVersion');
  let manifest: ContentManifest;
  try {
    // With the study materials already installed, a dead connection must not hold up the app.
    manifest = await fetchManifest(current ? checkMs : 30_000);
  } catch (err) {
    if (current) return { version: current, updated: false }; // offline but already seeded
    throw err;
  }
  const bankCount = await db.questions.where('source').equals('bank').count();
  if (current === manifest.version && bankCount === manifest.counts.questions) {
    return { version: current, updated: false };
  }
  onProgress?.('download', 0);
  const sizes = manifest.bytes;
  const total = sizes ? sizes.questions + sizes.lessons : 0;
  const got = { questions: 0, lessons: 0 };
  const tick = (key: keyof typeof got) => (n: number) => {
    got[key] = n;
    if (total) onProgress?.('download', Math.min(1, (got.questions + got.lessons) / total));
  };
  const [questions, lessons] = await Promise.all([
    fetch(manifest.questions).then((r) => {
      if (!r.ok) throw new Error(`Question bank unavailable (${r.status})`);
      return readJsonWithProgress<Question[]>(r, sizes?.questions, tick('questions'));
    }),
    fetch(manifest.lessons).then((r) => {
      if (!r.ok) throw new Error(`Lessons unavailable (${r.status})`);
      return readJsonWithProgress<Lesson[]>(r, sizes?.lessons, tick('lessons'));
    }),
  ]);
  onProgress?.('download', 1);
  if (questions.length !== manifest.counts.questions) {
    throw new Error(`Question bank integrity check failed: expected ${manifest.counts.questions}, got ${questions.length}`);
  }
  onProgress?.('save');
  await db.transaction('rw', [db.questions, db.lessons, db.flashcards, db.meta], async () => {
    const ids = new Set(questions.map((q) => q.id));
    const oldBank = await db.questions.where('source').equals('bank').primaryKeys();
    await db.questions.bulkDelete(oldBank.filter((id) => !ids.has(id)));
    await db.questions.bulkPut(questions.map((q) => ({ ...q, contentVersion: manifest.version })));
    await db.lessons.clear();
    await db.lessons.bulkPut(lessons);
    await db.flashcards.bulkPut(await glossaryCardsToAdd(lessons));
    // Cards made from mistakes follow corrections to their questions; their schedule is kept.
    const byId = new Map(questions.map((q) => [q.id, q]));
    const linked = await db.flashcards.filter((c) => !!c.questionId && byId.has(c.questionId)).toArray();
    await db.flashcards.bulkPut(linked.map((c) => withQuestion(c, byId.get(c.questionId!)!)));
    await db.meta.put({ key: 'contentVersion', value: manifest.version });
  });
  invalidateQuestionCache();
  return { version: manifest.version, updated: true };
}

/** Glossary flashcards from lesson key terms; existing cards keep their spaced-repetition state. */
async function glossaryCardsToAdd(lessons: Lesson[]): Promise<Flashcard[]> {
  const now = new Date().toISOString();
  const existing = new Set(await db.flashcards.where('source').equals('glossary').primaryKeys());
  const cards: Flashcard[] = [];
  for (const l of lessons) {
    for (const t of l.keyTerms) {
      const id = `gl-${normalizeText(t.term).replace(/\s+/g, '-').slice(0, 60)}`;
      if (existing.has(id)) continue;
      existing.add(id);
      cards.push({
        id, front: t.term, back: t.definition, subject: l.subject, topic: l.topics[0], source: 'glossary',
        ease: 2.5, interval: 0, reps: 0, lapses: 0, due: now, confidence: [], createdAt: now,
      });
    }
  }
  return cards;
}

/* ---------- Effective question access (bank + imports + review overrides) ---------- */

let questionCache: Question[] | null = null;

export function invalidateQuestionCache() {
  questionCache = null;
}

export function applyOverride(q: Question, o?: ReviewOverride): Question {
  if (!o) return q;
  return {
    ...q,
    status: o.status ?? q.status,
    topic: o.topic ?? q.topic,
    subtopic: o.subtopic ?? q.subtopic,
    reviewedAt: o.reviewedAt,
    validation: { ...(q.validation ?? { structural: true, humanReviewed: false }), humanReviewed: o.status === 'VERIFIED' || o.status === 'REJECTED' || q.validation?.humanReviewed === true },
  };
}

export async function getAllQuestions(): Promise<Question[]> {
  if (questionCache) return questionCache;
  const [qs, overrides] = await Promise.all([db.questions.toArray(), db.reviewOverrides.toArray()]);
  const byId = new Map(overrides.map((o) => [o.questionId, o]));
  questionCache = qs.map((q) => applyOverride(q, byId.get(q.id)));
  return questionCache;
}

/** Questions eligible for exams: validated bank items + (optionally) reviewed imports. */
export function isExamEligible(q: Question, includeUnreviewedImports: boolean): boolean {
  if (q.status === 'REJECTED' || q.status === 'DRAFT') return false;
  if (ALLOWED_POOL_STATUSES.has(q.status)) return true;
  return includeUnreviewedImports && q.status === 'REVIEW_REQUIRED' && q.source !== 'bank';
}

/**
 * Questions for the board-style mock: only built-in items whose answer was checked against a
 * reference (or recomputed), or that a person verified. Everything else stays in practice modes,
 * where its status is shown.
 */
export function isMockEligible(q: Question): boolean {
  if (q.source !== 'bank' || !isExamEligible(q, false)) return false;
  return q.status === 'VERIFIED' || q.validation?.audit?.status === 'verified';
}

export async function getQuestionsByIds(ids: string[]): Promise<Question[]> {
  const all = await getAllQuestions();
  const map = new Map(all.map((q) => [q.id, q]));
  return ids.map((id) => map.get(id)).filter((q): q is Question => !!q);
}

export async function getContentVersion(): Promise<string | undefined> {
  return getMeta<string>('contentVersion');
}

export async function markContentSeen(version: string) {
  await setMeta('contentVersionSeen', version);
}
