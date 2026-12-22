import { nowIso, uid } from '@/lib/utils';
import type { ImportCandidate, ImportRecord, Question } from '@/types';

/** Ready to save: a question, two or more choices with text, a subject, and an answer that points at one of those choices. */
export function isSavable(c: ImportCandidate): boolean {
  return c.stem.trim().length >= 5 && c.choices.filter((x) => x.trim()).length >= 2
    && c.answer != null && !!c.choices[c.answer]?.trim() && !!c.subject;
}

/**
 * The saved question for an approved candidate. Choices left empty are dropped, and the answer
 * key moves with them, so it always points at the choice the student marked.
 */
export function candidateToQuestion(c: ImportCandidate, record: Pick<ImportRecord, 'id' | 'fileName'>, now = nowIso()): Question {
  const kept = c.choices.map((text, i) => ({ text: text.trim(), i })).filter((x) => x.text);
  const answer = kept.findIndex((x) => x.i === c.answer);
  if (answer < 0 || !c.subject) throw new Error('This item has no answer or subject yet.');
  return {
    id: uid('IMP'), subject: c.subject, topic: c.topic ?? 'Imported', subtopic: c.topic ?? 'Imported', objective: 'Imported from your reviewer',
    difficulty: c.difficulty, stem: c.stem.trim(), choices: kept.map((x) => x.text), answer, explanation: c.explanation.trim() || 'No explanation in the source.',
    references: [`${record.fileName}, page ${c.page}`], status: c.answerChecked ? 'VERIFIED' : 'REVIEW_REQUIRED', source: 'import',
    validation: { structural: true, humanReviewed: c.answerChecked, flags: c.answerChecked ? [] : ['Imported: answer key not yet checked'] },
    createdAt: now, reviewedAt: c.answerChecked ? now : undefined, importId: record.id, sourceFile: record.fileName, page: c.page, extractionConfidence: c.confidence,
  };
}
