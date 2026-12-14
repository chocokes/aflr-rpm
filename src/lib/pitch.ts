/**
 * Fundamental-frequency (voice pitch) measurement, used to check what a voice actually sounds
 * like instead of trusting its name. A YIN-style estimator (de Cheveigné & Kawahara, 2002):
 * cumulative-mean-normalised difference, absolute threshold, parabolic interpolation.
 *
 * Plain TypeScript with no DOM or Node APIs, so the app (cloud voice preview) and
 * scripts/voice-check.mjs (server voice check) share it.
 */

export interface PitchOptions { minHz?: number; maxHz?: number; threshold?: number; minRms?: number }

/** Estimates the pitch of one frame in Hz, or null when the frame is silent or unvoiced. */
export function estimatePitch(frame: ArrayLike<number>, sampleRate: number, opts: PitchOptions = {}): number | null {
  const minHz = opts.minHz ?? 60;
  const maxHz = opts.maxHz ?? 400;
  const threshold = opts.threshold ?? 0.15;
  const minRms = opts.minRms ?? 0.01;
  const n = frame.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += frame[i] * frame[i];
  if (Math.sqrt(sum / n) < minRms) return null;

  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxLag = Math.min(Math.floor(n / 2), Math.ceil(sampleRate / minHz));
  if (maxLag <= minLag + 2) return null;
  const w = n - maxLag;
  const d = new Float64Array(maxLag + 2);
  for (let lag = 1; lag <= maxLag + 1; lag++) {
    let s = 0;
    for (let i = 0; i < w; i++) {
      const diff = frame[i] - frame[i + lag];
      s += diff * diff;
    }
    d[lag] = s;
  }
  // Cumulative mean normalised difference.
  const cmnd = new Float64Array(maxLag + 2);
  cmnd[0] = 1;
  let running = 0;
  for (let lag = 1; lag <= maxLag + 1; lag++) {
    running += d[lag];
    cmnd[lag] = running > 0 ? (d[lag] * lag) / running : 1;
  }
  let lag = -1;
  for (let t = minLag; t <= maxLag; t++) {
    if (cmnd[t] < threshold) {
      while (t + 1 <= maxLag && cmnd[t + 1] < cmnd[t]) t++;
      lag = t;
      break;
    }
  }
  if (lag < 0) return null;
  // Parabolic interpolation around the dip for sub-sample accuracy.
  const a = cmnd[lag - 1];
  const b = cmnd[lag];
  const c = cmnd[lag + 1];
  const denom = a - 2 * b + c;
  const shift = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
  const period = lag + (Math.abs(shift) < 1 ? shift : 0);
  const hz = sampleRate / period;
  return hz >= minHz && hz <= maxHz ? hz : null;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Collects per-frame estimates from a stream of audio frames and reports the median. */
export class PitchTracker {
  private values: number[] = [];
  private readonly opts: PitchOptions;
  constructor(opts: PitchOptions = {}) { this.opts = opts; }
  push(frame: ArrayLike<number>, sampleRate: number) {
    const hz = estimatePitch(frame, sampleRate, this.opts);
    if (hz !== null) this.values.push(hz);
  }
  get voicedFrames() { return this.values.length; }
  result(): number | null { return this.values.length >= 5 ? median(this.values) : null; }
  reset() { this.values = []; }
}

/** Measures a whole recording: median pitch over voiced 40 ms frames (20 ms hop). */
export function measureRecording(samples: ArrayLike<number>, sampleRate: number, opts: PitchOptions = {}): { medianHz: number | null; voicedFrames: number; frames: number } {
  const size = Math.round(sampleRate * 0.04);
  const hop = Math.round(sampleRate * 0.02);
  const tracker = new PitchTracker(opts);
  let frames = 0;
  const buf = new Float32Array(size);
  for (let start = 0; start + size <= samples.length; start += hop) {
    for (let i = 0; i < size; i++) buf[i] = samples[start + i];
    tracker.push(buf, sampleRate);
    frames++;
  }
  return { medianHz: tracker.result(), voicedFrames: tracker.voicedFrames, frames };
}

/**
 * Typical speaking pitch (mean F0) of adults: men roughly 85–180 Hz, women roughly 165–255 Hz
 * (Titze, Principles of Voice Production; Baken & Orlikoff). The ranges overlap, so a reading
 * is described, never turned into a verdict about a voice's identity.
 */
export type PitchBand = 'low-male' | 'male' | 'overlap' | 'above-male';
export function describePitch(hz: number): { band: PitchBand; text: string } {
  if (hz < 85) return { band: 'low-male', text: 'very low, below the typical adult male range' };
  if (hz <= 165) return { band: 'male', text: 'in the typical adult male speaking range' };
  if (hz <= 180) return { band: 'overlap', text: 'at the top of the male range, where male and female voices overlap' };
  return { band: 'above-male', text: 'above the typical adult male speaking range' };
}
