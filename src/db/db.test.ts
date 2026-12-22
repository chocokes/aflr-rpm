import { describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import type { ExamAttempt } from '@/types';
import { AflrDB, plannerOrigin, SCHEMA_V1, SCHEMA_V2 } from './db';

describe('database migrations', () => {
  it('upgrades a v1 database without losing data and back-fills wrong-answer counts', async () => {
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
    expect(v2.verno).toBe(3);
    expect((await v2.questionStats.get('Q1'))!.wrong).toBe(3);
    expect((await v2.questionStats.get('Q2'))!.wrong).toBe(0);
    expect((await v2.notes.get('n1'))!.title).toBe('Kept');
    // The new compound index works.
    expect(await v2.questionStats.where('[subject+topic]').equals(['abnormal', 'Mood']).count()).toBe(2);
    v2.close();
    await Dexie.delete(name);
  });

  it('upgrades a v2 database to v3: exams keep their marks and local date, every record stays', async () => {
    const name = `aflr-migration3-${Date.now()}`;
    const v2 = new Dexie(name);
    v2.version(1).stores(SCHEMA_V1);
    v2.version(2).stores(SCHEMA_V2);
    await v2.open();
    const q = (id: string, answer: number) => ({ id, subject: 'abnormal', topic: 'Mood', difficulty: 'easy', status: 'AI_GENERATED', source: 'bank', stem: id, choices: ['a', 'b', 'c', 'd'], answer });
    await v2.table('questions').bulkPut([q('Q1', 0), q('Q2', 1), q('Q3', 2)]);
    const at = new Date(2026, 4, 3, 23, 40).toISOString();
    const attempt = { questionIds: ['Q1', 'Q2', 'Q3', 'GONE'], answers: [0, 3, null, 1], config: { mode: 'random' }, startedAt: at, updatedAt: at };
    await v2.table('attempts').bulkPut([{ ...attempt, id: 'done', status: 'submitted', submittedAt: at, result: { total: 4 } }, { ...attempt, id: 'open', status: 'in-progress' }]);
    await v2.table('flashcards').put({ id: 'q-Q2', front: 'Q2', back: 'mine', due: at, interval: 6, ease: 2.4, reps: 2, lapses: 1, bookmarked: true, source: 'ai', createdAt: at });
    await v2.table('planner').bulkPut([
      { id: 'p1', date: '2026-05-04', title: 'Practice quiz: Abnormal Psychology', kind: 'review', done: false, createdAt: at },
      { id: 'p2', date: '2026-05-04', title: 'Study with Mia', kind: 'study', done: true, createdAt: at },
    ]);
    await v2.table('chats').put({ id: 'c1', title: 'Chat', updatedAt: at });
    v2.close();

    const v3 = new AflrDB(name);
    await v3.open();
    expect(v3.verno).toBe(3);
    const done = (await v3.attempts.get('done')) as ExamAttempt;
    expect(done).toMatchObject({ marks: [true, false, null, null], submittedOn: '2026-05-03', answers: [0, 3, null, 1] });
    expect((await v3.attempts.get('open'))!.marks).toBeUndefined();
    expect(await v3.flashcards.get('q-Q2')).toMatchObject({ back: 'mine', interval: 6, reps: 2, bookmarked: true });
    expect((await v3.planner.toArray()).map((p) => p.origin)).toEqual(['auto', 'manual']);
    expect(await v3.chats.count()).toBe(1);
    // The new tables are there and usable.
    await v3.xpEvents.put({ key: 'k', date: '2026-05-03', kind: 'exam', amount: 5, label: '', at });
    for (const t of ['flashcardReviews', 'readiness', 'xpEvents', 'badges', 'analyses']) expect(await v3.table(t).count()).toBe(t === 'xpEvents' ? 1 : 0);
    v3.close();
    await Dexie.delete(name);
  });

  it('tells the planner’s own old items from the examinee’s', () => {
    expect(plannerOrigin({ title: 'Study Industrial-Organizational Psychology: lessons + flashcards' })).toBe('auto');
    expect(plannerOrigin({ title: 'Rest day — recharge, sleep well, light review only' })).toBe('auto');
    expect(plannerOrigin({ title: 'Practice quiz: Abnormal Psychology', time: '08:00' })).toBe('manual');
    expect(plannerOrigin({ title: 'Read chapter 4' })).toBe('manual');
  });
});
