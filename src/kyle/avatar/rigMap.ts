/**
 * How HIMMEL's abstract face and body controls map onto the owner's rigged model
 * (assets/original/Kyle_rig.blend → public/kyle/model/kyle.glb).
 *
 * The model provides 33 face blendshapes (see manifest.json), a humanoid skeleton and eight
 * looping body clips. Everything here is looked up by name, and missing names are skipped, so a
 * re-exported model with fewer shapes degrades gracefully instead of breaking.
 */
import type { Viseme } from '@/kyle/visemes';
import type { Expression, Intent } from '@/kyle/expressions';

export type MorphWeights = Partial<Record<string, number>>;

/** Mouth blendshapes driven by speech (the five vowel shapes the model provides). */
export const VISEME_CHANNEL = ['aa', 'ih', 'ou', 'ee', 'oh'] as const;

/**
 * Each speech viseme as a mix of the model's vowel shapes. Closed-lip sounds (M/B/P) are the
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

/**
 * Sustained expressions built from the model's parts. The model's own "happy" closes both eyes
 * and "encouraging" is a wink, so they are used lightly (or as a brief accent) rather than held
 * through a whole sentence.
 */
export const EXPRESSION_MORPHS: Record<Expression, MorphWeights> = {
  neutral: { relaxed: 0.12 },
  friendly: { relaxed: 0.35, mouthSmile: 0.45 },
  happy: { eyeHappy: 0.55, mouthSmile: 0.8, blush: 0.35, browUp: 0.2 },
  excited: { eyeWide: 0.25, mouthGrin: 0.5, mouthSmile: 0.3, browUp: 0.5, blush: 0.3 },
  thinking: { thinking: 0.75, browDown: 0.1 },
  explaining: { mouthSmile: 0.25, browUp: 0.25, relaxed: 0.1 },
  curious: { browUpLeft: 0.55, eyeWide: 0.12, mouthSmirk: 0.3 },
  surprised: { surprised: 0.75, browUp: 0.4 },
  encouraging: { relaxed: 0.3, mouthSmile: 0.6, browInnerUp: 0.25, blush: 0.2 },
  concerned: { concerned: 0.75, browInnerUp: 0.35, mouthFrown: 0.2 },
};

/** Expression shapes that also move the mouth; softened while speaking so visemes read clearly. */
export const MOUTH_AFFECTING = new Set(['mouthSmile', 'mouthGrin', 'mouthFrown', 'mouthO', 'mouthSmirk', 'happy', 'surprised', 'concerned', 'thinking', 'encouraging', 'relaxed']);

/** Expression shapes that close the eyes (blinks are suppressed by this amount). */
export const EYES_CLOSED = ['eyeHappy', 'happy'];

/** A short accent played once when an expression begins (for example a wink of encouragement). */
export const EXPRESSION_ACCENT: Partial<Record<Expression, { morph: string; peak: number; duration: number }>> = {
  encouraging: { morph: 'blinkRight', peak: 1, duration: 0.42 },
  happy: { morph: 'happy', peak: 0.55, duration: 0.7 },
};

export const BLINK = 'blink';
export const GAZE = { left: 'lookLeft', right: 'lookRight', up: 'lookUp', down: 'lookDown' } as const;

export const BONES = { head: 'Head', neck: 'Neck', chest: 'Chest', upperChest: 'UpperChest', spine: 'Spine' } as const;

/** Body clips in the model (all are seamless loops). */
export const CLIPS = {
  idle: 'Idle',
  talk: 'Talk',
  wave: 'Wave',
  present: 'Present',
  think: 'Think',
  thumbsUp: 'ThumbsUp',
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

/** The gesture a sentence's intent calls for by itself (a wave for a greeting, and so on). */
export function intentGesture(intent: Intent | undefined): Gesture | null {
  switch (intent) {
    case 'greeting': return { clip: 'wave', hold: 1.9 };
    case 'correct':
    case 'celebration': return { clip: 'thumbsUp', hold: 2.2 };
    case 'surprise': return { clip: 'surprised', hold: 1.4 };
    case 'explanation': return { clip: 'present', hold: 2.8 };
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
  if (expression === 'thinking') return { clip: 'think', hold: 0 };
  if (expression === 'concerned') return { clip: 'concerned', hold: 0 };
  return null;
}
