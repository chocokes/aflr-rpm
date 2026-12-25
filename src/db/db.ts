import Dexie, { type Table } from 'dexie';
import type {
  Bookmark, ChatMessage, ChatThread, EarnedBadge, ExamAttempt, Flashcard, FlashcardReview, ImportRecord, InstalledModel,
  Lesson, LessonProgress, Note, PlannerItem, Profile, Question, QuestionStat, ReadinessSnapshot, ReviewLogEntry,
  ReviewOverride, SavedAnalysis, Settings, StudyLogEntry, XpEvent,
} from '@/types';
import { localDate } from '@/lib/utils';

export interface MetaRow { key: string; value: unknown }
export interface ImportFile { id: string; blob: Blob }

export const DB_NAME = 'aflr-rpm';

/**
 * Schema history
 *  v1 – initial release schema.
 *  v2 – adds the [subject+topic] compound index to questions and questionStats (used by the
 *       weakness engine), and back-fills the `wrong` counter on existing questionStats rows.
 *  v3 – learning records: flashcardReviews, readiness, xpEvents, badges, analyses. Submitted exams
 *       get their marks and local submission date frozen; nothing existing is removed or renamed.
 * Never edit an existing version block; add a new one with an upgrade() instead.
 */
export const SCHEMA_V1: Record<string, string> = {
  meta: 'key',
  profile: 'id',
  settings: 'id',
  questions: 'id, subject, topic, difficulty, status, source, importId',
  reviewOverrides: 'questionId, status',
  lessons: 'id, subject, order',
  attempts: 'id, status, startedAt, submittedAt',
  questionStats: 'questionId, subject, topic, lastAnsweredAt',
  flashcards: 'id, due, subject, source',
  notes: 'id, updatedAt, *tags, linkedId',
  bookmarks: 'id, type, refId, createdAt',
  lessonProgress: 'lessonId, subject, completedAt',
  studyLog: '++id, date, kind',
  planner: 'id, date, kind',
  imports: 'id, createdAt',
  importFiles: 'id',
  chats: 'id, updatedAt',
  chatMessages: 'id, threadId, createdAt',
  reviewLog: '++id, questionId, at',
  aiModels: 'id, status',
};

export const SCHEMA_V2: Record<string, string> = {
  ...SCHEMA_V1,
  questions: 'id, subject, topic, difficulty, status, source, importId, [subject+topic]',
  questionStats: 'questionId, subject, topic, lastAnsweredAt, [subject+topic]',
};

export const SCHEMA_V3: Record<string, string> = {
  ...SCHEMA_V2,
  flashcardReviews: 'id, cardId, date, at',
  readiness: 'date',
  xpEvents: 'key, date, kind',
  badges: 'id, earnedAt',
  analyses: 'id, createdAt',
};

/** Adds to a submitted exam what v3 records at submission: its marks and its local date. */
export function freezeAttempt(a: ExamAttempt, answerOf: (questionId: string) => number | undefined): void {
  if (a.status !== 'submitted') return;
  if (!a.submittedOn && a.submittedAt) a.submittedOn = localDate(new Date(a.submittedAt));
  if (!a.marks) {
    const own = new Map((a.snapshot ?? []).map((q) => [q.id, q.answer]));
    a.marks = a.questionIds.map((id, i) => {
      const chosen = a.answers[i];
      const key = own.get(id) ?? answerOf(id);
      return chosen == null || key == null ? null : chosen === key;
    });
  }
}

/** Items the planner of earlier versions made (they had no `origin`): recognised by its fixed titles, if never retimed by hand. */
export function plannerOrigin(it: Pick<PlannerItem, 'origin' | 'title' | 'time'>): 'auto' | 'manual' {
  if (it.origin) return it.origin;
  return !it.time && /^(Study [\w-]+( [\w-]+)*: lessons \+ flashcards|Practice quiz: .+|Weekly mixed exam \(50 items, timed\)|Rest day — recharge, sleep well, light review only)$/.test(it.title) ? 'auto' : 'manual';
}

export class AflrDB extends Dexie {
  meta!: Table<MetaRow, string>;
  profile!: Table<Profile, string>;
  settings!: Table<Settings, string>;
  questions!: Table<Question, string>;
  reviewOverrides!: Table<ReviewOverride, string>;
  lessons!: Table<Lesson, string>;
  attempts!: Table<ExamAttempt, string>;
  questionStats!: Table<QuestionStat, string>;
  flashcards!: Table<Flashcard, string>;
  notes!: Table<Note, string>;
  bookmarks!: Table<Bookmark, string>;
  lessonProgress!: Table<LessonProgress, string>;
  studyLog!: Table<StudyLogEntry, number>;
  planner!: Table<PlannerItem, string>;
  imports!: Table<ImportRecord, string>;
  importFiles!: Table<ImportFile, string>;
  chats!: Table<ChatThread, string>;
  chatMessages!: Table<ChatMessage, string>;
  reviewLog!: Table<ReviewLogEntry, number>;
  aiModels!: Table<InstalledModel, string>;
  flashcardReviews!: Table<FlashcardReview, string>;
  readiness!: Table<ReadinessSnapshot, string>;
  xpEvents!: Table<XpEvent, string>;
  badges!: Table<EarnedBadge, string>;
  analyses!: Table<SavedAnalysis, string>;

  constructor(name = DB_NAME) {
    super(name);
    this.version(1).stores(SCHEMA_V1);
    this.version(2)
      .stores(SCHEMA_V2)
      .upgrade(async (tx) => {
        await tx
          .table('questionStats')
          .toCollection()
          .modify((row: Partial<QuestionStat>) => {
            if (typeof row.wrong !== 'number') row.wrong = Math.max(0, (row.seen ?? 0) - (row.correct ?? 0));
          });
      });
    this.version(3)
      .stores(SCHEMA_V3)
      .upgrade(async (tx) => {
        const keys = new Map<string, number>();
        await tx.table('questions').toCollection().each((q: Question) => { keys.set(q.id, q.answer); });
        await tx.table('attempts').toCollection().modify((a: ExamAttempt) => { freezeAttempt(a, (id) => keys.get(id)); });
        await tx.table('planner').toCollection().modify((it: PlannerItem) => { it.origin = plannerOrigin(it); });
      });
  }
}

export const db = new AflrDB();

/** Tables that hold the user's personal records (exported in backups). */
export const USER_TABLES = [
  'meta', 'profile', 'settings', 'reviewOverrides', 'attempts', 'questionStats', 'flashcards',
  'notes', 'bookmarks', 'lessonProgress', 'studyLog', 'planner', 'imports', 'chats',
  'chatMessages', 'reviewLog', 'flashcardReviews', 'readiness', 'xpEvents', 'badges', 'analyses',
] as const;
export type UserTable = (typeof USER_TABLES)[number];

/** Imported/custom questions are user data too (bank questions are re-seeded from /data). */
export const USER_QUESTION_SOURCES = ['import', 'ai', 'custom'] as const;

/**
 * The launch-screen record (has this device completed its first launch?). Kept apart from the
 * onboarding record ('onboarding'), so finishing one never marks the other as done.
 */
export const LAUNCH_META_KEY = 'launch';

/** The browser recommendation's record (src/browser/record.ts). It describes this browser only. */
export const BROWSER_META_KEY = 'browserReminder';

/**
 * Changes whenever the study records are wiped or replaced. An update of XP, badges and readiness
 * that started before that reads the old records, and must not write its result afterwards.
 */
export const RECORDS_EPOCH_KEY = 'recordsEpoch';
export const newRecordsEpoch = () => db.meta.put({ key: RECORDS_EPOCH_KEY, value: `${Date.now()}-${Math.random()}` });

/**
 * Meta rows that describe this device rather than the user's study records: the installed study
 * materials ('content…'), the launch-screen record, the browser record and the records epoch.
 * Restoring a backup never replaces them.
 */
export function isDeviceMetaKey(key: unknown): boolean {
  const k = String(key);
  return k.startsWith('content') || k === LAUNCH_META_KEY || k === BROWSER_META_KEY || k === RECORDS_EPOCH_KEY;
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const row = await db.meta.get(key);
  return row?.value as T | undefined;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value });
}
