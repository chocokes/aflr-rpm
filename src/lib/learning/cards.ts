/** Smart Flashcards made from questions answered incorrectly. One card per question, however often it is missed. */
import { normalizeText } from '@/lib/utils';
import { isMistakeCard, newCard } from '@/lib/srs';
import type { ExamAttempt, Flashcard, Question } from '@/types';

export const mistakeCardId = (questionId: string) => `q-${questionId}`;

const keepLast = (list: string[], add: string | null) => (add && list[list.length - 1] !== add ? [...list.filter((x) => x !== add), add] : list).slice(-5);

/** A card about a question. `chosen` is the wrong choice's text, or null for one left blank or never answered. */
export function cardFromQuestion(q: Question, chosen: string | null, at: string): Flashcard {
  return newCard({
    id: mistakeCardId(q.id), front: q.stem, back: generatedBack(q), source: 'mistake',
    questionId: q.id, choices: q.choices, correctAnswer: q.choices[q.answer], explanation: q.explanation, concept: q.subtopic || undefined, subject: q.subject, topic: q.topic, difficulty: q.difficulty,
    wrongAnswers: chosen ? [chosen] : [], timesMissed: chosen ? 1 : 0, ...(chosen ? { lastMissedAt: at } : {}),
  }, new Date(at));
}

const generatedBack = (q: Pick<Question, 'choices' | 'answer' | 'explanation'>) => (q.explanation ? `${q.choices[q.answer]}\n\n${q.explanation}` : q.choices[q.answer]);

/**
 * Brings a card in step with its question: fills in what cards made before Smart Flashcards did not
 * store, and takes over corrections made to the question bank. The review schedule and the
 * examinee's note stay; text they had written on the card themselves becomes their note.
 */
export function withQuestion(card: Flashcard, q: Question): Flashcard {
  const correct = q.choices[q.answer];
  const own = !card.questionId && card.back !== generatedBack(q) ? card.back : undefined;
  return {
    ...card, source: 'mistake', questionId: q.id, front: q.stem, back: generatedBack(q), choices: q.choices, correctAnswer: correct, explanation: q.explanation,
    concept: q.subtopic || undefined, difficulty: q.difficulty, subject: q.subject, topic: q.topic, note: card.note ?? own,
    wrongAnswers: (card.wrongAnswers ?? []).filter((w) => w !== correct),
  };
}

/** The same card after the question was missed again: due now, with its review history kept. */
export function missedAgain(card: Flashcard, q: Question, chosen: string, at: string): Flashcard {
  return {
    ...withQuestion(card, q), wrongAnswers: keepLast(card.wrongAnswers ?? [], chosen), timesMissed: (card.timesMissed ?? 0) + 1, lastMissedAt: at,
    due: card.due < at ? card.due : at, interval: 0, reps: 0, lapses: card.lapses + (card.reps > 0 ? 1 : 0),
  };
}

/**
 * The cards to save after an exam: one for each question answered incorrectly. Blank answers are not
 * mistakes. The same question again, or the same wording under another id (an imported copy),
 * updates the card that exists instead of adding another.
 */
export function cardsFromExam(attempt: Pick<ExamAttempt, 'questionIds' | 'answers'>, questions: Map<string, Question>, existing: Flashcard[], at: string): { cards: Flashcard[]; added: number; updated: number } {
  const byId = new Map(existing.map((c) => [c.id, c]));
  const byText = new Map(existing.filter(isMistakeCard).map((c) => [normalizeText(c.front), c]));
  const out = new Map<string, Flashcard>();
  let added = 0;
  attempt.questionIds.forEach((id, i) => {
    const q = questions.get(id);
    const a = attempt.answers[i];
    if (!q || a == null || a === q.answer) return;
    const text = normalizeText(q.stem);
    const have = byId.get(mistakeCardId(id)) ?? byText.get(text);
    const card = have ? missedAgain(have, q, q.choices[a], at) : cardFromQuestion(q, q.choices[a], at);
    if (!have) added++;
    byId.set(card.id, card);
    byText.set(text, card);
    out.set(card.id, card);
  });
  return { cards: [...out.values()], added, updated: out.size - added };
}

/** Other cards on the same concept first, then the same topic; those still being learned first. */
export function relatedCards(card: Flashcard, all: Flashcard[], limit = 5): Flashcard[] {
  const rank = (c: Flashcard) => (card.concept && c.concept === card.concept ? 0 : 1);
  return all
    .filter((c) => c.id !== card.id && c.subject === card.subject && !!c.topic && c.topic === card.topic)
    .sort((a, b) => rank(a) - rank(b) || (b.timesMissed ?? 0) - (a.timesMissed ?? 0) || a.due.localeCompare(b.due))
    .slice(0, limit);
}

export type CardStatus = 'new' | 'learning' | 'learned';
export const cardStatus = (c: Flashcard): CardStatus => (!c.lastReviewedAt ? 'new' : c.reps >= 2 ? 'learned' : 'learning');
/** Missed two or more times, in exams or in reviews. */
export const isRepeatedMistake = (c: Flashcard) => (c.timesMissed ?? 0) + c.lapses >= 2;
