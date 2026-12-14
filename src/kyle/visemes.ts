/**
 * Viseme engine for HIMMEL's mouth.
 *
 * Two honest modes, never random movement:
 *  - "text-timed": the browser speech engine gives no audio or phoneme timestamps, only word
 *    boundary events. Each spoken word is converted to an approximate viseme sequence from its
 *    spelling (English and Filipino spelling rules) and played back over the word's estimated
 *    duration, starting at the moment the engine reports that word. This is an approximation,
 *    not phoneme-accurate lip sync.
 *  - "amplitude": when real audio is available (cloud voice), the mouth follows the audio's
 *    loudness and a rough spectral balance. Also an approximation, labelled as such.
 *
 * When speech pauses or stops, the timeline is cleared and the mouth returns to neutral.
 */

export const VISEMES = ['A', 'E', 'I', 'O', 'U', 'MBP', 'FV', 'L', 'S', 'neutral'] as const;
export type Viseme = (typeof VISEMES)[number];
export type VisemeWeights = Record<Viseme, number>;
export type LipSyncMode = 'none' | 'text-timed' | 'text-estimated' | 'amplitude';

export const LIP_SYNC_LABEL: Record<LipSyncMode, string> = {
  none: 'No lip sync (voice off)',
  'text-timed': 'Lip sync: estimated from words, timed to the voice',
  'text-estimated': 'Lip sync: estimated timing (this voice reports no word timing)',
  amplitude: 'Lip sync: follows the audio volume (approximate)',
};

export function emptyWeights(): VisemeWeights {
  return { A: 0, E: 0, I: 0, O: 0, U: 0, MBP: 0, FV: 0, L: 0, S: 0, neutral: 1 };
}

/** How open the jaw is for each viseme (0 closed – 1 wide). */
export const JAW: Record<Viseme, number> = { A: 1, E: 0.55, I: 0.35, O: 0.75, U: 0.4, MBP: 0, FV: 0.15, L: 0.4, S: 0.2, neutral: 0 };

const VOWEL_GROUPS: [RegExp, Viseme][] = [
  [/^(oo|ou|uu)/, 'U'],
  [/^(ee|ea|ie|ei|ey)/, 'I'],
  [/^(ai|ay)/, 'E'],
  [/^(oa|ow|oe|au|aw)/, 'O'],
  [/^a/, 'A'],
  [/^e/, 'E'],
  [/^[iy]/, 'I'],
  [/^o/, 'O'],
  [/^u/, 'U'],
];
const CONSONANT_GROUPS: [RegExp, Viseme | null][] = [
  [/^(ph|f|v)/, 'FV'],
  [/^(sh|ch|tch|th|ng|ts|dy|sy|ny)/, 'S'],
  [/^[mbp]/, 'MBP'],
  [/^[szcxj]/, 'S'],
  [/^[tdnl]/, 'L'],
  [/^[w]/, 'U'],
  [/^[r]/, 'O'],
  [/^[kgqh]/, 'E'],
  [/^[^a-z]/, null],
];

/** Approximate visemes for one written word (letters only; digits are spelled out roughly). */
export function wordToVisemes(word: string): Viseme[] {
  let w = word.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
  w = w.replace(/\d/g, (d) => ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][Number(d)]);
  w = w.replace(/[^a-z]/g, '');
  // Silent final "e" in English ("make", "these") is not voiced.
  if (w.length > 3 && /[^aeiou]e$/.test(w)) w = w.slice(0, -1);
  const out: Viseme[] = [];
  let i = 0;
  while (i < w.length) {
    const rest = w.slice(i);
    let matched = false;
    for (const [re, v] of VOWEL_GROUPS) {
      const m = rest.match(re);
      if (m) { out.push(v); i += m[0].length; matched = true; break; }
    }
    if (matched) continue;
    for (const [re, v] of CONSONANT_GROUPS) {
      const m = rest.match(re);
      if (m) { if (v) out.push(v); i += m[0].length; matched = true; break; }
    }
    if (!matched) i++;
  }
  // Collapse immediate repeats ("ll", "ss").
  return out.filter((v, k) => k === 0 || v !== out[k - 1]);
}

const isVowel = (v: Viseme) => v === 'A' || v === 'E' || v === 'I' || v === 'O' || v === 'U';

/** Rough syllable count, used to estimate how long a word takes to say. */
export function syllables(word: string): number {
  const vs = wordToVisemes(word).filter(isVowel).length;
  return Math.max(1, vs);
}

/** Estimated milliseconds to say a word at a given speech rate (1 = normal). */
export function estimateWordMs(word: string, rate = 1): number {
  const base = 120 + syllables(word) * 175;
  return base / Math.max(0.5, Math.min(2, rate));
}

interface Keyframe { v: Viseme; t0: number; t1: number }

/**
 * A short schedule of visemes in absolute time (ms, same clock as performance.now()).
 * Words are added when the speech engine reports them; frames are sampled every render.
 */
export class VisemeTimeline {
  private keys: Keyframe[] = [];

  clear() { this.keys = []; }

  get endsAt(): number { return this.keys.length ? this.keys[this.keys.length - 1].t1 : 0; }

  /** Schedules one word starting at `startMs` and lasting `durationMs`. */
  addWord(word: string, startMs: number, durationMs: number) {
    const seq = wordToVisemes(word);
    if (!seq.length) return;
    // Vowels get more time than consonants.
    const weights = seq.map((v) => (isVowel(v) ? 1 : 0.55));
    const total = weights.reduce((a, b) => a + b, 0);
    // Cut off anything still scheduled after this word begins (a new boundary wins).
    this.keys = this.keys.filter((k) => k.t0 < startMs).map((k) => (k.t1 > startMs ? { ...k, t1: startMs } : k));
    let t = startMs;
    const speaking = durationMs * 0.88; // a short closure between words
    seq.forEach((v, k) => {
      const d = (weights[k] / total) * speaking;
      this.keys.push({ v, t0: t, t1: t + d });
      t += d;
    });
    if (this.keys.length > 400) this.keys = this.keys.slice(-200);
  }

  /** Schedules a whole sentence from an estimated start time (used when no word timing is reported). */
  addSentenceEstimate(text: string, startMs: number, rate = 1): number {
    let t = startMs;
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const d = estimateWordMs(word, rate);
      this.addWord(word, t, d);
      t += d + (/[,;:]$/.test(word) ? 220 / rate : /[.!?]$/.test(word) ? 380 / rate : 30);
    }
    return t;
  }

  /** Blended viseme weights at time `now`, with short cross-fades for coarticulation. */
  sample(now: number): VisemeWeights {
    const w = emptyWeights();
    const fade = 55;
    let total = 0;
    for (const k of this.keys) {
      if (now < k.t0 - fade || now > k.t1 + fade) continue;
      let a = 1;
      if (now < k.t0) a = 1 - (k.t0 - now) / fade;
      else if (now > k.t1) a = 1 - (now - k.t1) / fade;
      a = Math.max(0, Math.min(1, a));
      if (a <= 0) continue;
      w[k.v] = Math.max(w[k.v], a);
      total = Math.max(total, a);
    }
    w.neutral = Math.max(0, 1 - total);
    return w;
  }
}

/**
 * Amplitude-based approximation for real audio. `rms` is 0–1 loudness; `centroid` is the
 * spectral centroid as a 0–1 fraction of the analysed band. Bright sounds lean toward
 * "S/E/I" shapes, dark sounds toward "O/U", mid toward "A". Silence closes the mouth.
 */
export function amplitudeToWeights(rms: number, centroid: number, noiseFloor = 0.02): VisemeWeights {
  const w = emptyWeights();
  const level = Math.max(0, Math.min(1, (rms - noiseFloor) * 6));
  if (level <= 0.02) return w;
  if (centroid > 0.45) { w.S = level * 0.6; w.E = level * 0.5; w.I = level * 0.3; }
  else if (centroid < 0.18) { w.O = level * 0.7; w.U = level * 0.5; }
  else { w.A = level * 0.85; w.E = level * 0.25; }
  w.neutral = Math.max(0, 1 - level);
  return w;
}

/** Overall mouth openness implied by a set of weights (0–1). */
export function jawOpen(w: VisemeWeights): number {
  let j = 0;
  for (const v of VISEMES) j = Math.max(j, w[v] * JAW[v]);
  return j;
}
