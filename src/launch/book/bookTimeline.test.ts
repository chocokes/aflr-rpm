import { describe, expect, it } from 'vitest';
import {
  BOOK_PHASES, bookFrame, fitSequence, FLYING_PAGES, FULL_SEQUENCE, idleFlutter, MIN_SCALE, OPEN_HOLD_S, pageTurn, sequenceLength, SHORT_SEQUENCE, TRANSITION_S,
} from './bookTimeline';

const sample = (seq = FULL_SEQUENCE, until = sequenceLength(seq) + 3, leaveAt: number | null = null, dt = 1 / 60) => {
  const out = [];
  for (let t = 0; t <= until; t += dt) out.push({ t, ...bookFrame(t, seq, leaveAt) });
  return out;
};

describe('book opening sequence', () => {
  it('starts fully closed', () => {
    const f = bookFrame(0, FULL_SEQUENCE);
    expect(f.phase).toBe('closed');
    expect(f.open).toBe(0);
    expect(f.pages).toBe(0);
    expect(f.reveal).toBe(0);
    expect(f.rays).toBe(0);
  });

  it('runs CLOSED → AWAKENING → OPENING → REVELATION → IDLE → TRANSITION, in that order, each once', () => {
    const frames = sample(FULL_SEQUENCE, 10, 9);
    const order: string[] = [];
    for (const f of frames) if (order.at(-1) !== f.phase) order.push(f.phase);
    expect(order).toEqual([...BOOK_PHASES]);
  });

  it('opens smoothly and never closes again', () => {
    const frames = sample(FULL_SEQUENCE, 12, 9);
    for (let i = 1; i < frames.length; i++) {
      expect(frames[i].open).toBeGreaterThanOrEqual(frames[i - 1].open);
      expect(frames[i].open - frames[i - 1].open).toBeLessThan(0.02);
    }
    const idle = frames.filter((f) => f.phase === 'idle' || f.phase === 'transition');
    expect(idle.length).toBeGreaterThan(60);
    expect(idle.every((f) => f.open === 1 && f.pages === 1)).toBe(true);
  });

  it('keeps each effect to its stage', () => {
    const s = FULL_SEQUENCE;
    const closed = bookFrame(s.appear * 0.5, s);
    expect(closed.appear).toBeGreaterThan(0);
    expect(closed.rings).toBe(0);
    expect(closed.open).toBe(0);
    // Awakening: the Ψ glows, particles gather, rings form, the book trembles, still closed.
    const waking = bookFrame(s.appear + s.awaken * 0.75, s);
    expect(waking.phase).toBe('awakening');
    expect(waking.glow).toBeGreaterThan(0.8);
    expect(waking.gather).toBeGreaterThan(0.5);
    expect(waking.rings).toBeGreaterThan(0.5);
    expect(waking.shake).toBeGreaterThan(0.3);
    expect(waking.open).toBe(0);
    // The pages follow the cover, a little behind it; nothing is revealed while opening.
    const opening = bookFrame(s.appear + s.awaken + s.open * 0.4, s);
    expect(opening.open).toBeGreaterThan(opening.pages);
    expect(opening.reveal).toBe(0);
    // Revelation: a burst of light, the word appears, rays rise.
    const revealAt = s.appear + s.awaken + s.open;
    const bursts = sample(s, revealAt + s.reveal).filter((f) => f.t >= revealAt).map((f) => f.burst);
    expect(Math.max(...bursts)).toBeGreaterThan(0.9);
    const revealed = bookFrame(revealAt + s.reveal, s);
    expect(revealed.reveal).toBe(1);
    expect(revealed.rays).toBe(1);
    expect(revealed.burst).toBe(0);
  });

  it('plays the full welcome on the first launch and a shorter one later', () => {
    expect(sequenceLength(FULL_SEQUENCE)).toBeCloseTo(7, 5);
    expect(sequenceLength(SHORT_SEQUENCE)).toBeLessThan(3.2);
    // Both leave the book open with time to spare inside their minimum (10 s and 5 s).
    expect(sequenceLength(FULL_SEQUENCE) + OPEN_HOLD_S.full).toBeLessThan(10);
    expect(sequenceLength(SHORT_SEQUENCE) + OPEN_HOLD_S.short).toBeLessThan(5);
  });

  it('fits the sequence to the time left, so the book is open before the screen may leave', () => {
    // Plenty of time: as designed.
    expect(fitSequence(FULL_SEQUENCE, 9).scale).toBe(1);
    // The 3D book appeared 3.5 s into a 10 s first launch.
    const late = fitSequence(FULL_SEQUENCE, 6.5);
    expect(late.scale).toBeLessThan(1);
    expect(sequenceLength(late) + OPEN_HOLD_S.full).toBeCloseTo(6.5, 5);
    // Never absurdly fast.
    expect(fitSequence(SHORT_SEQUENCE, 0.5).scale).toBe(MIN_SCALE);
    // Unknown time left: as designed.
    expect(fitSequence(SHORT_SEQUENCE, Infinity).scale).toBe(1);
  });

  it('bursts and lights up on the way out, from any stage', () => {
    const f = bookFrame(9 + TRANSITION_S * 0.15, FULL_SEQUENCE, 9);
    expect(f.phase).toBe('transition');
    expect(f.burst).toBeGreaterThan(0.8);
    expect(bookFrame(9 + TRANSITION_S, FULL_SEQUENCE, 9).out).toBe(1);
    // Leaving early (slow device) still bursts, without snapping the book open.
    const early = bookFrame(2, FULL_SEQUENCE, 1.9);
    expect(early.phase).toBe('transition');
    expect(early.open).toBe(0);
  });

  it('turns the pages one after another, each from the right to the left', () => {
    expect(pageTurn(0, 0)).toBe(0);
    for (let k = 0; k < FLYING_PAGES; k++) expect(pageTurn(k, 1)).toBe(1);
    expect(pageTurn(0, 0.4)).toBeGreaterThan(pageTurn(FLYING_PAGES - 1, 0.4));
    for (let k = 0; k < FLYING_PAGES; k++) {
      let prev = 0;
      for (let p = 0; p <= 1; p += 0.01) {
        const v = pageTurn(k, p);
        expect(v).toBeGreaterThanOrEqual(prev);
        prev = v;
      }
    }
  });

  it('only flutters the top page a little while idle', () => {
    const lifts = Array.from({ length: 400 }, (_, i) => idleFlutter(i * 0.025));
    expect(Math.max(...lifts)).toBeGreaterThan(0.1);
    expect(Math.max(...lifts)).toBeLessThanOrEqual(0.12);
    expect(lifts.every((v) => v >= 0)).toBe(true);
    expect(idleFlutter(0)).toBe(0);
  });
});
