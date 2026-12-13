import { describe, expect, it } from 'vitest';
import { markdownToSpeech } from './plainText';

describe('markdownToSpeech', () => {
  it('removes Markdown symbols, links, citations and code', () => {
    const md = '## Reliability\n\n**Reliability** is *consistency* [1]. See [this guide](https://x.y).\n\n```js\nconsole.log(1)\n```\n\n- Test-retest\n- Split-half';
    const out = markdownToSpeech(md);
    expect(out).not.toMatch(/[*#`[\]]|https?:/);
    expect(out).toContain('Reliability.');
    expect(out).toContain('Reliability is consistency');
    expect(out).toContain('See this guide');
    expect(out).toContain('(Code shown on screen.)');
    expect(out).toContain('Test-retest.');
  });
  it('summarises tables instead of reading every cell', () => {
    const md = 'Compare:\n\n| A | B |\n|---|---|\n| x | y |\n\nDone.';
    expect(markdownToSpeech(md)).toBe('Compare:\n\n(A table is shown on screen.)\n\nDone.');
  });
});
