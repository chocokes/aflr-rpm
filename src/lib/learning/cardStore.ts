import { db } from '@/db/db';
import { getQuestionsByIds } from '@/db/content';
import { isMistakeCard } from '@/lib/srs';
import { normalizeText, nowIso } from '@/lib/utils';
import type { Flashcard } from '@/types';
import { cardFromQuestion, missedAgain, mistakeCardId } from './cards';

/** Questions answered wrong before Smart Flashcards existed (or while it was off) that have no card yet. */
export async function earlierMistakes(): Promise<{ questionId: string }[]> {
  const [stats, cards] = await Promise.all([db.questionStats.toArray(), db.flashcards.toCollection().primaryKeys()]);
  const have = new Set(cards);
  return stats.filter((s) => s.wrong > 0 && !have.has(mistakeCardId(s.questionId)));
}

/** Makes those cards from the saved exams: the wrong answers and how often each was missed are the real ones. */
export async function addEarlierMistakes(): Promise<number> {
  const missing = new Set((await earlierMistakes()).map((s) => s.questionId));
  if (!missing.size) return 0;
  const questions = new Map((await getQuestionsByIds([...missing])).map((q) => [q.id, q]));
  const attempts = (await db.attempts.where('status').equals('submitted').toArray()).filter((a) => a.config.scored !== false).sort((a, b) => (a.submittedAt ?? '').localeCompare(b.submittedAt ?? ''));
  const now = nowIso();
  const cards = new Map<string, Flashcard>();
  for (const a of attempts) {
    a.questionIds.forEach((id, i) => {
      const q = questions.get(id);
      const chosen = a.answers[i];
      if (!q || !missing.has(id) || chosen == null || chosen === q.answer || a.marks?.[i]) return;
      const have = cards.get(id);
      cards.set(id, have ? missedAgain(have, q, q.choices[chosen], a.submittedAt!) : { ...cardFromQuestion(q, q.choices[chosen], a.submittedAt!), createdAt: now, due: now });
    });
  }
  // The exam itself may be gone: the question is still known to have been missed.
  for (const [id, q] of questions) if (!cards.has(id)) cards.set(id, cardFromQuestion(q, null, now));
  return db.transaction('rw', db.flashcards, async () => {
    const existing = await db.flashcards.toArray();
    const ids = new Set(existing.map((c) => c.id));
    const texts = new Set(existing.filter(isMistakeCard).map((c) => normalizeText(c.front)));
    const fresh = [...cards.values()].filter((c) => !ids.has(c.id) && !texts.has(normalizeText(c.front))).map((c) => ({ ...c, due: now }));
    await db.flashcards.bulkPut(fresh);
    return fresh.length;
  });
}
