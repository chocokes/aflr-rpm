import { describe, expect, it } from 'vitest';
import { amplitudeToWeights, emptyWeights, jawOpen, VisemeTimeline, wordToVisemes, VISEMES } from './visemes';

describe('wordToVisemes', () => {
  it('maps lip closures, labiodentals and vowels from spelling', () => {
    expect(wordToVisemes('mama')).toEqual(['MBP', 'A', 'MBP', 'A']);
    expect(wordToVisemes('five')).toContain('FV');
    expect(wordToVisemes('see')).toContain('I');
    expect(wordToVisemes('you')[1] ?? wordToVisemes('you')[0]).toBeDefined();
    expect(wordToVisemes('book')).toEqual(['MBP', 'U', 'E']);
  });
  it('handles Filipino spelling and ignores punctuation', () => {
    expect(wordToVisemes('Kumusta!')).toEqual(wordToVisemes('kumusta'));
    expect(wordToVisemes('ng').length).toBeGreaterThan(0);
  });
  it('returns nothing for symbols only', () => {
    expect(wordToVisemes('—')).toEqual([]);
  });
});

describe('VisemeTimeline', () => {
  it('moves the mouth only during a scheduled word and returns to neutral after it', () => {
    const tl = new VisemeTimeline();
    tl.addWord('papa', 1000, 400);
    expect(tl.sample(900).neutral).toBe(1);
    const mid = tl.sample(1200);
    expect(jawOpen(mid)).toBeGreaterThan(0.3);
    expect(tl.sample(1600).neutral).toBe(1);
  });
  it('clear() closes the mouth immediately', () => {
    const tl = new VisemeTimeline();
    tl.addWord('hello', 0, 500);
    expect(jawOpen(tl.sample(200))).toBeGreaterThan(0);
    tl.clear();
    expect(tl.sample(200)).toEqual(emptyWeights());
  });
  it('weights stay within 0..1', () => {
    const tl = new VisemeTimeline();
    tl.addSentenceEstimate('Reliability means consistency of measurement.', 0, 1);
    for (let t = 0; t < 4000; t += 37) {
      const w = tl.sample(t);
      for (const v of VISEMES) { expect(w[v]).toBeGreaterThanOrEqual(0); expect(w[v]).toBeLessThanOrEqual(1); }
    }
  });
});

describe('amplitudeToWeights', () => {
  it('keeps the mouth closed below the noise floor', () => {
    expect(jawOpen(amplitudeToWeights(0.01, 0.3))).toBe(0);
  });
  it('opens with loudness', () => {
    expect(jawOpen(amplitudeToWeights(0.2, 0.3))).toBeGreaterThan(jawOpen(amplitudeToWeights(0.06, 0.3)));
  });
});
