import { describe, expect, it } from 'vitest';
import { seededRandom } from '@/lib/utils';
import { ProceduralMotion, type MotionInput } from './motion';

const base: Omit<MotionInput, 'dt'> = { talking: false, speechEnergy: 0, expression: 'neutral', reducedMotion: false };

function run(m: ProceduralMotion, seconds: number, input: Partial<MotionInput> = {}, dt = 1 / 30) {
  const out = [];
  for (let t = 0; t < seconds; t += dt) out.push(m.update({ ...base, ...input, dt }));
  return out;
}

describe('ProceduralMotion', () => {
  it('blinks naturally: a few times in 12 seconds, fully closing each time', () => {
    const frames = run(new ProceduralMotion(seededRandom(7)), 12);
    let blinks = 0;
    for (let i = 1; i < frames.length; i++) if (frames[i].blink >= 0.99 && frames[i - 1].blink < 0.99) blinks++;
    expect(blinks).toBeGreaterThanOrEqual(2);
    expect(blinks).toBeLessThanOrEqual(8);
    expect(frames.every((f) => f.blink >= 0 && f.blink <= 1)).toBe(true);
  });

  it('can blink first at a set time (the launch screen)', () => {
    const dt = 1 / 30;
    const frames = run(new ProceduralMotion(seededRandom(5), 1.1), 4, {}, dt);
    const at = (i: number) => (i + 1) * dt;
    const first = frames.findIndex((f) => f.blink > 0);
    expect(at(first)).toBeGreaterThanOrEqual(1.1 - 1e-9);
    expect(at(first)).toBeLessThan(1.1 + 2 * dt);
    // A full blink follows straight away.
    expect(Math.max(...frames.slice(first, first + 8).map((f) => f.blink))).toBeGreaterThan(0.9);
  });

  it('is deterministic for a given random source', () => {
    const a = run(new ProceduralMotion(seededRandom(3)), 3);
    const b = run(new ProceduralMotion(seededRandom(3)), 3);
    expect(a).toEqual(b);
  });

  it('only nods when speech energy rises while talking', () => {
    const silent = run(new ProceduralMotion(seededRandom(1)), 2, { talking: false, speechEnergy: 1 });
    const quiet = run(new ProceduralMotion(seededRandom(1)), 2, { talking: false, speechEnergy: 0 });
    expect(silent.map((f) => f.pitch)).toEqual(quiet.map((f) => f.pitch));
    const m = new ProceduralMotion(seededRandom(1));
    run(m, 0.5, { talking: true, speechEnergy: 0 });
    const ref = new ProceduralMotion(seededRandom(1));
    run(ref, 0.5, { talking: true, speechEnergy: 0 });
    const kicked = run(m, 0.3, { talking: true, speechEnergy: 1 });
    const flat = run(ref, 0.3, { talking: true, speechEnergy: 0 });
    const diff = Math.max(...kicked.map((f, i) => Math.abs(f.pitch - flat[i].pitch)));
    expect(diff).toBeGreaterThan(0.005);
  });

  it('reduced motion keeps head movement small', () => {
    const full = run(new ProceduralMotion(seededRandom(5)), 20, { talking: true, speechEnergy: 0.5 });
    const calm = run(new ProceduralMotion(seededRandom(5)), 20, { talking: true, speechEnergy: 0.5, reducedMotion: true });
    const range = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
    expect(range(calm.map((f) => f.yaw))).toBeLessThan(range(full.map((f) => f.yaw)) * 0.5);
  });

  it('thinking raises the gaze', () => {
    const frames = run(new ProceduralMotion(seededRandom(9)), 4, { expression: 'thinking' });
    const avgY = frames.slice(-30).reduce((s, f) => s + f.gazeY, 0) / 30;
    expect(avgY).toBeGreaterThan(0.2);
  });
});
