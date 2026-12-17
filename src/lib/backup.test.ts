import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/db';
import { BackupError, createBackup, openBackup, parseBackupFile, restorePayload } from './backup';
import type { Question } from '@/types';

const userQ: Question = {
  id: 'IMP-1', subject: 'assessment', topic: 'Reliability', subtopic: '', objective: '', difficulty: 'moderate', stem: 'Imported stem?',
  choices: ['a', 'b', 'c', 'd'], answer: 2, explanation: '', references: [], status: 'REVIEW_REQUIRED', source: 'import', createdAt: '2026-01-01T00:00:00Z',
};
const bankQ: Question = { ...userQ, id: 'PAS-1', source: 'bank', status: 'AI_GENERATED' };

async function seed() {
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.meta.bulkPut([{ key: 'contentVersion', value: 'v1' }, { key: 'onboarded', value: true }]);
  await db.questions.bulkPut([bankQ, userQ]);
  await db.notes.put({ id: 'n1', title: 'Note', body: 'My note', tags: ['psych'], createdAt: 'x', updatedAt: 'x' } as never);
  await db.questionStats.put({ questionId: 'PAS-1', subject: 'assessment', topic: 'Reliability', seen: 2, correct: 1, wrong: 1, lastCorrect: true, lastAnsweredAt: 'x' });
  await db.studyLog.bulkAdd([{ date: '2026-05-01', kind: 'lesson', minutes: 30 }, { date: '2026-05-02', kind: 'exam', minutes: 10, questions: 20 }]);
  await db.reviewLog.add({ questionId: 'IMP-1', action: 'flag', at: '2026-05-01T00:00:00Z' });
}

beforeEach(seed);

const roundTrip = async (passphrase?: string) => {
  const { blob, fileName, counts } = await createBackup(passphrase);
  return { text: await blob.text(), fileName, counts };
};

describe('backup and restore', () => {
  it('exports user data only, not the built-in bank', async () => {
    const { text, counts, fileName } = await roundTrip();
    const file = parseBackupFile(text);
    expect(file.encrypted).toBe(false);
    expect(fileName).toMatch(/^aflr-rpm-backup-.*\.json$/);
    expect(counts).toMatchObject({ notes: 1, questionStats: 1, studyLog: 2, userQuestions: 1 });
    const p = await openBackup(file);
    expect(p.userQuestions.map((q) => q.id)).toEqual(['IMP-1']);
    expect(text).not.toContain('"source":"bank"'); // bank items are re-seeded from /data, never exported
  });

  it('replace restores exactly the backed-up state and keeps the device content version', async () => {
    const p = await openBackup(parseBackupFile((await roundTrip()).text));
    await db.notes.put({ id: 'n2', title: 'Later', body: 'x', tags: [], createdAt: 'x', updatedAt: 'x' } as never);
    await db.questions.delete('IMP-1');
    await db.meta.put({ key: 'contentVersion', value: 'v2' });
    await restorePayload(p, 'replace');
    expect((await db.notes.toArray()).map((n) => n.id)).toEqual(['n1']);
    expect(await db.questions.get('IMP-1')).toBeTruthy();
    expect(await db.questions.get('PAS-1')).toBeTruthy();
    expect((await db.meta.get('contentVersion'))?.value).toBe('v2');
    expect(await db.studyLog.count()).toBe(2);
  });

  it('restoring a backup never replays the first-launch welcome or takes another device\'s record', async () => {
    // A backup made on a device whose first launch had not finished yet…
    await db.meta.put({ key: 'launch', value: { hasCompletedFirstLaunch: false } });
    const p = await openBackup(parseBackupFile((await roundTrip()).text));
    // …restored here, where the first launch is done.
    await db.meta.put({ key: 'launch', value: { hasCompletedFirstLaunch: true } });
    await restorePayload(p, 'replace');
    expect((await db.meta.get('launch'))?.value).toEqual({ hasCompletedFirstLaunch: true });
    await restorePayload(p, 'merge');
    expect((await db.meta.get('launch'))?.value).toEqual({ hasCompletedFirstLaunch: true });
  });

  it('merging the same backup twice does not inflate study time or duplicate review events', async () => {
    const p = await openBackup(parseBackupFile((await roundTrip()).text));
    await restorePayload(p, 'merge');
    await restorePayload(p, 'merge');
    const log = await db.studyLog.toArray();
    expect(log).toHaveLength(2);
    expect(log.reduce((n, l) => n + l.minutes, 0)).toBe(40);
    expect(await db.reviewLog.count()).toBe(1);
  });

  it('merge keeps the larger study time per day and adds new days', async () => {
    const p = await openBackup(parseBackupFile((await roundTrip()).text));
    await db.studyLog.clear();
    await db.studyLog.bulkAdd([{ date: '2026-05-01', kind: 'lesson', minutes: 45 }, { date: '2026-05-03', kind: 'lesson', minutes: 5 }]);
    await restorePayload(p, 'merge');
    const byDay = Object.fromEntries((await db.studyLog.toArray()).map((l) => [`${l.date} ${l.kind}`, l.minutes]));
    expect(byDay).toEqual({ '2026-05-01 lesson': 45, '2026-05-02 exam': 10, '2026-05-03 lesson': 5 });
  });

  it('encrypted backups need the right passphrase', async () => {
    const { text, fileName } = await roundTrip('correct horse battery staple');
    expect(fileName).toMatch(/-encrypted\.json$/);
    expect(text).not.toContain('My note');
    const file = parseBackupFile(text);
    await expect(openBackup(file)).rejects.toThrow(/encrypted/);
    await expect(openBackup(file, 'wrong')).rejects.toThrow(/Wrong passphrase/);
    const p = await openBackup(file, 'correct horse battery staple');
    expect(p.tables.notes).toHaveLength(1);
  });

  it('rejects edited, truncated or foreign files before writing anything', async () => {
    const { text } = await roundTrip();
    const edited = text.replace('My note', 'Edited note');
    await expect(openBackup(parseBackupFile(edited))).rejects.toThrow(/Integrity check failed/);
    expect(() => parseBackupFile(text.slice(0, text.length / 2))).toThrow(BackupError);
    expect(() => parseBackupFile('{"format":"something-else"}')).toThrow(/not an AFLR RPm backup/);
    const newer = JSON.stringify({ ...JSON.parse(text), version: 99 });
    expect(() => parseBackupFile(newer)).toThrow(/newer version/);
    // A backup that tries to smuggle in a bank question is refused.
    const obj = JSON.parse(text);
    obj.payload.userQuestions.push(bankQ);
    obj.payload.counts.userQuestions = 2;
    const { sha256Hex } = await import('./backup');
    obj.sha256 = await sha256Hex(JSON.stringify(obj.payload));
    await expect(openBackup(parseBackupFile(JSON.stringify(obj)))).rejects.toThrow(/not a user question/);
    expect(await db.notes.count()).toBe(1);
  });
});
