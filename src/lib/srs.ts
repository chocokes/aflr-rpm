import type { Flashcard } from '@/types';

/** 0 = Again, 1 = Hard, 2 = Good, 3 = Easy */
export type Rating = 0 | 1 | 2 | 3;
export const RATING_LABEL: Record<Rating, string> = { 0: 'Again', 1: 'Hard', 2: 'Good', 3: 'Easy' };

const QUALITY: Record<Rating, number> = { 0: 1, 1: 3, 2: 4, 3: 5 };

/** SM-2 spaced repetition (Wozniak, 1990) with a short relearning step for lapses. */
export function review(card: Flashcard, rating: Rating, now = new Date()): Flashcard {
  const q = QUALITY[rating];
  let { ease, interval, reps, lapses } = card;
  ease = Math.max(1.3, ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  let dueMs: number;
  if (q < 3) {
    reps = 0;
    lapses += 1;
    interval = 0;
    dueMs = now.getTime() + 10 * 60_000; // relearn in 10 minutes
  } else {
    reps += 1;
    if (reps === 1) interval = rating === 1 ? 1 : rating === 3 ? 3 : 1;
    else if (reps === 2) interval = rating === 1 ? 3 : rating === 3 ? 8 : 6;
    else interval = Math.round(interval * (rating === 1 ? 1.2 : rating === 3 ? ease * 1.3 : ease));
    interval = Math.max(1, Math.min(interval, 365));
    dueMs = now.getTime() + interval * 86_400_000;
  }
  return {
    ...card,
    ease: Math.round(ease * 1000) / 1000,
    interval,
    reps,
    lapses,
    due: new Date(dueMs).toISOString(),
    lastReviewedAt: now.toISOString(),
    confidence: [...card.confidence, rating].slice(-20),
  };
}

export function isDue(card: Flashcard, now = new Date()): boolean {
  return new Date(card.due).getTime() <= now.getTime();
}

/** Average of the last 5 ratings on a 0–100 scale (shown as "confidence"). */
export function confidenceScore(card: Flashcard): number | null {
  const recent = card.confidence.slice(-5);
  if (!recent.length) return null;
  return Math.round((recent.reduce((a, b) => a + b, 0) / (recent.length * 3)) * 100);
}

export function newCard(partial: Pick<Flashcard, 'id' | 'front' | 'back' | 'source'> & Partial<Flashcard>, now = new Date()): Flashcard {
  return { ease: 2.5, interval: 0, reps: 0, lapses: 0, due: now.toISOString(), confidence: [], createdAt: now.toISOString(), ...partial };
}

/** Made from a question answered incorrectly (cards made with the older "Mistakes" button have the same ids). */
export const isMistakeCard = (c: Pick<Flashcard, 'source' | 'id'>) => c.source === 'mistake' || c.id.startsWith('q-');
