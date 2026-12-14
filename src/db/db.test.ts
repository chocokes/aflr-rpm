import { describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { AflrDB, SCHEMA_V1 } from './db';

describe('database migrations', () => {
  it('upgrades a v1 database to v2 without losing data and back-fills wrong-answer counts', async () => {
    const name = `aflr-migration-${Date.now()}`;
    const v1 = new Dexie(name);
    v1.version(1).stores(SCHEMA_V1);
    await v1.open();
    await v1.table('questionStats').bulkPut([
      { questionId: 'Q1', subject: 'abnormal', topic: 'Mood', seen: 5, correct: 2, lastCorrect: false, lastAnsweredAt: 'x' },
      { questionId: 'Q2', subject: 'abnormal', topic: 'Mood', seen: 3, correct: 3, wrong: 0, lastCorrect: true, lastAnsweredAt: 'x' },
    ]);
    await v1.table('notes').put({ id: 'n1', title: 'Kept', body: '', tags: [], createdAt: 'x', updatedAt: 'x' });
    v1.close();

    const v2 = new AflrDB(name);
    await v2.open();
    expect(v2.verno).toBe(2);
    expect((await v2.questionStats.get('Q1'))!.wrong).toBe(3);
    expect((await v2.questionStats.get('Q2'))!.wrong).toBe(0);
    expect((await v2.notes.get('n1'))!.title).toBe('Kept');
    // The new compound index works.
    expect(await v2.questionStats.where('[subject+topic]').equals(['abnormal', 'Mood']).count()).toBe(2);
    v2.close();
    await Dexie.delete(name);
  });
});
