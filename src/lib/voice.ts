/**
 * HIMMEL's voice uses the device's built-in speech synthesis (Web Speech API).
 * Voices differ by platform and browser; we prefer a natural-sounding young male English voice
 * when one exists, but we never promise an identical voice everywhere. Speech is spoken one
 * sentence at a time, which keeps subtitles in sync and avoids the Chrome bug where long
 * utterances stop after ~15 seconds.
 */

export const speechSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

export function loadVoices(timeoutMs = 1500): Promise<SpeechSynthesisVoice[]> {
  if (!speechSupported()) return Promise.resolve([]);
  const now = speechSynthesis.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => { speechSynthesis.removeEventListener('voiceschanged', done); resolve(speechSynthesis.getVoices()); };
    speechSynthesis.addEventListener('voiceschanged', done);
    setTimeout(done, timeoutMs);
  });
}

// Natural/neural male voices commonly shipped by Windows, macOS/iOS, Android and Chrome.
const MALE_HINTS = [
  'andrew', 'brian', 'guy', 'christopher', 'eric', 'roger', 'steffan', 'ryan', 'liam', 'william', 'james',
  'daniel', 'aaron', 'alex', 'arthur', 'evan', 'nathan', 'tom', 'oliver', 'rishi', 'reed', 'ralph',
  'google uk english male', 'male', 'david', 'mark', 'george', 'angelo',
];
const FEMALE_HINTS = ['female', 'samantha', 'victoria', 'karen', 'moira', 'tessa', 'zira', 'aria', 'jenny', 'susan', 'hazel', 'catherine', 'serena', 'fiona', 'ava', 'allison', 'nicky', 'emma', 'libby', 'sonia', 'natasha', 'rosa', 'blessica'];
const ROBOTIC = ['fred', 'albert', 'bad news', 'bells', 'boing', 'bubbles', 'cellos', 'good news', 'jester', 'junior', 'organ', 'superstar', 'trinoids', 'whisper', 'wobble', 'zarvox', 'bahh'];

export function scoreVoice(v: SpeechSynthesisVoice): number {
  const name = v.name.toLowerCase();
  if (!v.lang.toLowerCase().startsWith('en') && !v.lang.toLowerCase().startsWith('fil')) return -100;
  if (ROBOTIC.some((r) => name.includes(r))) return -50;
  let s = 0;
  if (MALE_HINTS.some((m) => name.includes(m))) s += 20;
  if (FEMALE_HINTS.some((f) => name.includes(f))) s -= 15;
  if (/natural|neural|online|enhanced|premium/.test(name)) s += 8;
  if (/en-ph/i.test(v.lang)) s += 4;
  if (/en-(us|gb|au)/i.test(v.lang)) s += 2;
  if (v.localService) s += 1; // works offline
  return s;
}

export function pickKyleVoice(voices: SpeechSynthesisVoice[], preferredURI?: string): SpeechSynthesisVoice | undefined {
  if (preferredURI) {
    const v = voices.find((x) => x.voiceURI === preferredURI);
    if (v) return v;
  }
  return [...voices].sort((a, b) => scoreVoice(b) - scoreVoice(a)).find((v) => scoreVoice(v) > -50);
}

/**
 * What is actually spoken for a piece of on-screen text: emoji and decorative dashes are dropped,
 * and the all-caps name HIMMEL is read as the name "Himmel" (some voices spell capitals out).
 */
export function speakable(text: string): string {
  return text
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\bHIMMEL\b/g, 'Himmel')
    .replace(/^[—–-]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Splits text into sentence-sized segments, keeping paragraph boundaries. */
export function toSegments(text: string): { text: string; paragraph: number }[] {
  const out: { text: string; paragraph: number }[] = [];
  text.split(/\n\s*\n/).forEach((para, p) => {
    const parts = para.trim().match(/[^.!?]+[.!?]+["”')\]]*\s*(?:[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]️?\s*)*|[^.!?]+$/gu) ?? [para.trim()];
    parts.map((s) => s.trim()).filter(Boolean).forEach((s) => out.push({ text: s, paragraph: p }));
  });
  return out;
}

export interface SpeakOptions { voice?: SpeechSynthesisVoice; rate?: number; pitch?: number; lang?: string }

/** Speaks one segment; resolves when it ends (or is cancelled). */
export function speakOnce(text: string, opts: SpeakOptions = {}): Promise<'end' | 'cancel' | 'error'> {
  return new Promise((resolve) => {
    const said = speakable(text);
    if (!said) return resolve('end');
    const u = new SpeechSynthesisUtterance(said);
    if (opts.voice) u.voice = opts.voice;
    u.lang = opts.voice?.lang ?? opts.lang ?? 'en-US';
    u.rate = opts.rate ?? 1;
    u.pitch = opts.pitch ?? 1.08;
    let settled = false;
    const finish = (r: 'end' | 'cancel' | 'error') => { if (!settled) { settled = true; clearInterval(watch); resolve(r); } };
    u.onend = () => finish('end');
    u.onerror = (e) => finish(e.error === 'interrupted' || e.error === 'canceled' ? 'cancel' : 'error');
    // Some engines never fire onend; poll as a safety net.
    const watch = setInterval(() => { if (!speechSynthesis.speaking && !speechSynthesis.pending) finish('end'); }, 400);
    speechSynthesis.speak(u);
  });
}

export function stopSpeaking() {
  if (speechSupported()) speechSynthesis.cancel();
}
