import type { Difficulty, Lesson, SubjectId } from '@/types';
import { SUBJECTS } from '@/data/subjects';

/**
 * Finds multiple-choice questions in extracted reviewer text. Pure function (unit-tested).
 * Recognises: numbered stems ("12." "12)" "Q12:"), lettered choices on separate lines or on one
 * line, "Answer: B" lines, choices marked with * or "(correct)", "Explanation:" blocks and
 * answer-key sections ("Answer Key", "Answers", "Susi sa Pagwawasto"). Every candidate gets a
 * confidence score and human-readable flags so the examinee can correct it before saving.
 */

export interface Candidate {
  key: string;
  number?: number;
  page: number;
  stem: string;
  choices: string[];
  answer: number | null;
  answerSource?: 'inline' | 'marked' | 'key';
  explanation: string;
  subject: SubjectId | null;
  topic: string | null;
  difficulty: Difficulty;
  confidence: number;
  flags: string[];
  fromOcr: boolean;
}
export interface PageText { page: number; text: string; ocr: boolean; ocrConfidence?: number }

const RE_STEM = /^\s*(?:Q(?:uestion)?\s*|No\.\s*|#\s*)?(\d{1,4})\s*[.)\]:]\s*(\S.*)$/i;
const RE_STEM_DASH = /^\s*(\d{1,4})\s+-\s+(\S.*)$/;
const RE_CHOICE = /^\s*[([]?([A-Ea-e])\s*[.)\]]\s*(\S.*)$/;
const RE_INLINE_CHOICE = /(?:^|\s)[([]?([A-Ea-e])[.)\]]\s+/g;
const RE_ANSWER = /^\s*(?:correct\s+answer|answer|ans|sagot|tamang\s+sagot|key)\s*(?:is)?\s*[:.\-–=]\s*\(?([A-Ea-e])\b\)?\s*[.)\-–:]?\s*(.*)$/i;
const RE_EXPLAIN = /^\s*(?:explanation|rationale|paliwanag|reason|why)\s*[:.\-–]\s*(.*)$/i;
const RE_KEY_HEADER = /^\s*(?:answer\s*key|answers?(?:\s+and\s+(?:explanations?|rationales?))?|key\s+to\s+corrections?|susi\s+sa\s+pagwawasto|mga\s+sagot)\s*:?\s*$/i;
const RE_KEY_ENTRY = /(\d{1,4})\s*[.)\-:=]?\s*\(?([A-Ea-e])\)?(?=[\s,;.)]|$)/g;
const RE_MARK = /^\s*\*+\s*|\s*\*+\s*$|\s*\((?:correct|tama)\)\s*$|\s*✓\s*$/i;

export const letterIndex = (l: string) => l.toUpperCase().charCodeAt(0) - 65;

function splitInlineChoices(line: string): { letter: string; text: string }[] | null {
  const marks = [...line.matchAll(RE_INLINE_CHOICE)];
  if (marks.length < 3) return null;
  const letters = marks.map((m) => m[1].toUpperCase());
  if (letters[0] !== 'A' || letters.some((l, i) => l.charCodeAt(0) !== 65 + i)) return null;
  return marks.map((m, i) => {
    const start = m.index! + m[0].length;
    const end = i + 1 < marks.length ? marks[i + 1].index! : line.length;
    return { letter: letters[i], text: line.slice(start, end).trim() };
  });
}

/** Parses "1. B  2. C  3) a" style answer-key lines. */
export function parseKeyLine(line: string): [number, number][] {
  return [...line.matchAll(RE_KEY_ENTRY)].map((m) => [Number(m[1]), letterIndex(m[2])] as [number, number]);
}

interface Draft { number?: number; page: number; stem: string; choices: { letter: string; text: string }[]; answer: number | null; answerSource?: Candidate['answerSource']; explanation: string; mode: 'stem' | 'choices' | 'explanation'; fromOcr: boolean; ocrConf: number; restarted: boolean }

export function extractCandidates(pages: PageText[], hints: TopicHint[] = defaultTopicHints()): Candidate[] {
  const drafts: Draft[] = [];
  const key = new Map<number, { answer: number; explanation?: string }>();
  let cur: Draft | null = null;
  let inKey = false;
  let lastKeyNum: number | null = null;

  const push = () => { if (cur) drafts.push(cur); cur = null; };

  for (const pg of pages) {
    const lines = pg.text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    for (const line of lines) {
      if (RE_KEY_HEADER.test(line)) { push(); inKey = true; continue; }
      if (inKey) {
        const entries = parseKeyLine(line);
        // A key line is mostly "n letter" pairs; anything else is the explanation of the last entry.
        if (entries.length && entries.length * 6 >= line.replace(/\s/g, '').length - 2) {
          for (const [n, a] of entries) { key.set(n, { answer: a }); lastKeyNum = n; }
          continue;
        }
        const single = line.match(/^\s*(\d{1,4})\s*[.)\-:]\s*\(?([A-Ea-e])\)?\s*[.)\-–:]?\s+(.{3,})$/);
        if (single) { key.set(Number(single[1]), { answer: letterIndex(single[2]), explanation: single[3].trim() }); lastKeyNum = Number(single[1]); continue; }
        if (lastKeyNum != null && !RE_STEM.test(line)) {
          const k = key.get(lastKeyNum)!;
          k.explanation = `${k.explanation ? k.explanation + ' ' : ''}${line.replace(RE_EXPLAIN, '$1')}`.trim();
          continue;
        }
        inKey = false; // the key ended; fall through to normal parsing
      }

      const ans = line.match(RE_ANSWER);
      if (ans && cur) { cur.answer = letterIndex(ans[1]); cur.answerSource = 'inline'; if (ans[2]?.trim()) { cur.explanation = ans[2].trim(); cur.mode = 'explanation'; } continue; }
      const exp = line.match(RE_EXPLAIN);
      if (exp && cur) { cur.explanation = exp[1].trim(); cur.mode = 'explanation'; continue; }

      const inline = splitInlineChoices(line);
      const choice = !inline ? line.match(RE_CHOICE) : null;
      const stem = !inline && !choice ? (line.match(RE_STEM) ?? line.match(RE_STEM_DASH)) : null;

      if (stem) {
        push();
        cur = { number: Number(stem[1]), page: pg.page, stem: stem[2], choices: [], answer: null, explanation: '', mode: 'stem', fromOcr: pg.ocr, ocrConf: pg.ocrConfidence ?? 1, restarted: false };
        const tail = splitInlineChoices(stem[2]);
        if (tail) { cur.stem = stem[2].slice(0, stem[2].search(/[([]?A[.)\]]\s+/)).trim(); cur.choices.push(...tail); cur.mode = 'choices'; }
        continue;
      }
      if (inline && cur) {
        if (cur.choices.length) cur.restarted = true;
        cur.choices.push(...inline); cur.mode = 'choices';
        continue;
      }
      if (choice && cur) {
        const letter = choice[1].toUpperCase();
        if (letter === 'A' && cur.choices.length) cur.restarted = true;
        cur.choices.push({ letter, text: choice[2] });
        cur.mode = 'choices';
        continue;
      }
      if (cur) {
        if (cur.mode === 'explanation') cur.explanation += ' ' + line;
        else if (cur.mode === 'choices' && cur.choices.length) cur.choices[cur.choices.length - 1].text += ' ' + line;
        else cur.stem += ' ' + line;
      }
    }
  }
  push();

  return drafts.map((d, i) => finalize(d, key, hints, i)).filter((c): c is Candidate => !!c);
}

function finalize(d: Draft, key: Map<number, { answer: number; explanation?: string }>, hints: TopicHint[], i: number): Candidate | null {
  const flags: string[] = [];
  let confidence = 1;
  // Marked correct choice ("* text", "text (correct)")
  let answer = d.answer;
  let answerSource = d.answerSource;
  const choices = d.choices.map((c, idx) => {
    if (RE_MARK.test(c.text) && /\*|correct|tama|✓/i.test(c.text)) {
      if (answer == null) { answer = idx; answerSource = 'marked'; }
      return c.text.replace(RE_MARK, '').trim();
    }
    return c.text.trim();
  });
  if (answer == null && d.number != null && key.has(d.number)) { answer = key.get(d.number)!.answer; answerSource = 'key'; }
  let explanation = d.explanation.trim() || (d.number != null ? key.get(d.number)?.explanation ?? '' : '');
  const stem = d.stem.trim();

  if (choices.length < 2) {
    if (!/\?\s*$|_{3,}/.test(stem)) return null; // not a multiple-choice question
    flags.push('No answer choices were found — add them before saving.');
    confidence -= 0.5;
  } else if (choices.length < 4) { flags.push(`Only ${choices.length} choices were found.`); confidence -= 0.15; }
  else if (choices.length > 4) { flags.push(`${choices.length} choices found; the board exam uses four.`); confidence -= 0.05; }

  const letters = d.choices.map((c) => c.letter);
  if (letters.some((l, k) => l.charCodeAt(0) !== 65 + k)) { flags.push('Choice letters are out of order — a choice may be missing or merged.'); confidence -= 0.15; }
  if (d.restarted) { flags.push('Two sets of choices found — this may be two questions merged.'); confidence -= 0.25; }
  if (new Set(choices.map((c) => c.toLowerCase())).size < choices.length) { flags.push('Some choices are identical.'); confidence -= 0.2; }
  if (answer == null) { flags.push('No answer found — choose the correct answer.'); confidence -= 0.35; }
  else if (answer >= choices.length) { flags.push('The answer letter does not match any choice.'); confidence -= 0.3; answer = null; }
  if (stem.length < 12) { flags.push('The question text is very short — it may be cut off.'); confidence -= 0.2; }
  if (!explanation) explanation = '';
  if (d.fromOcr) { flags.push(`Read with OCR (${Math.round(d.ocrConf * 100)}% confidence) — check spelling.`); confidence *= 0.6 + 0.4 * d.ocrConf; }

  const cls = classify(`${stem} ${choices.join(' ')}`, hints);
  if (!cls.subject) { flags.push('Subject could not be detected.'); confidence -= 0.05; }

  return {
    key: `c${i}`,
    number: d.number,
    page: d.page,
    stem,
    choices,
    answer,
    answerSource,
    explanation,
    subject: cls.subject,
    topic: cls.topic,
    difficulty: 'moderate',
    confidence: Math.max(0, Math.min(1, Math.round(confidence * 100) / 100)),
    flags,
    fromOcr: d.fromOcr,
  };
}

/* ---------------- Subject / topic detection ---------------- */

export interface TopicHint { subject: SubjectId; topic: string; keywords: string[] }

const STOP = new Set('the of and a an to in for on with by is are was be as at or from that this which what who whose its their his her it not most best following'.split(' '));
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9ñ\s-]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));

const EXTRA: Partial<Record<SubjectId, string[]>> = {
  developmental: ['piaget', 'erikson', 'vygotsky', 'kohlberg', 'freud', 'attachment', 'infant', 'adolescent', 'prenatal', 'toddler', 'aging', 'puberty', 'bowlby', 'ainsworth'],
  abnormal: ['disorder', 'dsm', 'schizophrenia', 'depressive', 'bipolar', 'anxiety', 'phobia', 'personality', 'delusion', 'hallucination', 'diagnosis', 'symptoms', 'ptsd', 'adhd', 'autism'],
  industrial: ['employee', 'job', 'organization', 'organizational', 'leadership', 'motivation', 'performance', 'appraisal', 'selection', 'training', 'workplace', 'herzberg', 'maslow', 'supervisor'],
  assessment: ['test', 'reliability', 'validity', 'norm', 'score', 'item', 'mmpi', 'wais', 'rorschach', 'percentile', 'standard', 'deviation', 'psychometric', 'scale', 'raw', 'correlation', 'stanine'],
};

export function defaultTopicHints(lessons: Lesson[] = []): TopicHint[] {
  const hints: TopicHint[] = [];
  for (const s of SUBJECTS) {
    for (const t of s.topics) {
      const kw = new Set(words(t.name));
      for (const l of lessons.filter((l) => l.subject === s.id && l.topics.includes(t.name))) {
        for (const k of l.keyTerms) words(k.term).forEach((w) => kw.add(w));
        for (const th of l.theorists) words(th.name).forEach((w) => kw.add(w));
      }
      hints.push({ subject: s.id, topic: t.name, keywords: [...kw] });
    }
  }
  return hints;
}

export function classify(text: string, hints: TopicHint[]): { subject: SubjectId | null; topic: string | null } {
  const ws = new Set(words(text));
  const subjScore = new Map<SubjectId, number>();
  let best: { h: TopicHint; s: number } | null = null;
  for (const h of hints) {
    const s = h.keywords.reduce((n, k) => n + (ws.has(k) ? 1 : 0), 0);
    if (s > 0) subjScore.set(h.subject, (subjScore.get(h.subject) ?? 0) + s);
    if (s > 0 && (!best || s > best.s)) best = { h, s };
  }
  for (const [subj, kws] of Object.entries(EXTRA) as [SubjectId, string[]][]) {
    const s = kws.reduce((n, k) => n + (ws.has(k) ? 1.5 : 0), 0);
    if (s) subjScore.set(subj, (subjScore.get(subj) ?? 0) + s);
  }
  const subject = [...subjScore.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const topic = best && best.h.subject === subject ? best.h.topic : null;
  return { subject, topic };
}

/* ---------------- Similarity (duplicate detection) ---------------- */

export function shingles(s: string, n = 3): Set<string> {
  const w = s.toLowerCase().replace(/[^a-z0-9ñ\s]/g, ' ').split(/\s+/).filter(Boolean);
  const out = new Set<string>();
  if (w.length < n) { out.add(w.join(' ')); return out; }
  for (let i = 0; i <= w.length - n; i++) out.add(w.slice(i, i + n).join(' '));
  return out;
}
export function jaccard(a: Set<string>, b: Set<string>): number {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter || 1);
}
