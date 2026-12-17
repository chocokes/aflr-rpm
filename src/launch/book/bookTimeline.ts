/**
 * The book-opening animation as a pure state machine:
 *
 *   CLOSED → AWAKENING → OPENING → REVELATION → IDLE → TRANSITION
 *
 * bookFrame(t, …) turns the time since the book appeared into every value the 3D scene (and the
 * CSS fallback) needs. Nothing here touches three.js or the DOM, so it is unit-tested directly.
 *
 * The first launch on a device plays the full sequence; later launches play a shorter one. Both
 * are fitted to the time actually left on the launch screen, so the book is fully open (and
 * stays open) before the screen may leave. The book never closes again.
 */

export type BookPhase = 'closed' | 'awakening' | 'opening' | 'revelation' | 'idle' | 'transition';
export const BOOK_PHASES: readonly BookPhase[] = ['closed', 'awakening', 'opening', 'revelation', 'idle', 'transition'];

/** Phase lengths in seconds. */
export interface BookSequence {
  name: 'full' | 'short';
  appear: number;
  awaken: number;
  open: number;
  reveal: number;
}

/** First launch: the whole welcome (7 s from the book appearing to fully open and revealed). */
export const FULL_SEQUENCE: BookSequence = { name: 'full', appear: 1.4, awaken: 1.8, open: 2.6, reveal: 1.2 };
/** Every later launch: the same story, quicker (2.9 s). */
export const SHORT_SEQUENCE: BookSequence = { name: 'short', appear: 0.45, awaken: 0.5, open: 1.25, reveal: 0.7 };

/** Seconds of the open book to keep before the screen may leave (it should be seen open). */
export const OPEN_HOLD_S = { full: 1.6, short: 1.0 } as const;
/** Never play faster than this fraction of the designed length. */
export const MIN_SCALE = 0.45;
/** Length of the final burst and fade, in seconds. */
export const TRANSITION_S = 0.8;
/** Flying pages that turn by themselves while the book opens. */
export const FLYING_PAGES = 5;

export function sequenceLength(s: BookSequence): number {
  return s.appear + s.awaken + s.open + s.reveal;
}

/**
 * Shortens a sequence so the book is open with its hold time to spare before the screen may leave.
 * `availableS`: seconds from the book's first frame to the end of the minimum time. Never
 * lengthens a sequence, never shortens it below MIN_SCALE.
 */
export function fitSequence(seq: BookSequence, availableS: number): BookSequence & { scale: number } {
  const len = sequenceLength(seq);
  const room = Number.isFinite(availableS) ? availableS - OPEN_HOLD_S[seq.name] : len;
  const scale = Math.min(1, Math.max(MIN_SCALE, room / len));
  return { name: seq.name, appear: seq.appear * scale, awaken: seq.awaken * scale, open: seq.open * scale, reveal: seq.reveal * scale, scale };
}

export interface BookFrame {
  phase: BookPhase;
  /** 0→1 while the closed book fades in and rises. */
  appear: number;
  /** 0→1 through the awakening. */
  awaken: number;
  /** Glow of the Ψ symbol and the gold trim, 0–1. */
  glow: number;
  /** How strongly the book trembles with the magic, 0–1. */
  shake: number;
  /** How far the particles have gathered around the book, 0–1. */
  gather: number;
  /** Visibility of the magical energy rings, 0–1. */
  rings: number;
  /** Front cover: 0 closed → 1 fully open (eased). */
  open: number;
  /** 0→1: the flying pages turn from right to left (see pageTurn). */
  pages: number;
  /** "Psychometrician" and the Ψ on the page: 0 hidden → 1 fully written. */
  reveal: number;
  /** Light burst, 0–1 (peaks as the pages reveal, and again on the way out). */
  burst: number;
  /** Light rays from the pages, 0–1. */
  rays: number;
  /** Seconds since the book became idle (0 before). */
  idle: number;
  /** 0→1 during the final burst and fade (TRANSITION). */
  out: number;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const easeInOutCubic = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const easeOutCubic = (x: number) => 1 - (1 - x) ** 3;
const smooth = (a: number, b: number, x: number) => {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
/** A quick rise then a slower fall, 0→1→0 over x in [0, 1]. */
function pulse(x: number): number {
  if (x <= 0 || x >= 1) return 0;
  return x < 0.15 ? x / 0.15 : (1 - (x - 0.15) / 0.85) ** 2;
}

/**
 * The book at `t` seconds after it appeared. `leaveAt`: seconds (same clock) when the launch
 * screen started to leave, or null while it stays.
 */
export function bookFrame(t: number, seq: BookSequence, leaveAt: number | null = null): BookFrame {
  const a = seq.appear;
  const b = a + seq.awaken;
  const c = b + seq.open;
  const d = c + seq.reveal;
  const time = Math.max(0, t);

  const appear = easeOutCubic(clamp01(time / a));
  const awaken = clamp01((time - a) / seq.awaken);
  const openRaw = clamp01((time - b) / seq.open);
  const revealRaw = clamp01((time - c) / seq.reveal);

  let phase: BookPhase = time < a ? 'closed' : time < b ? 'awakening' : time < c ? 'opening' : time < d ? 'revelation' : 'idle';
  const f: BookFrame = {
    phase,
    appear,
    awaken,
    glow: Math.max(0.15 * appear, smooth(0, 0.7, awaken)),
    // Builds up through the awakening, settles as the cover lifts.
    shake: smooth(0.35, 0.9, awaken) * (1 - smooth(0, 0.35, openRaw)),
    gather: smooth(0, 1, awaken) * (1 - smooth(0.2, 1, revealRaw) * 0.6),
    rings: smooth(0.15, 1, awaken),
    open: easeInOutCubic(openRaw),
    // The pages follow the cover once it is a quarter of the way open.
    pages: clamp01((openRaw - 0.22) / 0.78),
    reveal: smooth(0.1, 0.85, revealRaw),
    burst: pulse(time >= c ? (time - c) / Math.max(0.35, seq.reveal) : 0),
    rays: smooth(0.05, 0.7, revealRaw),
    idle: Math.max(0, time - d),
    out: 0,
  };
  if (leaveAt !== null && time >= leaveAt) {
    phase = 'transition';
    f.phase = phase;
    f.out = clamp01((time - leaveAt) / TRANSITION_S);
    f.burst = Math.max(f.burst, pulse(f.out) * 0.9);
    f.rays = Math.max(f.rays, f.out);
  }
  return f;
}

/** How far flying page `k` (0 turns first) has turned, 0 (on the right) → 1 (on the left). */
export function pageTurn(k: number, pages: number, n = FLYING_PAGES): number {
  const span = 0.52;
  const step = n > 1 ? (1 - span) / (n - 1) : 0;
  return easeInOutCubic(clamp01((pages - k * step) / span));
}

/**
 * Gentle flutter of the top page while the book is open: a small lift every few seconds, then
 * it settles back (the book itself stays open).
 */
export function idleFlutter(idleS: number): number {
  if (idleS <= 0.6) return 0;
  const period = 3.4;
  const x = ((idleS - 0.6) % period) / period;
  return x < 0.5 ? Math.sin((x / 0.5) * Math.PI) * 0.12 : 0;
}
