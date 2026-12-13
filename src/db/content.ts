import { db, getMeta, setMeta } from './db';
import type { Flashcard, Lesson, Question, ReviewOverride } from '@/types';
import { normalizeText } from '@/lib/utils';

export interface ContentManifest {
  version: string;
  generatedAt: string;
  questions: string;
  lessons: string;
  counts: { questions: number; lessons: number; bySubject: Record<string, number> };
}

const ALLOWED_POOL_STATUSES = new Set(['VERIFIED', 'AI_GENERATED']);

let manifestCache: ContentManifest | null = null;

export async function fetchManifest(): Promise<ContentManifest> {
  const res = await fetch('/data/manifest.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Content manifest unavailable (${res.status})`);
  manifestCache = (await res.json()) as ContentManifest;
  return manifestCache;
}

/**
 * Seeds (or upgrades) the built-in lessons and question bank into IndexedDB.
 * User data (attempts, stats, reviews, imported questions, flashcard progress) is never touched.
 * Works offline once the service worker has cached /data/*.
 */
export async function ensureContent(onStatus?: (s: string) => void): Promise<{ version: string; updated: boolean }> {
  const current = await getMeta<string>('contentVersion');
  let manifest: ContentManifest;
  try {
    manifest = await fetchManifest();
  } catch (err) {
    if (current) return { version: current, updated: false }; // offline but already seeded
    throw err;
  }
  const bankCount = await db.questions.where('source').equals('bank').count();
  if (current === manifest.version && bankCount === manifest.counts.questions) {
    return { version: current, updated: false };
  }
  onStatus?.('Downloading study materials…');
  const [questions, lessons] = await Promise.all([
    fetch(manifest.questions).then((r) => {
      if (!r.ok) throw new Error(`Question bank unavailable (${r.status})`);
      return r.json() as Promise<Question[]>;
    }),
    fetch(manifest.lessons).then((r) => {
      if (!r.ok) throw new Error(`Lessons unavailable (${r.status})`);
      return r.json() as Promise<Lesson[]>;
    }),
  ]);
  if (questions.length !== manifest.counts.questions) {
    throw new Error(`Question bank integrity check failed: expected ${manifest.counts.questions}, got ${questions.length}`);
  }
  onStatus?.('Saving to this device…');
  await db.transaction('rw', [db.questions, db.lessons, db.flashcards, db.meta], async () => {
    const ids = new Set(questions.map((q) => q.id));
    const oldBank = await db.questions.where('source').equals('bank').primaryKeys();
    await db.questions.bulkDelete(oldBank.filter((id) => !ids.has(id)));
    await db.questions.bulkPut(questions.map((q) => ({ ...q, contentVersion: manifest.version })));
    await db.lessons.clear();
    await db.lessons.bulkPut(lessons);
    await db.flashcards.bulkPut(await glossaryCardsToAdd(lessons));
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
