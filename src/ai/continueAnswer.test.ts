import { describe, expect, it } from 'vitest';
import { finishedPart, joinAnswer } from './continueAnswer';

const go = (cut: string, next: string) => joinAnswer(finishedPart(cut), next);

describe('going on with an answer that was cut', () => {
  it('drops the unfinished sentence and goes on in the same paragraph', () => {
    expect(finishedPart('Reliability is consistency. Validity is accu').text).toBe('Reliability is consistency.');
    expect(go('Reliability is consistency. Validity is accu', 'Validity is accuracy.')).toBe('Reliability is consistency. Validity is accuracy.');
  });
  it('keeps a finished sentence whole', () => {
    expect(finishedPart('Reliability is **consistency.**')).toEqual({ text: 'Reliability is **consistency.**', atLineEnd: false });
  });
  it('goes on with the next list item, and never leaves an empty number behind', () => {
    expect(go('Tatlong uri:\n1. Test-retest\n2. Split-ha', '2. Split-half\n3. Internal consistency')).toBe('Tatlong uri:\n1. Test-retest\n2. Split-half\n3. Internal consistency');
    expect(finishedPart('Three kinds:\n1. Test-retest\n2. ').text).toBe('Three kinds:\n1. Test-retest');
  });
  it('goes on with the next table row', () => {
    const t = '| Theory | Idea |\n|---|---|\n| Piaget | Stages. |\n| Vygotsky | Social lear';
    expect(go(t, '| Vygotsky | Social learning. |\n| Erikson | Crises. |')).toBe('| Theory | Idea |\n|---|---|\n| Piaget | Stages. |\n| Vygotsky | Social learning. |\n| Erikson | Crises. |');
  });
  it('drops words the model repeats, and leading dots', () => {
    expect(go('Norms compare scores to a group. Percentile', '… Norms compare scores to a group. Percentile ranks show standing.')).toBe('Norms compare scores to a group. Percentile ranks show standing.');
  });
  it('starts a new block for headings and after a finished line', () => {
    expect(go('Intro text here.', '## Next part')).toBe('Intro text here.\n\n## Next part');
    expect(go('First paragraph without a period\nSeco', 'Second paragraph.')).toBe('First paragraph without a period\n\nSecond paragraph.');
  });
  it('cuts at a word when there is no sentence end, and copes with one long word or nothing new', () => {
    expect(finishedPart('one two thr').text).toBe('one two');
    expect(finishedPart('abc').text).toBe('abc');
    expect(go('Done already.', '  ')).toBe('Done already.');
  });
});
