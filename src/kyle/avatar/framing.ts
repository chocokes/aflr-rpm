/**
 * Where the camera stands for each kind of avatar view. HIMMEL is 1.8 units tall with a large head
 * (chin at 0.84), so small views show his face, wide or short ones show him from the waist up, and
 * tall ones his whole figure.
 */
export type Framing = 'portrait' | 'upper';

/** Vertical field of view in degrees. */
export const FOV = 30;

interface Shot { x: number; y: number; h: number; w: number; /** camera height above its target */ lift: number; feet: boolean }

const SHOTS = {
  /** Head and collar, for round and compact views. */
  face: { x: 0.01, y: 1.25, h: 1.04, w: 1.04, lift: 0, feet: false },
  /** Waist up, with room for his nods and hops. */
  bust: { x: 0.01, y: 1.2, h: 1.42, w: 1.2, lift: 0, feet: false },
  /** The whole figure, seen slightly from above so the shadow under his shoes shows. */
  figure: { x: 0.03, y: 0.93, h: 2.06, w: 1.26, lift: 0.35, feet: true },
} satisfies Record<string, Shot>;

/** The figure is only shown whole where his face still ends up big enough to read his mouth. */
export function shotFor(framing: Framing, width: number, height: number): keyof typeof SHOTS {
  if (framing === 'portrait') return 'face';
  return height >= 260 && height >= width * 1.15 ? 'figure' : 'bust';
}

export function cameraFor(framing: Framing, width: number, height: number) {
  const s: Shot = SHOTS[shotFor(framing, width, height)];
  const aspect = width / Math.max(1, height);
  const t = Math.tan((FOV * Math.PI) / 360);
  const dist = Math.max(s.h / 2 / t, s.w / 2 / (t * aspect)) + 0.3; // + the depth of his face
  return { position: [s.x, s.y + s.lift, dist] as [number, number, number], target: [s.x, s.y, 0] as [number, number, number], feet: s.feet };
}
