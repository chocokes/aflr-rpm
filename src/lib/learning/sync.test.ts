import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/db';
import { resetStudyProgress, restorePayload, type BackupPayload } from '@/lib/backup';
import { localDate } from '@/lib/utils';
import * as data from './data';
import { syncLearning } from './sync';

const studied = () => db.studyLog.put({ date: localDate(), kind: 'lesson', minutes: 60, questions: 0 });
const xp = async () => (await db.xpEvents.toArray()).reduce((n, e) => n + e.amount, 0);
const load = data.loadLearning;

beforeEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('keeping XP, badges and readiness in step', () => {
  it('awards XP from the records, once', async () => {
    await studied();
    await syncLearning();
    const first = await xp();
    expect(first).toBeGreaterThan(0);
    await syncLearning();
    expect(await xp()).toBe(first);
  });

  it('does not bring old XP back when progress is reset while an update is running', async () => {
    await studied();
    await syncLearning();
    // The reset happens after the update has read the records and before it saves its result.
    vi.spyOn(data, 'loadLearning').mockImplementationOnce(async () => { const old = await load(); await resetStudyProgress(); return old; });
    await syncLearning();
    await new Promise((r) => setTimeout(r, 200)); // the extra run that follows
    expect(await db.xpEvents.count()).toBe(0);
    expect(await db.badges.count()).toBe(0);
    expect(await db.readiness.count()).toBe(0);
    // Studying again earns XP as usual.
    await studied();
    await syncLearning();
    expect(await xp()).toBeGreaterThan(0);
  });

  it('does not add this device’s old XP to a backup that replaces everything', async () => {
    await studied();
    const empty = { tables: {}, userQuestions: [] } as unknown as BackupPayload;
    vi.spyOn(data, 'loadLearning').mockImplementationOnce(async () => { const old = await load(); await restorePayload(empty, 'replace'); return old; });
    await syncLearning();
    await new Promise((r) => setTimeout(r, 200));
    expect(await db.xpEvents.count()).toBe(0);
  });
});
