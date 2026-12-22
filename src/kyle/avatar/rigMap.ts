/**
 * How HIMMEL's abstract face and body controls map onto his model
 * (assets/original/rg141uu1.glb → public/assets/models/himmel.glb).
 *
 * The uploaded model has no skeleton, animation clips or facial controls. The names below belong to
 * what the build and the app add to it: body motions and small surface shifts (gaze, eyebrows,
 * chin) from scripts/prepare-himmel-model.mjs, and eyelids and mouth shapes drawn by faceLayer.ts.
 * Both hands are in his pockets and part of the same surface, so there is no waving or thumbs-up:
 * greetings are a bow and a nod, celebrations a small hop.
 *
 * Everything is looked up by name and missing names are skipped, so a properly rigged model with
 * the same names can take over from the added parts.
 */
import type { Viseme } from '@/kyle/visemes';
import type { Expression, Intent } from '@/kyle/expressions';

export type MorphWeights = Partial<Record<string, number>>;

/** Mouth shapes driven by speech. */
export const VISEME_CHANNEL = ['aa', 'ih', 'ou', 'ee', 'oh'] as const;

/**
 * Each speech viseme as a mix of the five vowel shapes. Closed-lip sounds (M/B/P) are the
 * absence of any open shape; F/V, L and S are partial, teeth-forward openings.
 */
export const VISEME_MORPHS: Record<Viseme, MorphWeights> = {
  A: { aa: 1 },
  E: { ee: 0.7, aa: 0.3 },
  I: { ih: 0.85, ee: 0.2 },
  O: { oh: 1 },
  U: { ou: 1 },
  MBP: {},
  FV: { ih: 0.3, ee: 0.2 },
  L: { aa: 0.35, ih: 0.25 },
  S: { ee: 0.45, ih: 0.25 },
  neutral: {},
};

/** The chin follows how far speech opens the mouth. */
export const JAW_SHAPE = 'jaw';

/**
 * Sustained expressions. The model's painted face frowns, with its eyebrows drawn down, so
 * mouthSmile 0 is that frown, 0.5 a level mouth and 1 a full smile; browInnerUp relaxes the brows.
 */
export const EXPRESSION_MORPHS: Record<Expression, MorphWeights> = {
  neutral: { mouthSmile: 0.55, browInnerUp: 0.35 },
  friendly: { mouthSmile: 0.85, browInnerUp: 0.6 },
  happy: { mouthSmile: 1, eyeSquint: 0.35, browUp: 0.4, browInnerUp: 0.5 },
  excited: { mouthSmile: 0.9, mouthGrin: 0.75, browUp: 0.8, browInnerUp: 0.35 },
  thinking: { mouthSmile: 0.3, mouthSmirk: 0.35, browUp: 0.15, eyeSquint: 0.25 },
  listening: { mouthSmile: 0.75, browUp: 0.45, browInnerUp: 0.4 },
  explaining: { mouthSmile: 0.7, browUp: 0.35, browInnerUp: 0.3 },
  curious: { mouthSmile: 0.6, mouthSmirk: 0.4, browUp: 0.7, browInnerUp: 0.2 },
  surprised: { mouthO: 0.8, browUp: 1, browInnerUp: 0.4 },
  encouraging: { mouthSmile: 0.95, browInnerUp: 0.8, eyeSquint: 0.2 },
  concerned: { mouthSmile: 0.2, browInnerUp: 1 },
};

/** Expression shapes that also move the mouth; softened while speaking so visemes read clearly. */
export const MOUTH_AFFECTING = new Set(['mouthSmile', 'mouthGrin', 'mouthO', 'mouthSmirk']);

/** Expression shapes that close the eyes (blinks are suppressed by this amount). */
export const EYES_CLOSED = ['eyeHappy'];

/** A short accent played once when an expression begins (for example a wink of encouragement). */
export const EXPRESSION_ACCENT: Partial<Record<Expression, { morph: string; peak: number; duration: number }>> = {
  encouraging: { morph: 'blinkRight', peak: 1, duration: 0.42 },
  happy: { morph: 'eyeHappy', peak: 1, duration: 0.9 },
};

export const BLINK = 'blink';
export const GAZE = { left: 'lookLeft', right: 'lookRight', up: 'lookUp', down: 'lookDown' } as const;

export const BONES = { head: 'Head', neck: 'Neck', chest: 'Chest', spine: 'Spine' } as const;

/** Body motions added by the build (all are seamless loops). */
export const CLIPS = {
  idle: 'Idle',
  talk: 'Talk',
  listen: 'Listen',
  greet: 'Greet',
  explain: 'Explain',
  think: 'Think',
  celebrate: 'Celebrate',
  surprised: 'Surprised',
  concerned: 'Concerned',
} as const;
export type ClipKey = keyof typeof CLIPS;

export interface Gesture { clip: ClipKey; /** seconds to hold; 0 = hold while the expression lasts */ hold: number }

/**
 * Which body gesture accompanies a new sentence. Chosen from the sentence's intent (and the
 * resulting expression), never at random.
 */
export function gestureForCue(intent: Intent | undefined, expression: Expression): Gesture | null {
  const g = intentGesture(intent);
  if (g) return g;
  if (expression === 'thinking') return { clip: 'think', hold: 0 };
  if (expression === 'concerned') return { clip: 'concerned', hold: 0 };
  return null;
}

/** The gesture a sentence's intent calls for by itself (a bow for a greeting, and so on). */
export function intentGesture(intent: Intent | undefined): Gesture | null {
  switch (intent) {
    case 'greeting': return { clip: 'greet', hold: 1.9 };
    case 'correct':
    case 'celebration': return { clip: 'celebrate', hold: 2.2 };
    case 'surprise': return { clip: 'surprised', hold: 1.4 };
    case 'explanation': return { clip: 'explain', hold: 2.8 };
    default: return null;
  }
}

/**
 * Which sentence's gesture to cue on this frame. A sentence can be shorter than the time between
 * two rendered frames (a slow device, a capped frame rate), and would then never be seen: when
 * sentences `firstUnseen`..`index - 1` were spoken since the last frame, the latest of them with a
 * gesture of its own is cued, unless the current sentence has one.
 */
export function cueIndex(segments: readonly { intent?: Intent }[], index: number, firstUnseen: number): number {
  if (intentGesture(segments[index]?.intent)) return index;
  for (let i = index - 1; i >= Math.max(0, firstUnseen); i--) {
    if (intentGesture(segments[i]?.intent)) return i;
  }
  return index;
}

/** Gestures held while HIMMEL is silent, from the resting expression. */
export function restingGesture(expression: Expression): Gesture | null {
  if (expression === 'listening') return { clip: 'listen', hold: 0 };
  if (expression === 'thinking') return { clip: 'think', hold: 0 };
  if (expression === 'concerned') return { clip: 'concerned', hold: 0 };
  return null;
}
