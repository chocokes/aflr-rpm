// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jawOpen } from '@/kyle/visemes';
import { prosodyFor, SpeechController } from './controller';
import { OFFICIAL_INTRO, introCue } from '@/components/onboarding/introText';

/** A speech engine double that fires start / word boundary / end events on fake timers. */
function installSpeech({ boundaries = true } = {}) {
  const timers: ReturnType<typeof setTimeout>[] = [];
  const spoken: string[] = [];
  const utterances: any[] = [];
  let current: any = null;
  const synth = {
    speaking: false,
    pending: false,
    getVoices: () => [],
    addEventListener() {},
    removeEventListener() {},
    speak(u: any) {
      current = u;
      spoken.push(u.text);
      utterances.push({ text: u.text, voice: u.voice?.name ?? null, lang: u.lang, rate: u.rate, pitch: u.pitch, volume: u.volume });
      synth.speaking = true;
      let t = 20;
      timers.push(setTimeout(() => u.onstart?.({}), t));
      for (const m of u.text.matchAll(/\S+/g)) {
        const at = t + 5;
        if (boundaries) timers.push(setTimeout(() => u.onboundary?.({ name: 'word', charIndex: m.index, charLength: m[0].length }), at));
        t += 300;
      }
      timers.push(setTimeout(() => { synth.speaking = false; current = null; u.onend?.({}); }, t + 20));
    },
    cancel() {
      timers.splice(0).forEach(clearTimeout);
      const u = current;
      current = null;
      synth.speaking = false;
      u?.onerror?.({ error: 'interrupted' });
    },
  };
  class Utterance { text: string; rate = 1; pitch = 1; volume = 1; lang = 'en-US'; voice = null; constructor(t: string) { this.text = t; } }
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  (globalThis as any).SpeechSynthesisUtterance = Utterance;
  (window as any).SpeechSynthesisUtterance = Utterance;
  return { synth, spoken, utterances };
}

const mouth = (c: SpeechController) => jawOpen(c.frame(performance.now()).weights);

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] }); });
afterEach(() => { vi.useRealTimers(); });

describe('SpeechController (device voice)', () => {
  it('goes idle → preparing → speaking, schedules visemes from word events, and returns to neutral', async () => {
    const { spoken } = installSpeech();
    const c = new SpeechController();
    c.load('Hello there friend. Second sentence here.', { intent: 'greeting' });
    expect(c.getSnapshot().state).toBe('idle');
    expect(c.getSnapshot().segments).toHaveLength(2);
    expect(c.getSnapshot().segments[0].expression).toBe('friendly');
    c.play();
    expect(c.getSnapshot().state).toBe('preparing');
    expect(mouth(c)).toBe(0);
    await vi.advanceTimersByTimeAsync(120);
    expect(c.getSnapshot().state).toBe('speaking');
    expect(c.getSnapshot().lipSync).toBe('text-timed');
    expect(c.getSnapshot().word).toEqual({ start: 0, end: 5 });
    expect(mouth(c)).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(spoken).toEqual(['Hello there friend.', 'Second sentence here.']);
    expect(c.getSnapshot().state).toBe('idle');
    expect(mouth(c)).toBe(0);
  });

  it('reads the whole official introduction in order, with the hand-set face for each sentence', async () => {
    const { spoken } = installSpeech();
    const c = new SpeechController();
    c.load(OFFICIAL_INTRO, { sourceId: 'intro', intent: 'greeting', idleExpression: 'friendly', cueFor: (s) => introCue(s) });
    const segs = c.getSnapshot().segments;
    expect(segs.length).toBeGreaterThan(20);
    for (const seg of segs) expect([seg.intent, seg.expression]).toEqual([introCue(seg.text)!.intent, introCue(seg.text)!.expression]);
    // Record the face shown while each sentence is spoken.
    const faceAt = new Map<number, string>();
    const off = c.subscribe(() => { const s = c.getSnapshot(); if (s.state === 'speaking') faceAt.set(s.index, s.expression); });
    c.play();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    off();
    expect(spoken).toHaveLength(segs.length);
    expect(spoken[0]).toBe('Hi, Anne!');
    expect(spoken).toContain('As Philippians chapter 4, verse 13 reminds us:');
    expect(spoken).toContain('"I can do all things through Christ who strengthens me."');
    expect(spoken[spoken.length - 1]).toBe('Himmel');
    expect([...faceAt.keys()].sort((a, b) => a - b)).toEqual(segs.map((_, i) => i));
    segs.forEach((seg, i) => expect(faceAt.get(i)).toBe(seg.expression));
    expect(c.getSnapshot().state).toBe('idle');
    expect(c.getSnapshot().index).toBe(segs.length - 1);
    expect(c.getSnapshot().expression).toBe('friendly');
  });

  it('pause stops the mouth, resume restarts the sentence, stop resets', async () => {
    const { spoken, synth } = installSpeech();
    const c = new SpeechController();
    c.load('One two three four five six. Next one.');
    c.play();
    await vi.advanceTimersByTimeAsync(400);
    expect(c.getSnapshot().state).toBe('speaking');
    c.pause();
    expect(c.getSnapshot().state).toBe('paused');
    expect(synth.speaking).toBe(false);
    expect(mouth(c)).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(mouth(c)).toBe(0);
    c.resume();
    expect(c.getSnapshot().state).toBe('resuming');
    await vi.advanceTimersByTimeAsync(100);
    expect(c.getSnapshot().state).toBe('speaking');
    expect(spoken.filter((s) => s.startsWith('One')).length).toBe(2);
    c.stop();
    expect(c.getSnapshot().state).toBe('stopped');
    expect(c.getSnapshot().index).toBe(0);
    expect(mouth(c)).toBe(0);
  });

  it('labels the timing as estimated when the voice reports no word boundaries', async () => {
    installSpeech({ boundaries: false });
    const c = new SpeechController();
    c.load('A voice without word events.');
    c.play();
    await vi.advanceTimersByTimeAsync(500);
    expect(c.getSnapshot().lipSync).toBe('text-estimated');
    expect(mouth(c)).toBeGreaterThanOrEqual(0);
  });

  it('muted: subtitles advance at reading pace, nothing is spoken, and the mouth stays closed', async () => {
    const { spoken } = installSpeech();
    const c = new SpeechController();
    c.configure({ muted: true });
    c.load('First sentence. Second sentence.');
    c.play();
    await vi.advanceTimersByTimeAsync(10);
    expect(c.getSnapshot().engine).toBe('text');
    expect(c.getSnapshot().state).toBe('speaking');
    expect(mouth(c)).toBe(0);
    await vi.advanceTimersByTimeAsync(1500);
    expect(c.getSnapshot().index).toBe(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(c.getSnapshot().state).toBe('idle');
    expect(spoken).toEqual([]);
  });

  it('replay starts again from the first sentence', async () => {
    installSpeech();
    const c = new SpeechController();
    c.load('First. Second. Third.');
    c.play();
    await vi.advanceTimersByTimeAsync(900);
    expect(c.getSnapshot().index).toBeGreaterThan(0);
    c.replay();
    expect(c.getSnapshot().index).toBe(0);
  });
});

describe('SpeechController (cloud voice)', () => {
  it('falls back to the device voice, with a notice, when the server voice fails', async () => {
    const { spoken } = installSpeech();
    const c = new SpeechController();
    c.setFetch(async () => new Response(JSON.stringify({ message: 'No cloud voice is configured on the server' }), { status: 503 }));
    c.configure({ preferCloud: true, cloudAllowed: true });
    c.load('Hello from the cloud.');
    c.play();
    expect(c.getSnapshot().engine).toBe('cloud');
    await vi.advanceTimersByTimeAsync(200);
    expect(c.getSnapshot().engine).toBe('device');
    expect(c.getSnapshot().notice).toMatch(/No cloud voice is configured.*device voice/);
    expect(spoken).toEqual(['Hello from the cloud.']);
  });

  it('is never used when not allowed (Local AI Only / offline)', () => {
    installSpeech();
    const c = new SpeechController();
    const f = vi.fn();
    c.setFetch(f as unknown as typeof fetch);
    c.configure({ preferCloud: true, cloudAllowed: false });
    c.load('Private.');
    c.play();
    expect(c.getSnapshot().engine).toBe('device');
    expect(f).not.toHaveBeenCalled();
  });
});

describe('SpeechController (HIMMEL’s male voice)', () => {
  const james = { name: 'Microsoft James Online (Natural) - English (Philippines)', lang: 'en-PH', voiceURI: 'james', localService: false, default: false } as SpeechSynthesisVoice;
  const angelo = { name: 'Microsoft Angelo Online (Natural) - Filipino (Philippines)', lang: 'fil-PH', voiceURI: 'angelo', localService: false, default: false } as SpeechSynthesisVoice;

  it('speaks with the configured voice at its own pitch, volume and speed', async () => {
    const { utterances } = installSpeech();
    const c = new SpeechController();
    c.configure({ voice: james, volume: 0.6, rate: 1 });
    c.load('Here is a plain statement.', { intent: 'neutral' });
    c.play();
    await vi.advanceTimersByTimeAsync(3000);
    expect(utterances[0]).toMatchObject({ voice: james.name, lang: 'en-PH', pitch: 1, volume: 0.6, rate: 1 });
    expect(c.getSnapshot().voiceName).toBe(james.name);
  });

  it('uses the Filipino voice for Filipino sentences and the main voice for English ones', async () => {
    const { utterances } = installSpeech();
    const c = new SpeechController();
    c.configure({ voice: james, filipinoVoice: angelo });
    c.load('Kaya mo yan, galingan mo sa pagsusulit. Now, reliability means consistency.');
    c.play();
    await vi.advanceTimersByTimeAsync(8000);
    expect(utterances.map((u: any) => u.voice)).toEqual([angelo.name, james.name]);
  });

  it('says respelled text but highlights the word as shown in the subtitles', async () => {
    const { utterances } = installSpeech();
    const c = new SpeechController();
    c.configure({ voice: james });
    c.load('Future RPm, ang mga sagot.');
    c.play();
    await vi.advanceTimersByTimeAsync(20 + 5 + 300 + 1);
    expect(utterances[0].text).toBe('Future R P M, ang manga sagot.');
    const seg = c.getSnapshot().segments[0];
    expect(seg.spoken).toBe('Future RPm, ang mga sagot.');
    // Second word event: the voice says "R"; the subtitles highlight "RPm,".
    const w = c.getSnapshot().word!;
    expect(seg.spoken.slice(w.start, w.end)).toBe('RPm');
  });

  it('delivers explanations a little slower and encouragement a little brighter, within the pitch range', async () => {
    const { utterances } = installSpeech();
    const c = new SpeechController();
    c.configure({ voice: james, pitch: 1.1, rate: 1 });
    c.load('Great job, you passed!', { intent: 'celebration' });
    c.play();
    await vi.advanceTimersByTimeAsync(3000);
    c.load('Validity is about what a test measures.', { intent: 'explanation' });
    c.play();
    await vi.advanceTimersByTimeAsync(4000);
    expect(utterances[0].rate).toBeCloseTo(prosodyFor('celebration').rate);
    expect(utterances[0].pitch).toBe(1.1); // clamped: never above the male range set in settings
    expect(utterances[1].rate).toBeCloseTo(prosodyFor('explanation').rate);
    expect(utterances[1].pitch).toBe(1.1);
  });

  it('volume changes apply to the next sentence and are reported in the snapshot', async () => {
    const { utterances } = installSpeech();
    const c = new SpeechController();
    c.load('First sentence here. Second sentence here.');
    c.play();
    await vi.advanceTimersByTimeAsync(200);
    c.setVolume(0.3);
    expect(c.getSnapshot().volume).toBe(0.3);
    await vi.advanceTimersByTimeAsync(4000);
    expect(utterances.map((u: any) => u.volume)).toEqual([1, 0.3]);
  });

  it('mute keeps the mouth closed and nothing is spoken; unmute speaks again', async () => {
    const { spoken } = installSpeech();
    const c = new SpeechController();
    c.load('One sentence.');
    c.setMuted(true);
    c.play();
    await vi.advanceTimersByTimeAsync(100);
    expect(c.getSnapshot().engine).toBe('text');
    expect(jawOpen(c.frame().weights)).toBe(0);
    c.setMuted(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(spoken).toEqual(['One sentence.']);
  });
});
