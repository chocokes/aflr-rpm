/**
 * What the makers of common device voices say about them. Web Speech voices carry no gender
 * field, and a page cannot record or measure device speech (it does not pass through Web
 * Audio), so the only honest source is the vendor's own description of each named voice:
 *  - Microsoft: the neural voice gallery (Edge "Online (Natural)" voices) and the Windows
 *    desktop voices list each voice's gender.
 *  - Apple: the macOS / iOS spoken-content voice list (male and female voices by name).
 *  - Google: Chrome's desktop voices state "Male" / "Female" in the voice name itself.
 * Everything else is "unknown". The app says "listed as male by <vendor>", never "male", and
 * always offers a preview so the person can hear it.
 */

export type ListedGender = 'male' | 'female' | 'child' | 'unknown';
export type Vendor = 'Microsoft' | 'Apple' | 'Google' | 'other';

export interface VoiceInfo {
  gender: ListedGender;
  vendor: Vendor;
  /** First name as the vendor uses it (e.g. "James"), when recognised. */
  person?: string;
  /** Neural / enhanced quality voices, which sound far more natural. */
  natural: boolean;
  /** Novelty or formant (robotic-sounding) voices, never chosen automatically. */
  novelty: boolean;
  /** BCP 47 language, normalised (en-PH, fil-PH…). */
  lang: string;
}

/* Microsoft (neural "Online (Natural)" voices and Windows desktop voices), English + Filipino. */
const MICROSOFT_MALE = [
  // en-US
  'andrew', 'brian', 'christopher', 'eric', 'guy', 'roger', 'steffan', 'davis', 'jason', 'tony', 'david', 'mark',
  // en-GB, en-AU, en-CA, en-IE, en-IN, en-NZ, en-PH, en-SG, en-ZA, en-HK, en-KE, en-NG, en-TZ
  'ryan', 'thomas', 'george', 'william', 'james', 'liam', 'richard', 'connor', 'sean', 'prabhat', 'ravi', 'mitchell',
  'wayne', 'luke', 'sam', 'chilemba', 'abeo', 'elimu',
  // fil-PH
  'angelo',
];
const MICROSOFT_FEMALE = [
  'aria', 'ava', 'emma', 'jenny', 'michelle', 'jane', 'nancy', 'sara', 'amber', 'ashley', 'cora', 'elizabeth', 'monica', 'zira',
  'libby', 'sonia', 'hazel', 'susan', 'natasha', 'catherine', 'clara', 'linda', 'emily', 'neerja', 'heera', 'molly', 'rosa',
  'luna', 'leah', 'asilia', 'ezinne', 'imani', 'yan', 'blessica', 'mia', 'abbi', 'bella', 'hollie', 'olivia',
];
const MICROSOFT_CHILD = ['ana', 'maisie'];

/* Apple (macOS / iOS / iPadOS). */
const APPLE_MALE = ['daniel', 'alex', 'aaron', 'arthur', 'evan', 'nathan', 'tom', 'rishi', 'gordon', 'lee', 'fred', 'ralph', 'reed', 'rocko', 'eddy', 'grandpa', 'albert'];
const APPLE_FEMALE = [
  'samantha', 'karen', 'moira', 'tessa', 'fiona', 'victoria', 'allison', 'ava', 'susan', 'zoe', 'nicky', 'kate', 'serena', 'martha',
  'catherine', 'veena', 'kathy', 'princess', 'vicki', 'shelley', 'sandy', 'flo', 'grandma', 'isha', 'joelle', 'noelle', 'matilda',
  'stephanie', 'sangeeta',
];
const APPLE_CHILD = ['junior'];
/** Apple novelty voices and the Eloquence formant voices: robotic or comic. */
const APPLE_NOVELTY = [
  'fred', 'ralph', 'albert', 'junior', 'kathy', 'princess', 'vicki', 'reed', 'rocko', 'eddy', 'grandpa', 'grandma', 'flo', 'sandy', 'shelley',
  'bad news', 'bahh', 'bells', 'boing', 'bubbles', 'cellos', 'good news', 'jester', 'organ', 'superstar', 'trinoids', 'whisper', 'wobble',
  'zarvox', 'deranged', 'hysterical', 'pipe organ',
];

const norm = (s: string) => s.toLowerCase().trim();

export function normaliseLang(lang: string): string {
  const [l, r] = lang.replace('_', '-').split('-');
  return r ? `${l.toLowerCase()}-${r.toUpperCase()}` : l.toLowerCase();
}

/** Describes a device voice from its name, URI and language. */
export function describeVoice(v: { name: string; voiceURI?: string; lang: string; localService?: boolean }): VoiceInfo {
  const name = v.name.trim();
  const uri = v.voiceURI ?? '';
  const lang = normaliseLang(v.lang || '');
  const base = { lang, natural: false, novelty: false };

  // Microsoft: "Microsoft Andrew Online (Natural) - English (United States)",
  //            "Microsoft AndrewMultilingual Online (Natural) - …", "Microsoft David - English (United States)".
  const ms = /^Microsoft\s+([A-Za-z]+?)(?:Multilingual)?(?:\s+(?:Online|Desktop))?(?:\s+\(Natural\))?\s+-\s+/i.exec(name);
  if (ms) {
    const person = ms[1];
    const p = norm(person);
    const natural = /\(Natural\)|Online/i.test(name);
    const gender: ListedGender = MICROSOFT_MALE.includes(p) ? 'male' : MICROSOFT_FEMALE.includes(p) ? 'female' : MICROSOFT_CHILD.includes(p) ? 'child' : 'unknown';
    return { ...base, vendor: 'Microsoft', person, natural, gender };
  }

  // Google (Chrome desktop): "Google UK English Male", "Google UK English Female", "Google US English".
  if (/^Google\b/i.test(name)) {
    const gender: ListedGender = /\bmale\b/i.test(name) && !/\bfemale\b/i.test(name) ? 'male' : /\bfemale\b/i.test(name) ? 'female' : 'unknown';
    return { ...base, vendor: 'Google', natural: true, gender };
  }

  // Apple: "Daniel", "Daniel (Enhanced)", "Reed (English (US))", voiceURI com.apple.voice.compact.en-GB.Daniel,
  // com.apple.eloquence.en-US.Reed, com.apple.speech.synthesis.voice.Alex.
  const appleUri = /^com\.apple\./i.test(uri);
  const first = norm(name.replace(/\s*\(.*$/, ''));
  const uriName = appleUri ? norm(uri.split('.').pop() ?? '') : '';
  const p = APPLE_NOVELTY.includes(first) || APPLE_MALE.includes(first) || APPLE_FEMALE.includes(first) || APPLE_CHILD.includes(first) ? first : uriName;
  if (appleUri || (p && !/\s/.test(p) && (APPLE_MALE.includes(p) || APPLE_FEMALE.includes(p) || APPLE_CHILD.includes(p) || APPLE_NOVELTY.includes(p)))) {
    const novelty = APPLE_NOVELTY.includes(p) || /eloquence|speech\.synthesis\.voice\.(?:fred|ralph|albert|junior|kathy|princess|vicki)/i.test(uri);
    const gender: ListedGender = APPLE_MALE.includes(p) ? 'male' : APPLE_FEMALE.includes(p) ? 'female' : APPLE_CHILD.includes(p) ? 'child' : 'unknown';
    const natural = /\((?:Enhanced|Premium)\)/i.test(name) || /\.(?:premium|enhanced)\./i.test(uri);
    return { ...base, vendor: 'Apple', person: p ? p[0].toUpperCase() + p.slice(1) : undefined, natural, novelty, gender };
  }
  return { ...base, vendor: 'other', gender: 'unknown' };
}

/** "Listed as male by Microsoft" (or an honest "not listed" line) for the voice picker. */
export function listedGenderText(info: VoiceInfo): string {
  if (info.gender === 'unknown') return 'Gender not listed by the voice maker — preview to check';
  const who = info.vendor === 'other' ? 'the voice maker' : info.vendor;
  return `Listed as ${info.gender === 'child' ? 'a child' : info.gender} voice by ${who}`;
}

const REGION: Record<string, string> = {
  'en-PH': 'English (Philippines)', 'fil-PH': 'Filipino (Philippines)', 'en-US': 'English (US)', 'en-GB': 'English (UK)',
  'en-AU': 'English (Australia)', 'en-CA': 'English (Canada)', 'en-IE': 'English (Ireland)', 'en-IN': 'English (India)',
  'en-NZ': 'English (New Zealand)', 'en-SG': 'English (Singapore)', 'en-ZA': 'English (South Africa)', 'en-HK': 'English (Hong Kong)',
};
export const languageLabel = (lang: string) => REGION[normaliseLang(lang)] ?? lang;
