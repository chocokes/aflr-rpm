import { describe, expect, it } from 'vitest';
import { describePitch, estimatePitch, measureRecording, median } from './pitch';

/**
 * A voice-like test signal: a glottal pulse train at f0 (rich in harmonics) shaped by two
 * resonances, like a vowel. Its true pitch is f0 even though its strongest frequencies are
 * the formants, which is what trips naive "loudest frequency" estimators.
 */
function vowel(f0: number, seconds: number, rate = 48000, formants: [number, number] = [700, 1200]): Float32Array {
  const n = Math.round(seconds * rate);
  const out = new Float32Array(n);
  const period = rate / f0;
  // Two-pole resonators per formant.
  const res = formants.map((f) => {
    const r = Math.exp((-Math.PI * 100) / rate);
    return { a1: 2 * r * Math.cos((2 * Math.PI * f) / rate), a2: -r * r, y1: 0, y2: 0 };
  });
  let next = 0;
  for (let i = 0; i < n; i++) {
    let x = 0;
    if (i >= next) { x = 1; next += period; }
    let y = x;
    for (const r of res) {
      const v = y + r.a1 * r.y1 + r.a2 * r.y2;
      r.y2 = r.y1;
      r.y1 = v;
      y = v;
    }
    out[i] = y;
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < n; i++) out[i] = (out[i] / peak) * 0.5;
  return out;
}

describe('estimatePitch', () => {
  it.each([[95], [110], [128], [150], [210], [240]])('measures a %d Hz vowel within 2%%', (f0) => {
    const frame = vowel(f0, 0.042).subarray(0, 2048);
    const hz = estimatePitch(frame, 48000);
    expect(hz).not.toBeNull();
    expect(Math.abs((hz as number) - f0) / f0).toBeLessThan(0.02);
  });

  it('measures at 22.05 kHz and 24 kHz sample rates (common TTS output)', () => {
    for (const rate of [22050, 24000]) {
      const hz = estimatePitch(vowel(118, 0.05, rate), rate);
      expect(Math.abs((hz as number) - 118)).toBeLessThan(2.5);
    }
  });

  it('returns null for silence and for noise', () => {
    expect(estimatePitch(new Float32Array(2048), 48000)).toBeNull();
    let seed = 7;
    const noise = Float32Array.from({ length: 2048 }, () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 0.6; });
    expect(estimatePitch(noise, 48000)).toBeNull();
  });
});

describe('measureRecording', () => {
  it('reports the median over a recording with a pause in the middle', () => {
    const a = vowel(112, 0.6);
    const b = vowel(124, 0.6);
    const all = new Float32Array(a.length + 24000 + b.length);
    all.set(a, 0);
    all.set(b, a.length + 24000);
    const m = measureRecording(all, 48000);
    expect(m.voicedFrames).toBeGreaterThan(40);
    expect(m.voicedFrames).toBeLessThan(m.frames);
    expect(m.medianHz).toBeGreaterThan(108);
    expect(m.medianHz).toBeLessThan(128);
  });
});

describe('describePitch / median', () => {
  it('describes ranges without claiming identity', () => {
    expect(describePitch(110).band).toBe('male');
    expect(describePitch(172).band).toBe('overlap');
    expect(describePitch(215).band).toBe('above-male');
    expect(describePitch(70).band).toBe('low-male');
  });
  it('median', () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});
