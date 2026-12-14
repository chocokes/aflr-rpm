/**
 * The shared speech playback controller. Subtitles, voice controls and the avatar all read
 * from this one object, so the mouth can only move while HIMMEL's speech is actually playing.
 *
 * States: idle → preparing → speaking ⇄ paused → resuming → speaking … → stopped / error.
 *
 * Engines:
 *  - device: the browser's speech synthesis (works offline with local voices). Pausing is
 *    implemented as cancel-and-remember because pause() is unreliable on several mobile
 *    browsers; resuming restarts the current sentence.
 *  - cloud:  audio from the server gateway (/api/kyle-tts). Real pause/resume, and the mouth
 *    follows the audio signal.
 *  - text:   voice muted; subtitles advance at reading pace and the mouth stays closed.
 */
import { speakable, toSegments } from '@/lib/voice';
import { amplitudeToWeights, emptyWeights, estimateWordMs, VisemeTimeline, type LipSyncMode, type VisemeWeights } from '@/kyle/visemes';
import { expressionForIntent, inferIntent, type Expression, type Intent } from '@/kyle/expressions';

export type SpeechState = 'idle' | 'preparing' | 'speaking' | 'paused' | 'resuming' | 'stopped' | 'error';
export type SpeechEngine = 'device' | 'cloud' | 'text';

export const SPEECH_STATE_LABEL: Record<SpeechState, string> = {
  idle: 'Ready',
  preparing: 'Preparing speech…',
  speaking: 'Speaking',
  paused: 'Paused',
  resuming: 'Resuming…',
  stopped: 'Stopped',
  error: 'Voice error',
};

export interface Segment { text: string; spoken: string; paragraph: number; intent: Intent; expression: Expression }

export interface SpeechSnapshot {
  state: SpeechState;
  engine: SpeechEngine;
  lipSync: LipSyncMode;
  segments: Segment[];
  index: number;
  /** Character range of the word being spoken within `segments[index].spoken`, when known. */
  word: { start: number; end: number } | null;
  muted: boolean;
  rate: number;
  expression: Expression;
  error: string | null;
  notice: string | null;
  /** Identifies what is loaded (for example a chat message id). */
  sourceId: string | null;
  /** Increments on every load, so UIs can tell utterances apart. */
  loadId: number;
}

export interface SpeechConfig {
  voice?: SpeechSynthesisVoice;
  pitch?: number;
  rate?: number;
  muted?: boolean;
  /** Prefer the cloud voice (only used when `cloudAllowed`). */
  preferCloud?: boolean;
  /** False in Local AI Only mode or when the gateway has no voice configured. */
  cloudAllowed?: boolean;
}

export interface LoadOptions { intent?: Intent; sourceId?: string; autoplay?: boolean; idleExpression?: Expression }

type Listener = () => void;

const hasSpeech = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class SpeechController {
  private listeners = new Set<Listener>();
  private snap: SpeechSnapshot = {
    state: 'idle', engine: 'device', lipSync: 'none', segments: [], index: 0, word: null, muted: false, rate: 1,
    expression: 'friendly', error: null, notice: null, sourceId: null, loadId: 0,
  };
  private cfg: SpeechConfig = { pitch: 1.08, rate: 1, muted: false, preferCloud: false, cloudAllowed: false };
  private run = 0;
  private timeline = new VisemeTimeline();
  private idleExpression: Expression = 'friendly';
  private textTimer: ReturnType<typeof setTimeout> | null = null;
  // Cloud audio
  private audio: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private audioCache = new Map<string, string>();
  private cloudFailed = false;
  private fetchImpl: typeof fetch = (...a) => fetch(...a);

  /* ---------------- store API (useSyncExternalStore) ---------------- */
  subscribe = (fn: Listener) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getSnapshot = () => this.snap;
  private set(patch: Partial<SpeechSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    this.listeners.forEach((l) => l());
  }

  configure(cfg: SpeechConfig) {
    const prevMuted = this.cfg.muted;
    this.cfg = { ...this.cfg, ...cfg };
    const patch: Partial<SpeechSnapshot> = { rate: this.cfg.rate ?? 1, muted: !!this.cfg.muted };
    this.set(patch);
    if (cfg.muted !== undefined && cfg.muted !== prevMuted && (this.snap.state === 'speaking' || this.snap.state === 'preparing')) {
      this.play(this.snap.index);
    }
  }

  /** For tests: replace the network fetch used by the cloud engine. */
  setFetch(f: typeof fetch) { this.fetchImpl = f; }

  private pickEngine(): SpeechEngine {
    if (this.cfg.muted) return 'text';
    if (this.cfg.preferCloud && this.cfg.cloudAllowed && !this.cloudFailed) return 'cloud';
    if (hasSpeech()) return 'device';
    return 'text';
  }

  /** Loads text to speak. Stops anything currently playing. */
  load(text: string, opts: LoadOptions = {}) {
    this.halt();
    let hint = opts.intent;
    const segments: Segment[] = toSegments(text).map((s, i) => {
      // The context hint applies to the opening sentence; later sentences use their own wording.
      const intent = inferIntent(s.text, i === 0 ? hint : undefined);
      if (i === 0) hint = undefined;
      return { text: s.text, spoken: speakable(s.text), paragraph: s.paragraph, intent, expression: expressionForIntent(intent) };
    });
    this.idleExpression = opts.idleExpression ?? 'friendly';
    this.set({
      segments, index: 0, word: null, state: 'idle', error: null, notice: null, sourceId: opts.sourceId ?? null,
      loadId: this.snap.loadId + 1, expression: segments[0]?.expression ?? this.idleExpression, engine: this.pickEngine(), lipSync: 'none',
    });
    if (opts.autoplay) this.play(0);
  }

  /** Sets the face shown while nothing is being said. */
  setIdleExpression(e: Expression) {
    this.idleExpression = e;
    if (this.snap.state === 'idle' || this.snap.state === 'stopped') this.set({ expression: e });
  }

  play(from = 0) {
    if (!this.snap.segments.length) return;
    this.halt();
    const engine = this.pickEngine();
    const id = ++this.run;
    this.set({ engine, error: null, state: 'preparing', index: from, word: null });
    if (engine === 'text') void this.runText(id, from);
    else if (engine === 'device') void this.runDevice(id, from);
    else void this.runCloud(id, from);
  }

  pause() {
    if (this.snap.state !== 'speaking' && this.snap.state !== 'preparing' && this.snap.state !== 'resuming') return;
    if (this.snap.engine === 'cloud' && this.audio) {
      this.audio.pause();
    } else {
      this.run++;
      this.cancelDevice();
      this.clearTextTimer();
    }
    this.timeline.clear();
    this.set({ state: 'paused', word: null });
  }

  resume() {
    if (this.snap.state !== 'paused') return;
    this.set({ state: 'resuming' });
    if (this.snap.engine === 'cloud' && this.audio) {
      void this.audio.play().catch(() => this.fail('The audio could not resume.'));
      return;
    }
    const id = ++this.run;
    if (this.snap.engine === 'text') void this.runText(id, this.snap.index);
    else void this.runDevice(id, this.snap.index);
  }

  stop() {
    this.halt();
    this.set({ state: this.snap.segments.length ? 'stopped' : 'idle', index: 0, word: null, expression: this.idleExpression });
  }

  replay() { this.play(0); }

  setRate(rate: number) {
    this.cfg.rate = rate;
    this.set({ rate });
    if (this.audio) this.audio.playbackRate = rate;
    if (this.snap.engine === 'device' && (this.snap.state === 'speaking' || this.snap.state === 'preparing')) this.play(this.snap.index);
  }

  setMuted(muted: boolean) { this.configure({ muted }); }

  /** Mouth shape for the current instant. Neutral unless speech is actually playing. */
  frame(t = now()): { weights: VisemeWeights; talking: boolean } {
    if (this.snap.state !== 'speaking') return { weights: emptyWeights(), talking: false };
    if (this.snap.engine === 'device') return { weights: this.timeline.sample(t), talking: true };
    if (this.snap.engine === 'cloud' && this.analyser && this.audio && !this.audio.paused) {
      const a = this.analyser;
      const time = new Float32Array(a.fftSize);
      a.getFloatTimeDomainData(time);
      let sum = 0;
      for (let i = 0; i < time.length; i++) sum += time[i] * time[i];
      const rms = Math.sqrt(sum / time.length);
      const freq = new Uint8Array(a.frequencyBinCount);
      a.getByteFrequencyData(freq);
      let num = 0;
      let den = 0;
      // Speech band only (roughly up to 5.5 kHz at 44.1/48 kHz sample rates).
      const top = Math.floor(freq.length * 0.25);
      for (let i = 1; i < top; i++) { num += i * freq[i]; den += freq[i]; }
      const centroid = den ? num / den / top : 0;
      return { weights: amplitudeToWeights(rms, centroid), talking: true };
    }
    return { weights: emptyWeights(), talking: this.snap.engine !== 'text' };
  }

  /* ---------------- internals ---------------- */

  private halt() {
    this.run++;
    this.cancelDevice();
    this.clearTextTimer();
    this.timeline.clear();
    if (this.audio) { this.audio.pause(); this.audio.removeAttribute('src'); this.audio.load(); }
  }

  private cancelDevice() { if (hasSpeech()) speechSynthesis.cancel(); }
  private clearTextTimer() { if (this.textTimer) { clearTimeout(this.textTimer); this.textTimer = null; } }

  private fail(message: string) {
    this.timeline.clear();
    this.set({ state: 'error', error: message, word: null, expression: this.idleExpression });
  }

  private finish(id: number) {
    if (id !== this.run) return;
    this.timeline.clear();
    this.set({ state: 'idle', word: null, index: this.snap.segments.length - 1, expression: this.idleExpression });
  }

  private enterSegment(i: number) {
    const seg = this.snap.segments[i];
    this.set({ index: i, word: null, expression: seg?.expression ?? this.idleExpression });
  }

  private async runText(id: number, from: number) {
    this.set({ lipSync: 'none' });
    for (let i = from; i < this.snap.segments.length; i++) {
      if (id !== this.run) return;
      this.enterSegment(i);
      this.set({ state: 'speaking' });
      const words = this.snap.segments[i].spoken.split(/\s+/).length;
      await new Promise<void>((r) => { this.textTimer = setTimeout(r, Math.max(1300, (words / (3.2 * (this.cfg.rate ?? 1))) * 1000)); });
    }
    this.finish(id);
  }

  private speakDeviceSegment(id: number, seg: Segment): Promise<'end' | 'cancel' | 'error'> {
    return new Promise((resolve) => {
      if (!seg.spoken) return resolve('end');
      const u = new SpeechSynthesisUtterance(seg.spoken);
      if (this.cfg.voice) u.voice = this.cfg.voice;
      u.lang = this.cfg.voice?.lang ?? 'en-US';
      u.rate = this.cfg.rate ?? 1;
      u.pitch = this.cfg.pitch ?? 1.08;
      let settled = false;
      let gotBoundary = false;
      let estimateTimer: ReturnType<typeof setTimeout> | null = null;
      const done = (r: 'end' | 'cancel' | 'error') => {
        if (settled) return;
        settled = true;
        clearInterval(watch);
        if (estimateTimer) clearTimeout(estimateTimer);
        resolve(r);
      };
      u.onstart = () => {
        if (id !== this.run) return;
        const started = now();
        this.set({ state: 'speaking', lipSync: 'text-timed' });
        // Some voices (often network voices) never report word boundaries: fall back to an
        // estimated schedule for this sentence, and say so in the lip-sync label.
        estimateTimer = setTimeout(() => {
          if (!gotBoundary && id === this.run && !settled) {
            this.timeline.addSentenceEstimate(seg.spoken, started, this.cfg.rate ?? 1);
            this.set({ lipSync: 'text-estimated' });
          }
        }, 350);
      };
      u.onboundary = (e: SpeechSynthesisEvent) => {
        if (id !== this.run || e.name !== 'word') return;
        gotBoundary = true;
        const start = e.charIndex;
        const len = e.charLength || (seg.spoken.slice(start).match(/^[^\s]+/)?.[0].length ?? 1);
        const word = seg.spoken.slice(start, start + len);
        this.timeline.addWord(word, now(), estimateWordMs(word, this.cfg.rate ?? 1));
        this.set({ word: { start, end: start + len } });
      };
      u.onend = () => done('end');
      u.onerror = (e) => done(e.error === 'interrupted' || e.error === 'canceled' ? 'cancel' : 'error');
      // Some engines never fire onend; poll as a safety net.
      const watch = setInterval(() => { if (!speechSynthesis.speaking && !speechSynthesis.pending) done('end'); }, 400);
      speechSynthesis.speak(u);
    });
  }

  private async runDevice(id: number, from: number) {
    for (let i = from; i < this.snap.segments.length; i++) {
      if (id !== this.run) return;
      this.enterSegment(i);
      const r = await this.speakDeviceSegment(id, this.snap.segments[i]);
      if (id !== this.run) return;
      this.timeline.clear();
      if (r === 'error') return this.fail('This device could not play the voice. The subtitles are still available.');
    }
    this.finish(id);
  }

  private ensureAudio() {
    if (this.audio) return;
    this.audio = new Audio();
    this.audio.preload = 'auto';
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        this.audioCtx = new Ctx();
        const src = this.audioCtx.createMediaElementSource(this.audio);
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 1024;
        this.analyser.smoothingTimeConstant = 0.5;
        src.connect(this.analyser);
        this.analyser.connect(this.audioCtx.destination);
      }
    } catch {
      this.analyser = null; // audio still plays; the mouth stays neutral (no fake movement)
    }
  }

  private async fetchCloudAudio(text: string): Promise<string> {
    const cached = this.audioCache.get(text);
    if (cached) return cached;
    const res = await this.fetchImpl('/api/kyle-tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) {
      let msg = `Cloud voice unavailable (${res.status})`;
      try { msg = ((await res.json()) as { message?: string }).message ?? msg; } catch { /* ignore */ }
      throw new Error(msg);
    }
    const url = URL.createObjectURL(await res.blob());
    this.audioCache.set(text, url);
    if (this.audioCache.size > 40) {
      const [k, v] = this.audioCache.entries().next().value as [string, string];
      URL.revokeObjectURL(v);
      this.audioCache.delete(k);
    }
    return url;
  }

  private async runCloud(id: number, from: number) {
    this.ensureAudio();
    this.set({ lipSync: this.analyser ? 'amplitude' : 'none' });
    if (this.audioCtx?.state === 'suspended') await this.audioCtx.resume().catch(() => undefined);
    for (let i = from; i < this.snap.segments.length; i++) {
      if (id !== this.run) return;
      this.enterSegment(i);
      const seg = this.snap.segments[i];
      if (!seg.spoken) continue;
      let url: string;
      try {
        if (this.snap.state !== 'speaking') this.set({ state: 'preparing' });
        url = await this.fetchCloudAudio(seg.spoken);
        // Prefetch the next sentence while this one plays.
        const next = this.snap.segments[i + 1];
        if (next?.spoken) void this.fetchCloudAudio(next.spoken).catch(() => undefined);
      } catch (e) {
        if (id !== this.run) return;
        // Fall back to the device voice for the rest of this session and say so.
        this.cloudFailed = true;
        this.set({ notice: `${(e as Error).message}. Using the device voice instead.` });
        if (hasSpeech()) { const nid = ++this.run; this.set({ engine: 'device' }); return void this.runDevice(nid, i); }
        return this.fail('The cloud voice is unavailable and this device has no speech engine.');
      }
      if (id !== this.run) return;
      const r = await new Promise<'end' | 'error' | 'cancel'>((resolve) => {
        const a = this.audio!;
        const cleanup = () => { a.onended = null; a.onerror = null; a.onplaying = null; a.onpause = null; };
        a.onplaying = () => { if (id === this.run) this.set({ state: 'speaking' }); };
        a.onended = () => { cleanup(); resolve('end'); };
        a.onerror = () => { cleanup(); resolve('error'); };
        a.src = url;
        a.playbackRate = this.cfg.rate ?? 1;
        a.play().catch(() => { cleanup(); resolve('error'); });
        // A halt() (stop/replay/new load) changes the run id; detect it on pause events.
        a.onpause = () => { if (id !== this.run) { cleanup(); resolve('cancel'); } };
      });
      if (id !== this.run) return;
      if (r === 'error') return this.fail('The cloud voice audio could not be played.');
    }
    this.finish(id);
  }
}

/** The single controller shared by the whole app. */
export const kyleSpeech = new SpeechController();

if (typeof window !== 'undefined') {
  try {
    if (import.meta.env.DEV || localStorage.getItem('aflr-debug-kyle') === '1') {
      (window as unknown as { __kyleSpeech: SpeechController }).__kyleSpeech = kyleSpeech;
    }
  } catch { /* storage unavailable */ }
}
