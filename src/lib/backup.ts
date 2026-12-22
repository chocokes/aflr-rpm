import { db, isDeviceMetaKey, newRecordsEpoch, USER_QUESTION_SOURCES, USER_TABLES, type UserTable } from '@/db/db';
import { invalidateQuestionCache } from '@/db/content';
import { invalidateKnowledge } from '@/ai/rag';
import type { Question, ReviewLogEntry, StudyLogEntry } from '@/types';

/**
 * Backup format
 *  Plain:     { format, version, schemaVersion, createdAt, encrypted:false, sha256, payload }
 *  Encrypted: { format, version, schemaVersion, createdAt, encrypted:true, kdf, cipher, data }
 *             where data = base64(AES-GCM(JSON.stringify({ sha256, payload })))
 * `sha256` is computed over JSON.stringify(payload) and re-checked on import, so truncated or
 * edited files are rejected before anything is written. Imports run in one IndexedDB transaction:
 * if any row fails, nothing changes.
 */
export const BACKUP_FORMAT = 'aflr-rpm-backup';
export const BACKUP_VERSION = 1;
const PBKDF2_ITERATIONS = 310_000;

export interface BackupPayload {
  tables: Partial<Record<UserTable, unknown[]>>;
  userQuestions: Question[];
  counts: Record<string, number>;
}
interface PlainBackup { format: string; version: number; schemaVersion: number; createdAt: string; encrypted: false; sha256: string; payload: BackupPayload }
interface EncryptedBackup {
  format: string; version: number; schemaVersion: number; createdAt: string; encrypted: true;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-GCM'; iv: string };
  data: string;
}
export type BackupFile = PlainBackup | EncryptedBackup;

const KEY_FIELD: Record<UserTable, string> = {
  meta: 'key', profile: 'id', settings: 'id', reviewOverrides: 'questionId', attempts: 'id', questionStats: 'questionId',
  flashcards: 'id', notes: 'id', bookmarks: 'id', lessonProgress: 'lessonId', studyLog: 'date', planner: 'id', imports: 'id',
  chats: 'id', chatMessages: 'id', reviewLog: 'questionId', flashcardReviews: 'id', readiness: 'date', xpEvents: 'key', badges: 'id', analyses: 'id',
};

/* ---------- encoding helpers ---------- */
const enc = new TextEncoder();
const dec = new TextDecoder();
function toB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/* ---------- export ---------- */
export async function collectPayload(): Promise<BackupPayload> {
  const tables: BackupPayload['tables'] = {};
  const counts: Record<string, number> = {};
  await db.transaction('r', [...USER_TABLES.map((t) => db.table(t)), db.questions], async () => {
    for (const t of USER_TABLES) {
      const rows = await db.table(t).toArray();
      tables[t] = rows;
      counts[t] = rows.length;
    }
  });
  const userQuestions = await db.questions.where('source').anyOf([...USER_QUESTION_SOURCES]).toArray();
  counts.userQuestions = userQuestions.length;
  return { tables, userQuestions, counts };
}

export async function createBackup(passphrase?: string): Promise<{ blob: Blob; fileName: string; counts: Record<string, number> }> {
  const payload = await collectPayload();
  const json = JSON.stringify(payload);
  const sha256 = await sha256Hex(json);
  const createdAt = new Date().toISOString();
  const head = { format: BACKUP_FORMAT, version: BACKUP_VERSION, schemaVersion: db.verno, createdAt };
  let file: BackupFile;
  if (passphrase) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(passphrase, salt, PBKDF2_ITERATIONS);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify({ sha256, payload })));
    file = { ...head, encrypted: true, kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: PBKDF2_ITERATIONS, salt: toB64(salt) }, cipher: { name: 'AES-GCM', iv: toB64(iv) }, data: toB64(ct) };
  } else {
    file = { ...head, encrypted: false, sha256, payload };
  }
  const stamp = createdAt.slice(0, 16).replace(/[:T]/g, '-');
  return {
    blob: new Blob([JSON.stringify(file)], { type: 'application/json' }),
    fileName: `aflr-rpm-backup-${stamp}${passphrase ? '-encrypted' : ''}.json`,
    counts: payload.counts,
  };
}

/* ---------- import ---------- */
export class BackupError extends Error {
  constructor(message: string) { super(message); this.name = 'BackupError'; }
}

export function parseBackupFile(text: string): BackupFile {
  let obj: unknown;
  try { obj = JSON.parse(text); } catch { throw new BackupError('This file is not valid JSON. It may be damaged or not an AFLR RPm backup.'); }
  const f = obj as Partial<BackupFile>;
  if (!f || f.format !== BACKUP_FORMAT) throw new BackupError('This is not an AFLR RPm backup file.');
  if (typeof f.version !== 'number' || f.version > BACKUP_VERSION) throw new BackupError('This backup was made by a newer version of AFLR RPm. Update the app first.');
  if (typeof f.schemaVersion !== 'number' || f.schemaVersion > db.verno) throw new BackupError('This backup uses a newer database version. Update the app first.');
  return f as BackupFile;
}

/** Decrypts (if needed), checks the SHA-256 and validates structure. Writes nothing. */
export async function openBackup(file: BackupFile, passphrase?: string): Promise<BackupPayload> {
  let sha: string;
  let payload: BackupPayload;
  if (file.encrypted) {
    if (!passphrase) throw new BackupError('This backup is encrypted. Enter its passphrase.');
    try {
      const key = await deriveKey(passphrase, fromB64(file.kdf.salt), file.kdf.iterations);
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(file.cipher.iv) }, key, fromB64(file.data));
      ({ sha256: sha, payload } = JSON.parse(dec.decode(pt)) as { sha256: string; payload: BackupPayload });
    } catch {
      throw new BackupError('Wrong passphrase, or the encrypted file is damaged.');
    }
  } else {
    sha = file.sha256;
    payload = file.payload;
  }
  if (!payload || typeof payload !== 'object' || !payload.tables) throw new BackupError('The backup has no data section.');
  if ((await sha256Hex(JSON.stringify(payload))) !== sha) throw new BackupError('Integrity check failed: the file was modified or is incomplete. Nothing was restored.');
  validatePayload(payload);
  return payload;
}

export function validatePayload(p: BackupPayload) {
  for (const [name, rows] of Object.entries(p.tables)) {
    if (!(USER_TABLES as readonly string[]).includes(name)) throw new BackupError(`Unknown table “${name}” in backup.`);
    if (!Array.isArray(rows)) throw new BackupError(`Table “${name}” is not a list.`);
    const key = KEY_FIELD[name as UserTable];
    for (const r of rows) {
      if (!r || typeof r !== 'object') throw new BackupError(`A row in “${name}” is invalid.`);
      if (name !== 'studyLog' && name !== 'reviewLog' && (r as Record<string, unknown>)[key] == null) throw new BackupError(`A row in “${name}” is missing its id.`);
    }
    if (p.counts && typeof p.counts[name] === 'number' && p.counts[name] !== rows.length) throw new BackupError(`Row count mismatch in “${name}”.`);
  }
  if (!Array.isArray(p.userQuestions)) throw new BackupError('Imported questions section is invalid.');
  for (const q of p.userQuestions) {
    if (!q.id || !Array.isArray(q.choices) || q.choices.length < 2 || typeof q.answer !== 'number' || q.answer < 0 || q.answer >= q.choices.length) throw new BackupError(`Question ${q.id ?? '(no id)'} is malformed.`);
    if (!(USER_QUESTION_SOURCES as readonly string[]).includes(q.source)) throw new BackupError(`Question ${q.id} is not a user question.`);
  }
}

export async function restorePayload(p: BackupPayload, mode: 'replace' | 'merge'): Promise<void> {
  await db.transaction('rw', [...USER_TABLES.map((t) => db.table(t)), db.questions], async () => {
    if (mode === 'replace') {
      for (const t of USER_TABLES) {
        // Keep this device's own bookkeeping (seeded bank version, first-launch record) so it
        // still boots offline and does not replay the first-launch welcome.
        if (t === 'meta') await db.meta.filter((r) => !isDeviceMetaKey(r.key)).delete();
        else await db.table(t).clear();
      }
      await db.questions.where('source').anyOf([...USER_QUESTION_SOURCES]).delete();
      await newRecordsEpoch();
    }
    for (const [name, rows] of Object.entries(p.tables)) {
      let list = rows as Record<string, unknown>[];
      // Keep this device's own bookkeeping (content version, first-launch record).
      if (name === 'meta') list = list.filter((r) => !isDeviceMetaKey(r.key));
      if (mode === 'merge' && name === 'studyLog') {
        await mergeStudyLog(list as unknown as StudyLogEntry[]);
        continue;
      }
      if (mode === 'merge' && name === 'reviewLog') {
        // Append-only event log: an event already on this device (same question, action and time) is skipped.
        const seen = new Set((await db.reviewLog.toArray()).map(reviewKey));
        list = list.filter((r) => !seen.has(reviewKey(r as unknown as ReviewLogEntry))).map(({ id: _id, ...rest }) => rest);
      }
      if (mode === 'merge' && name === 'xpEvents') {
        // The same award on two devices counts once, at the larger amount.
        const mine = new Map((await db.xpEvents.toArray()).map((e) => [e.key, e.amount]));
        list = list.filter((r) => Number(r.amount) > (mine.get(String(r.key)) ?? 0));
      }
      if (mode === 'merge' && name === 'badges') {
        const mine = new Set(await db.badges.toCollection().primaryKeys());
        list = list.filter((r) => !mine.has(r.id as never));
      }
      if (list.length) await db.table(name).bulkPut(list);
    }
    if (p.userQuestions.length) await db.questions.bulkPut(p.userQuestions);
  });
  invalidateQuestionCache();
  invalidateKnowledge();
}

const reviewKey = (r: ReviewLogEntry) => `${r.questionId}|${r.action}|${r.at}`;

/**
 * The study log holds one row per day and activity. When merging, the larger of the two values
 * is kept for each day and activity, so restoring the same backup twice never inflates totals.
 */
async function mergeStudyLog(rows: StudyLogEntry[]): Promise<void> {
  const local = await db.studyLog.toArray();
  const byKey = new Map(local.map((r) => [`${r.date}|${r.kind}`, r]));
  for (const { id: _id, ...r } of rows) {
    const k = `${r.date}|${r.kind}`;
    const cur = byKey.get(k);
    if (!cur) {
      const id = await db.studyLog.add(r);
      byKey.set(k, { ...r, id });
    } else if (r.minutes > cur.minutes || (r.questions ?? 0) > (cur.questions ?? 0)) {
      const next = { ...cur, minutes: Math.max(cur.minutes, r.minutes), questions: Math.max(cur.questions ?? 0, r.questions ?? 0) };
      await db.studyLog.put(next);
      byKey.set(k, next);
    }
  }
}

/* ---------- reset and erase ---------- */
/** Clears results and history. Cards, planner, notes, bookmarks, imports and the profile stay. */
export async function resetStudyProgress(): Promise<void> {
  await db.transaction('rw', [db.meta, db.attempts, db.questionStats, db.studyLog, db.flashcards, db.lessonProgress, db.flashcardReviews, db.readiness, db.xpEvents, db.badges, db.analyses], async () => {
    await newRecordsEpoch();
    await Promise.all([db.attempts, db.questionStats, db.studyLog, db.lessonProgress, db.flashcardReviews, db.readiness, db.xpEvents, db.badges, db.analyses].map((t) => t.clear()));
    await db.flashcards.toCollection().modify((c) => { c.ease = 2.5; c.interval = 0; c.reps = 0; c.lapses = 0; c.due = new Date().toISOString(); c.confidence = []; c.lastReviewedAt = undefined; });
  });
}

/** Deletes every byte AFLR RPm stores on this device (database, caches, offline AI models). */
export async function eraseEverything(): Promise<void> {
  db.close();
  await db.delete();
  if ('caches' in window) for (const k of await caches.keys()) await caches.delete(k);
  try {
    const root = await navigator.storage?.getDirectory?.();
    // @ts-expect-error -- entries() is not yet in every TS DOM lib
    if (root) for await (const [name] of root.entries()) await root.removeEntry(name, { recursive: true });
  } catch { /* OPFS unsupported */ }
  try { localStorage.clear(); } catch { /* ignore */ }
  const regs = await navigator.serviceWorker?.getRegistrations?.();
  for (const r of regs ?? []) await r.unregister();
}
