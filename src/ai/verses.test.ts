import { describe, expect, it } from 'vitest';
import { PASSAGES } from './verses';
import { displayText, passageText } from './faith';

describe('verse library', () => {
  it('every quoted part is a contiguous, unchanged part of the published verse', () => {
    for (const p of PASSAGES) {
      for (const v of p.verses) {
        expect(v.shown.length, `${p.ref}:${v.v}`).toBeGreaterThan(10);
        expect(v.source.includes(v.shown), `${p.ref}:${v.v} is quoted unchanged`).toBe(true);
        // A trimmed verse starts and ends at a sentence or quotation boundary, never mid-phrase.
        const start = v.source.indexOf(v.shown);
        const before = v.source.slice(0, start);
        const after = v.source.slice(start + v.shown.length);
        expect(before === '' || /[.?!:,]\s*“?$|“$/.test(before), `${p.ref}:${v.v} starts at a boundary`).toBe(true);
        expect(after === '' || /^(?:[”,.]|\s)/.test(after), `${p.ref}:${v.v} ends at a boundary`).toBe(true);
      }
    }
  });

  it('references agree with the verses they hold', () => {
    for (const p of PASSAGES) {
      const nums = p.verses.map((v) => v.v);
      const range = nums.length > 1 ? `${nums[0]}–${nums[nums.length - 1]}` : `${nums[0]}`;
      expect(p.ref.endsWith(`${p.chapter}:${range}`), p.ref).toBe(true);
      nums.slice(1).forEach((n, i) => expect(n).toBe(nums[i] + 1));
    }
    expect(new Set(PASSAGES.map((p) => p.id)).size).toBe(PASSAGES.length);
  });

  it('holds the passages the persona suggests, with their exact WEB wording', () => {
    const text = (ref: string) => passageText(PASSAGES.find((p) => p.ref === ref)!);
    expect(text('Proverbs 3:5–6')).toBe('Trust in the LORD with all your heart, and don’t lean on your own understanding. In all your ways acknowledge him, and he will make your paths straight.');
    expect(text('Philippians 4:6–7')).toBe('In nothing be anxious, but in everything, by prayer and petition with thanksgiving, let your requests be made known to God. And the peace of God, which surpasses all understanding, will guard your hearts and your thoughts in Christ Jesus.');
    expect(text('Isaiah 41:10')).toMatch(/^Don’t you be afraid, for I am with you\./);
    expect(text('Jeremiah 29:11')).toMatch(/to give you hope and a future\.$/);
    expect(text('Joshua 1:9')).toBe('Haven’t I commanded you? Be strong and courageous. Don’t be afraid. Don’t be dismayed, for the LORD your God is with you wherever you go.');
    expect(text('Romans 8:28')).toMatch(/^We know that all things work together for good/);
    expect(text('Matthew 11:28')).toBe('Come to me, all you who labor and are heavily burdened, and I will give you rest.');
    expect(text('Psalm 23:1')).toBe('The LORD is my shepherd; I shall lack nothing.');
    expect(text('Philippians 4:13')).toBe('I can do all things through Christ who strengthens me.');
    expect(text('1 Corinthians 16:14')).toBe('Let all that you do be done in love.');
  });

  it('marks passages that start or end mid-sentence when displayed', () => {
    const d = (ref: string) => displayText(PASSAGES.find((p) => p.ref === ref)!);
    expect(d('Isaiah 40:31').startsWith('…but those who wait')).toBe(true);
    expect(d('Colossians 3:23').endsWith('not for men…')).toBe(true);
    expect(d('Psalm 23:1')).toBe('The LORD is my shepherd; I shall lack nothing.');
  });
});
