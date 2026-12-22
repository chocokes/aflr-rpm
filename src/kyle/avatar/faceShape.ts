/**
 * The drawn part of HIMMEL's face as numbers (pure maths, no three.js).
 *
 * The uploaded model's mouth and eyes are painted on, with no mouth, jaw or eyelid controls. The
 * app draws eyelids and mouth shapes over the paint instead (see faceLayer.ts). This file turns
 * named weights (the same names a rigged model would use) into eyelid positions and the outline
 * of the mouth. With every weight at zero nothing is drawn and the model's own painted face shows.
 */

/** Shapes drawn on the face, each 0–1. */
export const DRAWN_SHAPES = [
  'blink', 'blinkLeft', 'blinkRight', 'eyeHappy', 'eyeSquint',
  'aa', 'ih', 'ou', 'ee', 'oh',
  'mouthSmile', 'mouthGrin', 'mouthO', 'mouthSmirk',
] as const;
export type DrawnShape = (typeof DRAWN_SHAPES)[number];
export type DrawnWeights = Partial<Record<DrawnShape, number>>;

/** Lengths are in model units (HIMMEL is 1.8 tall; his painted mouth is 0.08 wide). */
export interface FaceDrawing {
  /** 0 open – 1 closed. "Left" is HIMMEL's own left eye. */
  lidRight: number;
  lidLeft: number;
  /** 0 = closed eyes curve down (blink), 1 = they arch up (happy). */
  happyEyes: number;
  /** 0 = the painted mouth is shown untouched, 1 = the drawn mouth replaces it. */
  show: number;
  halfWidth: number;
  /** Height of the corners over the middle: negative frowns, positive smiles. */
  curve: number;
  /** One corner higher than the other. */
  skew: number;
  /** How far the lips part, above and below the resting line. */
  openUp: number;
  openDown: number;
  /** 0 = pointed corners, 1 = round. */
  round: number;
  teeth: number;
}

/** The painted mouth, so the drawn one starts from exactly that shape. */
export const PAINTED_MOUTH = { halfWidth: 0.041, curve: -0.021 };

/** Height, width factor, roundness and visible teeth of each open shape. */
const OPEN: Partial<Record<DrawnShape, { h: number; w: number; round: number; teeth: number; up: number }>> = {
  aa: { h: 0.058, w: 1.05, round: 0.75, teeth: 0.45, up: 0.3 },
  ih: { h: 0.022, w: 1.15, round: 0.5, teeth: 1, up: 0.35 },
  ee: { h: 0.028, w: 1.3, round: 0.45, teeth: 1, up: 0.3 },
  oh: { h: 0.05, w: 0.74, round: 1, teeth: 0, up: 0.45 },
  ou: { h: 0.03, w: 0.52, round: 1, teeth: 0, up: 0.5 },
  mouthO: { h: 0.034, w: 0.55, round: 1, teeth: 0, up: 0.5 },
  mouthGrin: { h: 0.036, w: 1.35, round: 0.35, teeth: 1, up: 0 },
};

const unit = (v: number) => Math.max(0, Math.min(1, v));

export function faceDrawing(w: DrawnWeights): FaceDrawing {
  const v = (k: DrawnShape) => unit(w[k] ?? 0);
  let sum = 0; let h = 0; let width = 0; let round = 0; let teeth = 0; let up = 0;
  for (const [k, o] of Object.entries(OPEN) as [DrawnShape, NonNullable<(typeof OPEN)[DrawnShape]>][]) {
    const a = v(k);
    if (!a) continue;
    sum += a; h += a * o.h; width += a * o.w; round += a * o.round; teeth += a * o.teeth; up += a * o.up;
  }
  const total = Math.max(1, sum);
  const open = Math.min(1, sum);
  const smile = Math.max(v('mouthSmile'), 0.9 * v('mouthGrin'));
  const smirk = v('mouthSmirk');
  const height = h / total;
  // 0 smile = the painted frown, 0.4 = level, 1 = a full smile. Open, round sounds relax the curve.
  const rest = PAINTED_MOUTH.curve + 0.052 * Math.max(smile, 0.45 * smirk);
  const roundness = sum > 0 ? round / sum : 0;
  const curve = rest * (1 - open * (1 - v('mouthGrin')) * (0.35 + 0.65 * roundness ** 2));
  const squint = 0.28 * v('eyeSquint');
  const happy = v('eyeHappy');
  const both = Math.max(v('blink'), happy, squint);
  return {
    lidRight: Math.max(both, v('blinkRight')),
    lidLeft: Math.max(both, v('blinkLeft')),
    happyEyes: both > 0.001 ? unit(happy / both) : 0,
    show: unit(Math.max(smile, smirk, sum) / 0.12),
    halfWidth: PAINTED_MOUTH.halfWidth * ((1 - open) * (1 + 0.18 * smile) + (sum > 0 ? (width / sum) * open : 0)),
    curve,
    skew: 0.012 * smirk * (1 - open),
    openUp: sum > 0 ? height * (up / sum) : 0,
    openDown: sum > 0 ? height * (1 - up / sum) : 0,
    round: roundness,
    teeth: sum > 0 ? teeth / sum : 0,
  };
}
