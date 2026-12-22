import type { Page } from '@playwright/test';

/**
 * Puts a study history in the test browser's own database, in the form the app itself saved it
 * before Smart Flashcards and the Readiness Score existed (no marks, no local submission date).
 * Only for tests: the browser profile is thrown away afterwards.
 */
export interface SeedExam {
  /** Days before today. */
  ago: number;
  count: number;
  /** Share of correct answers by subject; the rest are wrong. */
  right: Partial<Record<'developmental' | 'abnormal' | 'industrial' | 'assessment', number>>;
  /** Answers left blank at the end. */
  blank?: number;
  mode?: 'random' | 'mock-board';
  title?: string;
}

export const seedHistory = (page: Page, exams: SeedExam[]) => page.evaluate(async (list) => {
  const db = await new Promise<IDBDatabase>((ok, bad) => { const r = indexedDB.open('aflr-rpm'); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
  type Q = { id: string; subject: string; topic: string; answer: number; source: string; status: string };
  const all = await new Promise<Q[]>((ok) => { const r = db.transaction('questions').objectStore('questions').getAll(); r.onsuccess = () => ok(r.result as Q[]); });
  const bank = all.filter((q) => q.source === 'bank' && q.status !== 'REVIEW_REQUIRED').sort((a, b) => a.id.localeCompare(b.id));
  const subjects = ['developmental', 'abnormal', 'industrial', 'assessment'];
  // Spread over the topics: every 7th question of the subject.
  const queue = Object.fromEntries(subjects.map((s) => { const qs = bank.filter((q) => q.subject === s); return [s, qs.map((_, i) => qs[(i * 7) % qs.length]).filter((q, i, a) => a.indexOf(q) === i)]; }));
  const share: Record<string, number> = { developmental: 0.2, abnormal: 0.2, industrial: 0.2, assessment: 0.4 };
  const p = (n: number) => String(n).padStart(2, '0');
  const local = (d: Date) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  const stats = new Map<string, Record<string, unknown>>();
  const attempts: unknown[] = [];
  const log: unknown[] = [];
  list.forEach((e, n) => {
    const end = new Date(); end.setDate(end.getDate() - e.ago); if (e.ago) end.setHours(10, n % 60, 0, 0); else end.setTime(end.getTime() - 60_000 + n);
    const at = end.toISOString();
    const picked: { q: Q; ok: boolean | null }[] = [];
    for (const s of subjects) {
      const k = Math.round(e.count * share[s]);
      const right = Math.round(k * (e.right[s as 'assessment'] ?? 0.6));
      for (let i = 0; i < k; i++) { const q = queue[s].shift(); if (q) picked.push({ q, ok: i < right }); }
    }
    for (let i = 0; i < (e.blank ?? 0); i++) picked[picked.length - 1 - i].ok = null;
    const answered = picked.filter((x) => x.ok !== null).length;
    const correct = picked.filter((x) => x.ok).length;
    const bySubject: Record<string, { correct: number; total: number; percent: number }> = {};
    const byTopic: Record<string, { subject: string; correct: number; total: number }> = {};
    for (const { q, ok } of picked) {
      const b = (bySubject[q.subject] ??= { correct: 0, total: 0, percent: 0 }); b.total++; if (ok) b.correct++; b.percent = (b.correct / b.total) * 100;
      const t = (byTopic[q.topic] ??= { subject: q.subject, correct: 0, total: 0 }); t.total++; if (ok) t.correct++;
      if (ok === null) continue;
      const c = stats.get(q.id) as { seen: number; correct: number; wrong: number } | undefined;
      stats.set(q.id, { questionId: q.id, subject: q.subject, topic: q.topic, seen: (c?.seen ?? 0) + 1, correct: (c?.correct ?? 0) + (ok ? 1 : 0), wrong: (c?.wrong ?? 0) + (ok ? 0 : 1), lastCorrect: ok, lastAnsweredAt: at });
    }
    const percent = (correct / picked.length) * 100;
    const weighted = subjects.reduce((sum, s) => sum + share[s] * (bySubject[s]?.percent ?? 0), 0);
    attempts.push({
      id: `seed-${n}`, status: 'submitted', startedAt: at, updatedAt: at, submittedAt: at, elapsedMs: picked.length * 40_000, currentIndex: 0,
      config: { mode: e.mode ?? 'random', title: e.title ?? `Practice ${n + 1}`, count: picked.length, timeLimitMinutes: null, subjects, topics: [], difficulties: [], passingPercent: 75, shuffleChoices: false, includeImported: false, instantFeedback: false },
      questionIds: picked.map((x) => x.q.id), choiceOrder: picked.map(() => [0, 1, 2, 3]), marked: picked.map(() => false),
      answers: picked.map((x) => (x.ok === null ? null : x.ok ? x.q.answer : (x.q.answer + 1) % 4)),
      result: { correct, total: picked.length, answered, percent, bySubject, byTopic, weightedAverage: weighted, passed: weighted >= 75, passRule: 'Test data', failedSubjects: [], durationMs: picked.length * 40_000 },
    });
    log.push({ date: local(end), kind: 'exam', minutes: Math.round(picked.length * 0.7), questions: answered });
  });
  await new Promise<void>((ok, bad) => {
    const t = db.transaction(['attempts', 'questionStats', 'studyLog'], 'readwrite');
    attempts.forEach((a) => t.objectStore('attempts').put(a));
    stats.forEach((s) => t.objectStore('questionStats').put(s));
    log.forEach((l) => t.objectStore('studyLog').add(l));
    t.oncomplete = () => ok(); t.onerror = () => bad(t.error);
  });
  db.close();
}, exams);

/** Six exams over three weeks: Assessment is weakest and improving, Industrial is strongest. */
export const TYPICAL: SeedExam[] = [
  { ago: 20, count: 40, right: { developmental: 0.5, abnormal: 0.6, industrial: 0.75, assessment: 0.3 } },
  { ago: 15, count: 40, right: { developmental: 0.5, abnormal: 0.6, industrial: 0.8, assessment: 0.35 } },
  { ago: 9, count: 60, right: { developmental: 0.6, abnormal: 0.65, industrial: 0.8, assessment: 0.4 }, blank: 2 },
  { ago: 4, count: 40, right: { developmental: 0.6, abnormal: 0.7, industrial: 0.85, assessment: 0.5 } },
  { ago: 2, count: 40, right: { developmental: 0.7, abnormal: 0.7, industrial: 0.85, assessment: 0.5 } },
  { ago: 1, count: 60, right: { developmental: 0.7, abnormal: 0.75, industrial: 0.9, assessment: 0.55 } },
];
