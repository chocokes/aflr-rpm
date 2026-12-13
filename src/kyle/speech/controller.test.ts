// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jawOpen } from '@/kyle/visemes';
import { SpeechController } from './controller';

/** A speech engine double that fires start / word boundary / end events on fake timers. */
function installSpeech({ boundaries = true } = {}) {
  const timers: ReturnType<typeof setTimeout>[] = [];
  const spoken: string[] = [];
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
  class Utterance { text: string; rate = 1; pitch = 1; lang = 'en-US'; voice = null; constructor(t: string) { this.text = t; } }
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  (globalThis as any).SpeechSynthesisUtterance = Utterance;
  (window as any).SpeechSynthesisUtterance = Utterance;
  return { synth, spoken };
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
