import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  INTRO_MESSAGE_SIZES, INTRO_NAME, OFFICIAL_INTRO, introCue, introMessages, introParagraphs, introText, isIntroReplayRequest, isVerseParagraph,
} from './introText';
import { PASSAGES } from '@/ai/verses';
import { passageText } from '@/ai/faith';
import { respell, speakable, toSegments } from '@/lib/voice';
import { expressionForIntent, inferIntent } from '@/kyle/expressions';
import { gestureForCue } from '@/kyle/avatar/rigMap';

/** A second copy of the owner's text, kept apart from the app code. */
const FIXTURE = readFileSync(new URL('../../../tests/fixtures/official-intro.txt', import.meta.url), 'utf8');

describe('official introduction: exact text', () => {
  it('is the owner-supplied text, character for character', () => {
    expect(OFFICIAL_INTRO).toBe(FIXTURE);
    // Spot checks of details that are easy to lose: straight quotes and apostrophes, emoji, the dash, the verse.
    expect(OFFICIAL_INTRO.startsWith('Hi, Anne! Finally, we meet! 😊💙\n\n')).toBe(true);
    expect(OFFICIAL_INTRO.endsWith("Let's make that RPm dream a reality!\n\n— Himmel 💙")).toBe(true);
    expect(OFFICIAL_INTRO).toContain('\n\n"I can do all things through Christ who strengthens me."\n\n');
    expect(OFFICIAL_INTRO).not.toMatch(/[‘’“”]/);
    expect(OFFICIAL_INTRO.match(/\bAnne\b/g)).toHaveLength(3);
  });

  it('the default profile (and a missing name) gets exactly the official text', () => {
    expect(INTRO_NAME).toBe('Anne');
    for (const n of ['Anne', ' Anne ', '', '   ', undefined, null]) expect(introText(n)).toBe(OFFICIAL_INTRO);
  });

  it('for another examinee only the three places that name Anne change', () => {
    const t = introText('Bea');
    expect(t.match(/\bBea\b/g)).toHaveLength(3);
    expect(t).not.toMatch(/\bAnne\b/);
    expect(t.replace(/\bBea\b/g, 'Anne')).toBe(OFFICIAL_INTRO);
    // Names with special replacement characters are inserted literally.
    expect(introText('$& Jo').match(/\$& Jo/g)).toHaveLength(3);
  });

  it('keeps the 16 paragraphs, each separated by one blank line', () => {
    const ps = introParagraphs(OFFICIAL_INTRO);
    expect(ps).toHaveLength(16);
    expect(ps.join('\n\n')).toBe(OFFICIAL_INTRO);
    for (const p of ps) expect(p).toBe(p.trim());
    expect(ps[0]).toBe('Hi, Anne! Finally, we meet! 😊💙');
    expect(ps[15]).toBe('— Himmel 💙');
  });

  it('quotes Philippians 4:13 exactly as in the app\'s checked verse library (World English Bible)', () => {
    const phi = PASSAGES.find((p) => p.ref === 'Philippians 4:13')!;
    const verse = introParagraphs(OFFICIAL_INTRO).filter(isVerseParagraph);
    expect(verse).toEqual([`"${passageText(phi)}"`]);
    expect(OFFICIAL_INTRO).toContain('As Philippians 4:13 reminds us:');
  });
});

describe('official introduction: chat messages', () => {
  it('groups every paragraph, in order, into chat messages without changing the text', () => {
    const ps = introParagraphs(OFFICIAL_INTRO);
    const msgs = introMessages(ps.length);
    expect(msgs.flat()).toEqual(ps.map((_, i) => i));
    expect(msgs).toHaveLength(INTRO_MESSAGE_SIZES.length);
    expect(msgs[0]).toEqual([0]); // "Hi, Anne! Finally, we meet!" on its own
    expect(msgs.map((m) => m.map((i) => ps[i]).join('\n\n')).join('\n\n')).toBe(OFFICIAL_INTRO);
    // The verse stays in the same message as "As Philippians 4:13 reminds us:".
    const verseAt = ps.findIndex(isVerseParagraph);
    expect(msgs.find((m) => m.includes(verseAt))).toContain(verseAt - 1);
  });

  it('copes with a different paragraph count (a future text) by never dropping paragraphs', () => {
    expect(introMessages(3).flat()).toEqual([0, 1, 2]);
    expect(introMessages(20).flat()).toEqual(Array.from({ length: 20 }, (_, i) => i));
  });
});

describe('official introduction: speech', () => {
  const segs = toSegments(OFFICIAL_INTRO);

  it('every word is spoken: the sentences rebuild each paragraph exactly', () => {
    const ps = introParagraphs(OFFICIAL_INTRO);
    ps.forEach((p, i) => expect(segs.filter((s) => s.paragraph === i).map((s) => s.text).join(' ')).toBe(p));
  });

  it('the voice says the words, not the emoji, and pronounces the app name, RPm and the verse reference', () => {
    const said = segs.map((s) => respell(speakable(s.text)).said);
    expect(said.join(' ')).not.toMatch(/[\u{1F000}-\u{1FAFF}—]/u);
    expect(said[0]).toBe('Hi, Anne!');
    expect(said[1]).toBe('Finally, we meet!');
    expect(said).toContain("I'm Himmel, your personal AI Psychology Study Companion here in A F L R R P M.");
    expect(said).toContain('My purpose is simple: to help you achieve your dream of becoming a Registered Psychometrician (R P M).');
    expect(said).toContain('As Philippians chapter 4, verse 13 reminds us:');
    expect(said).toContain('"I can do all things through Christ who strengthens me."');
    expect(said[said.length - 1]).toBe('Himmel');
  });

  it('every sentence has a hand-set face and gesture cue (also with another nickname)', () => {
    for (const text of [OFFICIAL_INTRO, introText('Bea')]) {
      for (const s of toSegments(text)) expect(introCue(s.text), s.text).toBeDefined();
    }
  });

  it('the cues follow what HIMMEL is saying', () => {
    const cue = (start: string) => introCue(segs.find((s) => s.text.startsWith(start))!.text)!;
    expect(cue('Hi, Anne!')).toEqual({ intent: 'greeting', expression: 'friendly' });
    expect(gestureForCue(cue('Hi, Anne!').intent, cue('Hi, Anne!').expression)?.clip).toBe('greet');
    expect(gestureForCue(cue("I'll be cheering").intent, cue("I'll be cheering").expression)?.clip).toBe('celebrate');
    expect(gestureForCue(cue("Let's make that RPm dream").intent, cue("Let's make that RPm dream").expression)?.clip).toBe('celebrate');
    expect(gestureForCue(cue('Whether you').intent, cue('Whether you').expression)?.clip).toBe('explain');
    expect(cue('So, what do you say?').expression).toBe('curious');
    expect(cue('"I can do all things').expression).toBe('encouraging');
    expect(cue('— Himmel').intent).toBe('greeting');
    // No sentence of the introduction gets the concerned face (it is a happy welcome).
    for (const s of segs) expect(introCue(s.text)!.expression).not.toBe('concerned');
  });

  it('the cues give faces the automatic rules would miss (why the cues exist)', () => {
    expect(expressionForIntent(inferIntent('Finally, we meet! 😊💙'))).toBe('neutral');
    expect(introCue('Finally, we meet! 😊💙')!.expression).toBe('happy');
    expect(expressionForIntent(inferIntent('— Himmel 💙'))).toBe('neutral');
    expect(gestureForCue(introCue('— Himmel 💙')!.intent, 'happy')?.clip).toBe('greet');
  });
});

describe('typed requests for the introduction', () => {
  it.each([
    'Introduce yourself', 'introduce yourself!', 'Please introduce yourself.', 'Can you introduce yourself again?', 'Himmel, introduce yourself please',
    'Replay your introduction', 'Repeat the intro', 'Show me your introduction', 'Magpakilala ka', 'Magpakilala ka ulit po', 'Ipakilala mo ang sarili mo',
    'Hi Himmel, can you re-introduce yourself?',
  ])('"%s" is answered with the official introduction', (t) => expect(isIntroReplayRequest(t)).toBe(true));

  it.each([
    'How do I introduce myself in a job interview?', 'Who are you?', 'Explain the introduction of the MMPI-2', 'introduce yourself to Freud\'s theory',
    'What is the introduction of DSM-5-TR about?', 'Can you introduce yourself and then explain reliability?', '',
  ])('"%s" goes to the AI as usual', (t) => expect(isIntroReplayRequest(t)).toBe(false));
});
