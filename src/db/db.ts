import Dexie, { type Table } from 'dexie';
import type {
  Bookmark, ChatMessage, ChatThread, ExamAttempt, Flashcard, ImportRecord, InstalledModel,
  Lesson, LessonProgress, Note, PlannerItem, Profile, Question, QuestionStat, ReviewLogEntry,
  ReviewOverride, Settings, StudyLogEntry,
} from '@/types';

export interface MetaRow { key: string; value: unknown }
export interface ImportFile { id: string; blob: Blob }

export const DB_NAME = 'aflr-rpm';

/**
 * Schema history
 *  v1 – initial release schema.
 *  v2 – adds the [subject+topic] compound index to questions and questionStats (used by the
 *       weakness engine), and back-fills the `wrong` counter on existing questionStats rows.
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
  }
}

export const db = new AflrDB();

/** Tables that hold the user's personal records (exported in backups). */
export const USER_TABLES = [
  'meta', 'profile', 'settings', 'reviewOverrides', 'attempts', 'questionStats', 'flashcards',
  'notes', 'bookmarks', 'lessonProgress', 'studyLog', 'planner', 'imports', 'chats',
  'chatMessages', 'reviewLog',
] as const;
export type UserTable = (typeof USER_TABLES)[number];

/** Imported/custom questions are user data too (bank questions are re-seeded from /data). */
export const USER_QUESTION_SOURCES = ['import', 'ai', 'custom'] as const;

/**
 * The launch-screen record (has this device completed its first launch?). Kept apart from the
 * onboarding record ('onboarding'), so finishing one never marks the other as done.
 */
export const LAUNCH_META_KEY = 'launch';

/**
 * Meta rows that describe this device rather than the user's study records: the installed study
 * materials ('content…') and the launch-screen record. Restoring a backup never replaces them.
 */
export function isDeviceMetaKey(key: unknown): boolean {
  const k = String(key);
  return k.startsWith('content') || k === LAUNCH_META_KEY;
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const row = await db.meta.get(key);
  return row?.value as T | undefined;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value });
}
