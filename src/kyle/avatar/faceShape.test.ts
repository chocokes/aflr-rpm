import { describe, expect, it } from 'vitest';
import { DRAWN_SHAPES, faceDrawing, PAINTED_MOUTH } from './faceShape';

describe('drawn face', () => {
  it('draws nothing at rest, so the model’s own painted face shows', () => {
    expect(faceDrawing({})).toMatchObject({ show: 0, lidLeft: 0, lidRight: 0, openUp: 0, openDown: 0 });
  });

  it('starts from the painted mouth and turns its frown into a smile', () => {
    expect(faceDrawing({ mouthSmile: 0.01 }).curve).toBeCloseTo(PAINTED_MOUTH.curve, 2);
    expect(Math.abs(faceDrawing({ mouthSmile: 0.4 }).curve)).toBeLessThan(0.002);
    expect(faceDrawing({ mouthSmile: 1 }).curve).toBeGreaterThan(0.02);
  });

  it('opens widest for A, spreads for E and I, and rounds for O and U', () => {
    const [aa, ih, ee, oh, ou] = (['aa', 'ih', 'ee', 'oh', 'ou'] as const).map((k) => { const d = faceDrawing({ mouthSmile: 0.6, [k]: 1 }); return { ...d, gap: d.openUp + d.openDown }; });
    expect(aa.gap).toBeGreaterThan(oh.gap);
    expect(oh.gap).toBeGreaterThan(ih.gap);
    expect(ee.halfWidth).toBeGreaterThan(aa.halfWidth);
    expect(ou.halfWidth).toBeLessThan(oh.halfWidth);
    expect(Math.min(oh.round, ou.round)).toBe(1);
    expect([ee.teeth, ih.teeth, ou.teeth]).toEqual([1, 1, 0]);
  });

  it('keeps every value in range for any mix of shapes', () => {
    const all = faceDrawing(Object.fromEntries(DRAWN_SHAPES.map((k) => [k, 3])));
    expect(all.lidLeft).toBe(1);
    expect(all.show).toBe(1);
    expect(all.openUp + all.openDown).toBeLessThan(0.06);
    expect(all.halfWidth).toBeLessThan(0.06);
    expect(Object.values(all).every(Number.isFinite)).toBe(true);
  });

  it('winks one eye, and arches closed eyes when he is happy', () => {
    expect(faceDrawing({ blinkRight: 1 })).toMatchObject({ lidRight: 1, lidLeft: 0 });
    expect(faceDrawing({ eyeHappy: 1 })).toMatchObject({ lidRight: 1, lidLeft: 1, happyEyes: 1 });
    expect(faceDrawing({ blink: 1 }).happyEyes).toBe(0);
  });
});
