import { describe, expect, it } from 'vitest';
import { PERSONA, personaPrompt, personaPromptCompact, identityLine } from './persona';
import { buildMessages, kyleSystemPrompt } from './prompts';
import { faithTurn } from './faith';
import { speakable } from '@/lib/voice';
import type { TutorLanguage } from '@/types';

const LANGS: TutorLanguage[] = ['en', 'fil', 'taglish'];

describe('HIMMEL persona', () => {
  it('names HIMMEL as an AI created by Kyle Pontipedra', () => {
    expect(PERSONA.name).toBe('HIMMEL');
    expect(PERSONA.creator).toBe('Kyle Pontipedra');
    expect(identityLine()).toBe('You are HIMMEL, an AI study companion created by Kyle Pontipedra.');
  });

  it('full prompt carries the identity, the official name origin, the personality and the boundaries', () => {
    const p = personaPrompt();
    expect(p).toContain('You are HIMMEL');
    expect(p).toContain('created by Kyle Pontipedra');
    for (const line of PERSONA.nameOrigin) expect(p).toContain(line);
    for (const line of PERSONA.personality) expect(p).toContain(line);
    for (const line of PERSONA.boundaries) expect(p).toContain(line);
    // The questions that should trigger the story are spelled out for the model.
    expect(p).toMatch(/why you are called Himmel/);
    expect(p).toMatch(/named after Himmel from Frieren/);
  });

  it('compact prompt for on-device models keeps the identity, the origin and the boundary', () => {
    const p = personaPromptCompact();
    expect(p).toContain('You are HIMMEL');
    expect(p).toContain('Kyle Pontipedra');
    expect(p).toContain("Frieren: Beyond Journey's End");
    expect(p).toMatch(/not the character himself/);
    expect(p).toMatch(/You are an AI, not a human/);
    expect(p).toMatch(/official introduction is fixed/);
  });

  // The router builds the messages again for every provider it tries (Groq → Gemini → other →
  // local), so the persona must be present whichever target the build is for.
  it.each(LANGS)('every provider route gets the persona (%s)', (language) => {
    for (const local of [false, true]) {
      const msgs = buildMessages({ history: [], userText: 'Why are you named Himmel?', passages: [], nickname: 'Anne', language, local });
      const sys = msgs[0];
      expect(sys.role).toBe('system');
      const faith = faithTurn([], 'Why are you named Himmel?', 'when-helpful', { max: local ? 1 : 2 });
      expect(sys.content).toBe(kyleSystemPrompt({ nickname: 'Anne', language, local, faith }));
      expect(sys.content).toContain('You are HIMMEL');
      expect(sys.content).toContain('Kyle Pontipedra');
      expect(sys.content).toContain('Frieren');
      expect(sys.content).not.toMatch(/\bKYLE\b/);
    }
  });
});

describe('spoken name', () => {
  it('reads the all-caps name as the name "Himmel" and leaves the creator alone', () => {
    expect(speakable('Ask HIMMEL anything.')).toBe('Ask Himmel anything.');
    expect(speakable('— Himmel 💙')).toBe('Himmel');
    expect(speakable('Created by Kyle Pontipedra.')).toBe('Created by Kyle Pontipedra.');
  });
});
