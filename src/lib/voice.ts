/**
 * HIMMEL's device voice: the browser's built-in speech synthesis (Web Speech API).
 *
 * HIMMEL is a male voice. Voices differ by platform and browser and carry no gender field,
 * so voices are ranked using what their makers document (src/lib/voiceCatalog.ts): voices
 * listed as male come first, natural (neural / enhanced) before standard, English
 * (Philippines) before other English. Voices listed as female or child, and novelty voices,
 * are never chosen automatically. Sentences detected as Filipino can use a Filipino voice.
 *
 * Speech is spoken one sentence at a time (src/kyle/speech/controller.ts), which keeps
 * subtitles in sync and avoids the Chrome bug where long utterances stop after ~15 seconds.
 */
import { describeVoice, type VoiceInfo } from './voiceCatalog';

export const speechSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

/** Voices load asynchronously in Chrome and Safari; waits for them (or gives up after a while). */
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

/** Calls back whenever the device's voice list changes (voices installed, network voices loaded). */
export function onVoicesChanged(cb: () => void): () => void {
  if (!speechSupported()) return () => undefined;
  speechSynthesis.addEventListener('voiceschanged', cb);
  return () => speechSynthesis.removeEventListener('voiceschanged', cb);
}

type VoiceLike = Pick<SpeechSynthesisVoice, 'name' | 'voiceURI' | 'lang' | 'localService'>;

const isEnglish = (lang: string) => lang.toLowerCase().startsWith('en');
const isFilipino = (lang: string) => /^(fil|tl)\b/i.test(lang);

/** Microsoft's own order of preference doesn't exist; this orders warm, conversational voices first. */
const PREFERRED_MALE = ['james', 'andrew', 'brian', 'william', 'ryan', 'liam', 'christopher', 'daniel', 'aaron', 'evan', 'nathan', 'arthur', 'guy'];

/**
 * Ranks a voice for HIMMEL. Below 0: never chosen automatically (wrong language, listed as
 * female or child, or a novelty voice). Voices that are not listed at all rank between.
 */
export function scoreVoice(v: VoiceLike, info: VoiceInfo = describeVoice(v)): number {
  const lang = info.lang;
  if (!isEnglish(lang) && !isFilipino(lang)) return -100;
  if (info.novelty) return -50;
  if (info.gender === 'female' || info.gender === 'child') return -40;
  let s = 0;
  if (info.gender === 'male') s += 40;
  if (info.natural) s += 10;
  if (lang === 'en-PH') s += 6;
  else if (isFilipino(lang)) s -= 4; // used for Filipino sentences, not as the main voice
  else if (/^en-(US|GB|AU|CA|IE|NZ)$/.test(lang)) s += 2;
  const p = info.person?.toLowerCase();
  const rank = p ? PREFERRED_MALE.indexOf(p) : -1;
  if (info.gender === 'male' && rank >= 0) s += (PREFERRED_MALE.length - rank) * 0.25;
  if (v.localService) s += 0.5; // works offline
  return s;
}

/** Voices that can be picked by hand: English or Filipino, not novelty (best first). */
export function usableVoices<T extends VoiceLike>(voices: T[]): T[] {
  return voices.filter((v) => scoreVoice(v) > -50).sort((a, b) => scoreVoice(b) - scoreVoice(a));
}

export function maleVoices<T extends VoiceLike>(voices: T[]): T[] {
  return voices.filter((v) => describeVoice(v).gender === 'male' && scoreVoice(v) > 0).sort((a, b) => scoreVoice(b) - scoreVoice(a));
}

/**
 * HIMMEL's main voice: the person's saved choice when the device still has it, otherwise the
 * best voice listed as male, otherwise the best voice whose gender is not listed. Returns
 * undefined rather than a voice listed as female.
 */
export function pickKyleVoice<T extends VoiceLike>(voices: T[], preferredURI?: string): T | undefined {
  if (preferredURI) {
    const v = voices.find((x) => x.voiceURI === preferredURI);
    if (v) return v;
  }
  return [...voices].sort((a, b) => scoreVoice(b) - scoreVoice(a)).find((v) => scoreVoice(v) >= 0 && !isFilipino(describeVoice(v).lang));
}

/** A voice listed as male for Filipino sentences (Microsoft "Angelo", fil-PH), when the device has one. */
export function pickFilipinoVoice<T extends VoiceLike>(voices: T[]): T | undefined {
  return voices
    .filter((v) => isFilipino(describeVoice(v).lang) && describeVoice(v).gender === 'male' && !describeVoice(v).novelty)
    .sort((a, b) => scoreVoice(b) - scoreVoice(a))[0];
}

/* ------------------------------ language ------------------------------ */

/** Common Filipino function words and particles; English sentences almost never contain them. */
const FIL_WORDS = new Set([
  'ang', 'ng', 'nang', 'mga', 'sa', 'si', 'ni', 'kay', 'ay', 'na', 'at', 'ko', 'mo', 'niya', 'namin', 'natin', 'ninyo', 'nila', 'ako', 'ikaw', 'ka',
  'siya', 'kami', 'tayo', 'kayo', 'sila', 'ito', 'iyan', 'iyon', 'yan', "'yan", 'yun', "'yun", 'yung', "'yung", 'dito', 'diyan', 'doon', 'hindi',
  'huwag', 'wag', "'wag", 'oo', 'opo', 'po', 'ba', 'naman', 'kasi', 'lang', 'din', 'rin', 'pa', 'na', 'muna', 'para', 'kung', 'pero', 'dahil',
  'kaya', 'pag', 'kapag', 'habang', 'tapos', 'talaga', 'sobra', 'galing', 'magaling', 'salamat', 'kumusta', 'kamusta', 'tara', 'sige', 'ano',
  'bakit', 'paano', 'saan', 'kailan', 'sino', 'alin', 'ilan', 'gaano', 'may', 'mayroon', 'wala', 'walang', 'meron', 'lahat', 'isa', 'dalawa',
  'tatlo', 'mo', 'iyong', 'ating', 'aking', 'kanyang', 'kanilang', 'ninyong', 'natin', 'galingan', 'laban', 'pagsusulit', 'aral', 'mag-aral',
  'tanong', 'sagot', 'tama', 'mali', 'mabuti', 'maganda', 'ngayon', 'bukas', 'kahapon', 'araw', 'gabi', 'umaga',
]);

export type SentenceLanguage = 'en' | 'fil' | 'taglish';

/** Classifies a sentence by the share of Filipino function words in it. */
export function detectLanguage(text: string): SentenceLanguage {
  const words = text.toLowerCase().match(/[a-zñ'’-]+/g)?.map((w) => w.replace(/’/g, "'")) ?? [];
  if (!words.length) return 'en';
  const fil = words.filter((w) => FIL_WORDS.has(w)).length;
  const share = fil / words.length;
  if (fil >= 2 && share >= 0.3) return 'fil';
  if (fil >= 1 && share >= 0.1) return 'taglish';
  return 'en';
}

/* ------------------------------ pronunciation ------------------------------ */

/**
 * What is shown in subtitles for a piece of on-screen text: emoji and decorative dashes are
 * dropped, and the all-caps name HIMMEL is shown as "Himmel" (some voices spell capitals out).
 */
export function speakable(text: string): string {
  return text
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\bHIMMEL\b/g, 'Himmel')
    .replace(/^[—–-]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const ROMAN: Record<string, string> = { I: '1', II: '2', III: '3', IV: '4', V: '5', VI: '6' };
const letters = (s: string) => s.split('').join(' ');

interface Rule { re: RegExp; say: (m: RegExpExecArray, ctx: { lang: SentenceLanguage; filipinoVoice: boolean }) => string | null }

/** Bible book names, for reading references such as "Philippians 4:13" aloud. */
const BIBLE_BOOKS = [
  'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy', 'Joshua', 'Judges', 'Ruth', '[12] Samuel', '[12] Kings', '[12] Chronicles',
  'Ezra', 'Nehemiah', 'Esther', 'Job', 'Psalms?', 'Proverbs', 'Ecclesiastes', 'Song of (?:Songs|Solomon)', 'Isaiah', 'Jeremiah',
  'Lamentations', 'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos', 'Obadiah', 'Jonah', 'Micah', 'Nahum', 'Habakkuk', 'Zephaniah', 'Haggai',
  'Zechariah', 'Malachi', 'Matthew', 'Mark', 'Luke', '[123] John', 'John', 'Acts', 'Romans', '[12] Corinthians', 'Galatians', 'Ephesians',
  'Philippians', 'Colossians', '[12] Thessalonians', '[12] Timothy', 'Titus', 'Philemon', 'Hebrews', 'James', '[12] Peter', 'Jude', 'Revelation',
].join('|');

/**
 * Respellings applied only to what the voice says (never to subtitles). Each rule matches a
 * whole token, so the word being spoken can be mapped back to the subtitle text.
 */
const RULES: Rule[] = [
  // The app's name: "AFLR" is spelled out (some voices try to say it as a word).
  { re: /\bAFLR\b/y, say: () => 'A F L R' },
  // Bible references: "Philippians 4:13" → "Philippians chapter 4, verse 13" (voices read 4:13 as a time).
  {
    re: new RegExp(`\\b(${BIBLE_BOOKS}) (\\d{1,3}):(\\d{1,3})(?:[-\u2010-\u2014](\\d{1,3}))?\\b`, 'y'),
    say: (m) => `${m[1]} chapter ${m[2]}, ${m[4] ? `verses ${m[3]} to ${m[4]}` : `verse ${m[3]}`}`,
  },
  // Credentials and agencies, spelled out: RPm, RPsy, PRC, BLEPP, DSM-5-TR, ICD-11, MMPI-2, WAIS-IV…
  { re: /\bRPm\b|\bRPM\b/y, say: () => 'R P M' },
  { re: /\bRPsy\b/y, say: () => 'R Psy' },
  { re: /\b(PRC|BLEPP|APA|PAP|CHED|IQ|SD|ANOVA|MSE|ADHD|OCD|PTSD|ASD|GAD|MDD|CBT|DBT|REBT)\b/y, say: (m) => (m[1] === 'ANOVA' ? 'ANOVA' : letters(m[1])) },
  { re: /\bDSM-(5|IV|III)(?:-(TR))?\b/y, say: (m) => `D S M ${ROMAN[m[1]] ?? m[1]}${m[2] ? ' T R' : ''}` },
  { re: /\bDSM\b/y, say: () => 'D S M' },
  { re: /\bICD-(\d+)\b/y, say: (m) => `I C D ${m[1]}` },
  { re: /\bMMPI(?:-(2|3|A))?(?:-(RF))?\b/y, say: (m) => `M M P I${m[1] ? ` ${m[1]}` : ''}${m[2] ? ' R F' : ''}` },
  { re: /\b(WAIS|WISC|WPPSI)-(I{1,3}|IV|V|VI)\b/y, say: (m) => `${m[1]} ${ROMAN[m[2]]}` },
  // Latin abbreviations and symbols that voices skip or misread.
  { re: /\be\.g\.,?/y, say: () => 'for example,' },
  { re: /\bi\.e\.,?/y, say: () => 'that is,' },
  { re: /\bvs\.?(?=\s)/y, say: () => 'versus' },
  { re: /\betc\./y, say: () => 'et cetera.' },
  { re: /\bCronbach['’]s\s+α/y, say: () => "Cronbach's alpha" },
  { re: /α/y, say: () => 'alpha' },
  { re: /β/y, say: () => 'beta' },
  { re: /χ²|χ2|chi²/y, say: () => 'chi-square' },
  { re: /\b([rR])²/y, say: (m) => `${m[1]} squared` },
  { re: /≥/y, say: () => 'greater than or equal to' },
  { re: /≤/y, say: () => 'less than or equal to' },
  { re: /±/y, say: () => 'plus or minus' },
  { re: /≈/y, say: () => 'about' },
  { re: /(?<=\s)<(?=\s?[\d.])/y, say: () => 'less than' },
  { re: /(?<=\s)>(?=\s?[\d.])/y, say: () => 'greater than' },
  // Filipino words that English voices spell out ("M G A", "N G"); a Filipino voice reads them correctly.
  { re: /\bmga\b/iy, say: (_m, c) => (c.filipinoVoice ? null : 'manga') },
  { re: /\bng\b/iy, say: (_m, c) => (c.filipinoVoice ? null : 'nang') },
  { re: /\bMga\b/y, say: (_m, c) => (c.filipinoVoice ? null : 'Manga') },
];

export interface Respelled {
  /** The text the voice is given. */
  said: string;
  /** Maps a character range in `said` back to the shown (subtitle) text. */
  toShown: (start: number, end: number) => { start: number; end: number };
}

/** Applies the pronunciation rules to an already-cleaned (speakable) sentence. */
export function respell(shown: string, ctx: { lang?: SentenceLanguage; filipinoVoice?: boolean } = {}): Respelled {
  const c = { lang: ctx.lang ?? detectLanguage(shown), filipinoVoice: !!ctx.filipinoVoice };
  // Pieces: [saidStart, saidEnd, shownStart, shownEnd]; replaced pieces map as a whole.
  const pieces: [number, number, number, number, boolean][] = [];
  let said = '';
  let i = 0;
  let plainStart = 0;
  const flush = (end: number) => {
    if (end > plainStart) {
      pieces.push([said.length, said.length + (end - plainStart), plainStart, end, false]);
      said += shown.slice(plainStart, end);
    }
  };
  while (i < shown.length) {
    let hit: { len: number; out: string } | null = null;
    // Only try rules at token starts (or at symbols), which keeps this linear in practice.
    const prev = i > 0 ? shown[i - 1] : ' ';
    const atToken = !/[A-Za-z0-9]/.test(prev) || !/[A-Za-z0-9]/.test(shown[i]);
    if (atToken) {
      for (const r of RULES) {
        r.re.lastIndex = i;
        const m = r.re.exec(shown);
        if (m && m.index === i && m[0].length) {
          const out = r.say(m, c);
          if (out !== null) { hit = { len: m[0].length, out }; break; }
        }
      }
    }
    if (!hit) { i++; continue; }
    flush(i);
    pieces.push([said.length, said.length + hit.out.length, i, i + hit.len, true]);
    said += hit.out;
    i += hit.len;
    plainStart = i;
  }
  flush(shown.length);
  const map = (pos: number, edge: 'start' | 'end') => {
    for (const [ss, se, hs, he, replaced] of pieces) {
      if (pos >= ss && (pos < se || (edge === 'end' && pos === se))) {
        if (replaced) return edge === 'start' ? hs : he;
        return hs + (pos - ss);
      }
    }
    return edge === 'start' ? Math.min(pos, shown.length) : shown.length;
  };
  return { said, toShown: (start, end) => ({ start: map(start, 'start'), end: Math.max(map(start, 'start'), map(end, 'end')) }) };
}

/** Splits text into sentence-sized segments, keeping paragraph boundaries. */
export function toSegments(text: string): { text: string; paragraph: number }[] {
  const out: { text: string; paragraph: number }[] = [];
  text.split(/\n\s*\n/).forEach((para, p) => {
    const parts = para.trim().match(/(?:\b(?:e\.g|i\.e|vs|etc|Dr|Mr|Ms|Mrs|St)\.|[^.!?])+[.!?]+["”')\]]*\s*(?:[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]️?\s*)*|(?:\b(?:e\.g|i\.e|vs|etc|Dr|Mr|Ms|Mrs|St)\.|[^.!?])+$/gu) ?? [para.trim()];
    parts.map((s) => s.trim()).filter(Boolean).forEach((s) => out.push({ text: s, paragraph: p }));
  });
  return out;
}

/** HIMMEL's pitch range: medium to medium-low, never pushed into a high or artificially deep voice. */
export const PITCH_MIN = 0.85;
export const PITCH_MAX = 1.1;
export const DEFAULT_PITCH = 1;
export const clampPitch = (p: number) => Math.min(PITCH_MAX, Math.max(PITCH_MIN, Number.isFinite(p) ? p : DEFAULT_PITCH));
