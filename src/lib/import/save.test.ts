import { describe, expect, it } from 'vitest';
import { candidateToQuestion, isSavable } from './save';
import type { ImportCandidate } from '@/types';

const cand = (p: Partial<ImportCandidate>): ImportCandidate => ({
  key: 'k', page: 3, stem: 'Which is a measure of central tendency?', choices: ['Range', 'Mean', 'Variance', 'Quartile'], answer: 1,
  explanation: '', subject: 'assessment', topic: null, difficulty: 'easy', confidence: 0.9, flags: [], decision: 'approved', answerChecked: true, ...p,
} as ImportCandidate);
const rec = { id: 'imp-1', fileName: 'reviewer.txt' };

describe('saving an imported question', () => {
  it('keeps the marked answer when an empty choice before it is dropped', () => {
    const q = candidateToQuestion(cand({ choices: ['', 'Range', 'Mean', 'Variance'], answer: 2 }), rec);
    expect(q.choices).toEqual(['Range', 'Mean', 'Variance']);
    expect(q.choices[q.answer]).toBe('Mean');
  });
  it('leaves complete choices and their key as they are', () => {
    const q = candidateToQuestion(cand({}), rec);
    expect([q.choices.length, q.answer, q.importId, q.page, q.status]).toEqual([4, 1, 'imp-1', 3, 'VERIFIED']);
  });
  it('is not ready when the marked answer is an empty choice, or the subject or answer is missing', () => {
    expect(isSavable(cand({}))).toBe(true);
    expect(isSavable(cand({ choices: ['Range', ' ', 'Mean'], answer: 1 }))).toBe(false);
    expect(isSavable(cand({ answer: null }))).toBe(false);
    expect(isSavable(cand({ subject: null }))).toBe(false);
  });
});
