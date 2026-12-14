import { describe, expect, it } from 'vitest';
import { confidenceScore, isDue, newCard, review, type Rating } from './srs';

const T0 = new Date('2026-03-01T08:00:00Z');
const DAY = 86_400_000;
const card = () => newCard({ id: 'c', front: 'Reliability', back: 'Consistency of measurement', source: 'custom' }, T0);
const daysUntilDue = (c: { due: string }, from: Date) => Math.round((new Date(c.due).getTime() - from.getTime()) / DAY);

describe('SM-2 spaced repetition', () => {
  it('new cards are due immediately', () => {
    expect(isDue(card(), T0)).toBe(true);
  });

  it('"Good" grows the interval 1 → 6 → ~ease × 6 days', () => {
    let c = review(card(), 2, T0);
    expect(c.interval).toBe(1);
    expect(daysUntilDue(c, T0)).toBe(1);
    c = review(c, 2, T0);
    expect(c.interval).toBe(6);
    c = review(c, 2, T0);
    expect(c.interval).toBe(Math.round(6 * c.ease));
    expect(c.reps).toBe(3);
    expect(c.ease).toBeCloseTo(2.5, 5); // quality 4 leaves ease unchanged
  });

  it('"Easy" goes further and raises ease; "Hard" lowers it', () => {
    const easy = review(card(), 3, T0);
    expect(easy.interval).toBe(3);
    expect(easy.ease).toBeGreaterThan(2.5);
    const hard = review(card(), 1, T0);
    expect(hard.interval).toBe(1);
    expect(hard.ease).toBeLessThan(2.5);
  });

  it('"Again" is a lapse: reps reset, relearn in 10 minutes, ease never below 1.3', () => {
    let c = review(review(card(), 2, T0), 2, T0);
    for (let i = 0; i < 10; i++) c = review(c, 0, T0);
    expect(c.reps).toBe(0);
    expect(c.lapses).toBe(10);
    expect(c.interval).toBe(0);
    expect(new Date(c.due).getTime() - T0.getTime()).toBe(10 * 60_000);
    expect(c.ease).toBe(1.3);
    expect(isDue(c, new Date(T0.getTime() + 11 * 60_000))).toBe(true);
  });

  it('caps the interval at a year', () => {
    let c = card();
    for (let i = 0; i < 12; i++) c = review(c, 3, T0);
    expect(c.interval).toBe(365);
  });

  it('tracks a confidence score from the last five ratings', () => {
    let c = card();
    expect(confidenceScore(c)).toBeNull();
    for (const r of [0, 0, 3, 3, 3, 3, 3] as Rating[]) c = review(c, r, T0);
    expect(confidenceScore(c)).toBe(100);
    c = review(c, 0, T0);
    expect(confidenceScore(c)).toBe(80);
  });
});
