import { describe, expect, it } from 'vitest';
import { clampPitch, detectLanguage, maleVoices, pickFilipinoVoice, pickKyleVoice, respell, scoreVoice, toSegments, usableVoices } from './voice';
import { describeVoice, listedGenderText } from './voiceCatalog';

const v = (name: string, lang: string, voiceURI = name, localService = true) => ({ name, lang, voiceURI, localService, default: false });

/* Voice lists as real browsers report them (names and URIs copied from each platform's format). */
const EDGE_WINDOWS = [
  v('Microsoft David - English (United States)', 'en-US'),
  v('Microsoft Zira - English (United States)', 'en-US'),
  v('Microsoft Aria Online (Natural) - English (United States)', 'en-US', 'Microsoft Aria Online (Natural) - English (United States)', false),
  v('Microsoft Andrew Online (Natural) - English (United States)', 'en-US', 'Microsoft Andrew Online (Natural) - English (United States)', false),
  v('Microsoft AndrewMultilingual Online (Natural) - English (United States)', 'en-US', 'x', false),
  v('Microsoft Rosa Online (Natural) - English (Philippines)', 'en-PH', 'Microsoft Rosa Online (Natural) - English (Philippines)', false),
  v('Microsoft James Online (Natural) - English (Philippines)', 'en-PH', 'Microsoft James Online (Natural) - English (Philippines)', false),
  v('Microsoft Angelo Online (Natural) - Filipino (Philippines)', 'fil-PH', 'Microsoft Angelo Online (Natural) - Filipino (Philippines)', false),
  v('Microsoft Blessica Online (Natural) - Filipino (Philippines)', 'fil-PH', 'Microsoft Blessica Online (Natural) - Filipino (Philippines)', false),
  v('Microsoft Ana Online (Natural) - English (United States)', 'en-US', 'ana', false),
];
const SAFARI_IOS = [
  v('Samantha', 'en-US', 'com.apple.voice.compact.en-US.Samantha'),
  v('Daniel', 'en-GB', 'com.apple.voice.compact.en-GB.Daniel'),
  v('Karen', 'en-AU', 'com.apple.voice.compact.en-AU.Karen'),
  v('Fred', 'en-US', 'com.apple.speech.synthesis.voice.Fred'),
  v('Reed (English (US))', 'en-US', 'com.apple.eloquence.en-US.Reed'),
  v('Aaron', 'en-US', 'com.apple.ttsbundle.siri_Aaron_en-US_compact'),
];
const CHROME_DESKTOP = [
  v('Google US English', 'en-US', 'Google US English', false),
  v('Google UK English Female', 'en-GB', 'Google UK English Female', false),
  v('Google UK English Male', 'en-GB', 'Google UK English Male', false),
  v('Google Deutsch', 'de-DE', 'Google Deutsch', false),
];
const CHROME_ANDROID = [v('English United States', 'en-US'), v('English United Kingdom', 'en-GB'), v('Filipino Philippines', 'fil-PH')];

describe('describeVoice (vendor-listed gender only)', () => {
  it('reads Microsoft names, natural and desktop', () => {
    expect(describeVoice(EDGE_WINDOWS[6])).toMatchObject({ vendor: 'Microsoft', person: 'James', gender: 'male', natural: true, lang: 'en-PH' });
    expect(describeVoice(EDGE_WINDOWS[0])).toMatchObject({ vendor: 'Microsoft', person: 'David', gender: 'male', natural: false });
    expect(describeVoice(EDGE_WINDOWS[4])).toMatchObject({ person: 'Andrew', gender: 'male' });
    expect(describeVoice(EDGE_WINDOWS[5]).gender).toBe('female');
    expect(describeVoice(EDGE_WINDOWS[9]).gender).toBe('child');
    expect(describeVoice(EDGE_WINDOWS[7])).toMatchObject({ gender: 'male', lang: 'fil-PH' });
  });
  it('reads Apple names and flags novelty and formant voices', () => {
    expect(describeVoice(SAFARI_IOS[1])).toMatchObject({ vendor: 'Apple', gender: 'male', novelty: false });
    expect(describeVoice(SAFARI_IOS[0]).gender).toBe('female');
    expect(describeVoice(SAFARI_IOS[3])).toMatchObject({ gender: 'male', novelty: true });
    expect(describeVoice(SAFARI_IOS[4])).toMatchObject({ gender: 'male', novelty: true });
    expect(describeVoice(v('Daniel (Enhanced)', 'en-GB', 'com.apple.voice.enhanced.en-GB.Daniel'))).toMatchObject({ gender: 'male', natural: true });
  });
  it('only trusts Google gender when the name states it', () => {
    expect(describeVoice(CHROME_DESKTOP[2]).gender).toBe('male');
    expect(describeVoice(CHROME_DESKTOP[1]).gender).toBe('female');
    expect(describeVoice(CHROME_DESKTOP[0]).gender).toBe('unknown');
  });
  it('says "unknown" for voices nobody lists (Android Chrome, Linux)', () => {
    for (const x of CHROME_ANDROID) expect(describeVoice(x).gender).toBe('unknown');
    expect(listedGenderText(describeVoice(CHROME_ANDROID[0]))).toMatch(/not listed.*preview/);
    expect(listedGenderText(describeVoice(EDGE_WINDOWS[6]))).toBe('Listed as male voice by Microsoft');
  });
  it('does not mistake longer names for listed ones', () => {
    expect(describeVoice(v('Alexandra', 'en-US')).gender).toBe('unknown');
    expect(describeVoice(v('Samuel', 'en-US')).gender).toBe('unknown');
  });
});

describe('choosing HIMMEL’s voice', () => {
  it('Edge on Windows: the English (Philippines) natural male voice', () => {
    expect(pickKyleVoice(EDGE_WINDOWS)?.name).toBe('Microsoft James Online (Natural) - English (Philippines)');
    expect(pickFilipinoVoice(EDGE_WINDOWS)?.name).toMatch(/Angelo/);
  });
  it('Edge without en-PH voices: a natural US male voice ahead of the desktop one', () => {
    const list = EDGE_WINDOWS.filter((x) => !/Philippines/.test(x.name));
    expect(pickKyleVoice(list)?.name).toMatch(/Andrew/);
    expect(pickFilipinoVoice(list)).toBeUndefined();
  });
  it('Safari on iPhone: Daniel or Aaron, never Samantha or the novelty voices', () => {
    const picked = pickKyleVoice(SAFARI_IOS)?.name;
    expect(['Daniel', 'Aaron']).toContain(picked);
    expect(maleVoices(SAFARI_IOS).map((x) => x.name)).not.toContain('Fred');
    expect(maleVoices(SAFARI_IOS).map((x) => x.name)).not.toContain('Reed (English (US))');
  });
  it('Chrome desktop: Google UK English Male', () => {
    expect(pickKyleVoice(CHROME_DESKTOP)?.name).toBe('Google UK English Male');
  });
  it('a device with only female voices: no automatic voice rather than a female one', () => {
    expect(pickKyleVoice([SAFARI_IOS[0], SAFARI_IOS[2], CHROME_DESKTOP[1]])).toBeUndefined();
  });
  it('Android Chrome (no gender listed): falls back to an unlisted English voice', () => {
    expect(pickKyleVoice(CHROME_ANDROID)?.name).toBe('English United States');
    expect(maleVoices(CHROME_ANDROID)).toEqual([]);
  });
  it('keeps the person’s saved choice, even one not listed as male', () => {
    expect(pickKyleVoice(EDGE_WINDOWS, 'Microsoft Zira - English (United States)')?.name).toMatch(/Zira/);
    expect(pickKyleVoice(EDGE_WINDOWS, 'gone-voice')?.name).toMatch(/James/);
  });
  it('ranks male above unlisted above female, and drops other languages and novelty voices from the picker', () => {
    expect(scoreVoice(CHROME_DESKTOP[2])).toBeGreaterThan(scoreVoice(CHROME_DESKTOP[0]));
    expect(scoreVoice(CHROME_DESKTOP[0])).toBeGreaterThan(scoreVoice(CHROME_DESKTOP[1]));
    const names = usableVoices([...CHROME_DESKTOP, ...SAFARI_IOS]).map((x) => x.name);
    expect(names).not.toContain('Google Deutsch');
    expect(names).not.toContain('Fred');
    expect(names).toContain('Samantha'); // selectable by hand, never automatic
  });
});

describe('language detection', () => {
  it.each([
    ['Reliability is the consistency of a measure.', 'en'],
    ['Kaya mo yan, Anne! Galingan mo sa pagsusulit.', 'fil'],
    ['Okay, so ang reliability ay yung consistency ng test.', 'fil'],
    ["Let's review muna before the exam.", 'taglish'],
  ] as const)('%s → %s', (text, lang) => {
    expect(detectLanguage(text)).toBe(lang);
  });
});

describe('respell (what the voice says, mapped back to the subtitles)', () => {
  it('spells out credentials and test names', () => {
    expect(respell('Future Anne, RPm.').said).toBe('Future Anne, R P M.');
    expect(respell('Check the DSM-5-TR and ICD-11 criteria.').said).toBe('Check the D S M 5 T R and I C D 11 criteria.');
    expect(respell('The MMPI-2 and WAIS-IV differ.').said).toBe('The M M P I 2 and WAIS 4 differ.');
    expect(respell('The PRC gives the BLEPP.').said).toBe('The P R C gives the B L E P P.');
  });
  it('reads symbols and Latin abbreviations', () => {
    expect(respell("Cronbach's α should be ≥ .70, e.g. in a new scale.").said).toBe("Cronbach's alpha should be greater than or equal to .70, for example, in a new scale.");
    expect(respell('Significant if p < .05 and r² is high.').said).toBe('Significant if p less than .05 and r squared is high.');
  });
  it('reads "mga" and "ng" as words for English voices, and leaves them to a Filipino voice', () => {
    expect(respell('Ang mga tanong ng exam.').said).toBe('Ang manga tanong nang exam.');
    expect(respell('Ang mga tanong ng exam.', { filipinoVoice: true }).said).toBe('Ang mga tanong ng exam.');
  });
  it('leaves ordinary words alone (no partial-word matches)', () => {
    const s = 'Psychology students study rpms, songs and things.';
    expect(respell(s).said).toBe(s);
  });
  it('maps a spoken word range back to the shown word', () => {
    const shown = 'Future Anne, RPm, you got this.';
    const r = respell(shown);
    const at = r.said.indexOf('R P M');
    expect(r.toShown(at, at + 1)).toEqual({ start: shown.indexOf('RPm'), end: shown.indexOf('RPm') + 3 });
    const you = r.said.indexOf('you');
    expect(r.toShown(you, you + 3)).toEqual({ start: shown.indexOf('you'), end: shown.indexOf('you') + 3 });
  });
});

describe('toSegments', () => {
  it('does not split sentences at abbreviations', () => {
    expect(toSegments('Use a scale, e.g. the BDI. Then score it.').map((s) => s.text)).toEqual(['Use a scale, e.g. the BDI.', 'Then score it.']);
  });
});

describe('clampPitch', () => {
  it('keeps the pitch medium to medium-low', () => {
    expect(clampPitch(1.4)).toBe(1.1);
    expect(clampPitch(0.5)).toBe(0.85);
    expect(clampPitch(Number.NaN)).toBe(1);
  });
});
