// Parsers for the human-authored content formats in content/questions and content/lessons.
// Shared by build-content.mjs (bank compilation + QC) and crosscheck.mjs (independent validation).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const SUBJECT_PREFIX = { developmental: 'DEV', abnormal: 'ABN', industrial: 'IOP', assessment: 'PAS' };
const DIFF = { E: 'easy', M: 'moderate', D: 'difficult' };

export function normalize(s) {
  return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function sha(s, len = 64) {
  return createHash('sha256').update(s).digest('hex').slice(0, len);
}

/**
 * Question file format:
 *   # SUBJECT: assessment
 *   # TOPIC: Reliability
 *   # REF: topic reading for the following items (several REF lines in a row form one list)
 *   ::E | Subtopic | Learning objective          (E/M/D difficulty)
 *   ^ DEV-0123456789                             (optional: keeps the original id after the stem was corrected)
 *   Stem (one or more lines)
 *   - distractor
 *   + correct answer
 *   = explanation
 *   ~ distractor rationale (optional)
 *   @ additional reference (optional, repeatable)
 */
export function parseQuestionFile(text, file) {
  const items = [];
  const errors = [];
  let subject = null, topic = null, refs = [], refOpen = false;
  let cur = null;
  const lines = text.split(/\r?\n/);
  const flush = () => {
    if (cur) items.push(cur);
    cur = null;
  };
  lines.forEach((raw, i) => {
    const line = raw.trimEnd();
    const loc = `${file}:${i + 1}`;
    if (!line.trim()) return;
    let m;
    if ((m = line.match(/^#\s*SUBJECT:\s*(\w+)/))) { flush(); subject = m[1].trim(); return; }
    if ((m = line.match(/^#\s*TOPIC:\s*(.+)$/))) { flush(); topic = m[1].trim(); return; }
    if ((m = line.match(/^#\s*REF:\s*(.+)$/))) {
      flush();
      // Consecutive REF lines belong together; a REF line after items starts a new list.
      if (!refOpen) refs = [];
      refOpen = true;
      refs.push(m[1].trim());
      return;
    }
    if (line.startsWith('#')) return; // comment
    if ((m = line.match(/^::\s*([EMD])\s*\|\s*([^|]+)\|\s*(.+)$/))) {
      flush();
      refOpen = false;
      cur = { file, line: i + 1, subject, topic, difficulty: DIFF[m[1]], subtopic: m[2].trim(), objective: m[3].trim(), stemLines: [], choices: [], answerIdx: [], explanation: '', distractorRationale: '', references: [...refs], flags: [] };
      return;
    }
    if (!cur) { errors.push(`${loc}: text outside of an item: "${line.slice(0, 60)}"`); return; }
    if ((m = line.match(/^\^\s*([A-Z]{3}-[0-9a-f]{10})$/))) { cur.pinnedId = m[1]; return; }
    if (/^[+-] /.test(line)) {
      if (line[0] === '+') cur.answerIdx.push(cur.choices.length);
      cur.choices.push(line.slice(2).trim());
      return;
    }
    if (line.startsWith('= ')) { cur.explanation += (cur.explanation ? ' ' : '') + line.slice(2).trim(); return; }
    if (line.startsWith('~ ')) { cur.distractorRationale += (cur.distractorRationale ? ' ' : '') + line.slice(2).trim(); return; }
    if (line.startsWith('@ ')) { cur.references.push(line.slice(2).trim()); return; }
    if (line.startsWith('! ')) { cur.flags.push(line.slice(2).trim()); return; }
    if (cur.choices.length || cur.explanation) { errors.push(`${loc}: unexpected stem text after choices: "${line.slice(0, 60)}"`); return; }
    cur.stemLines.push(line.trim());
  });
  flush();
  for (const it of items) {
    it.stem = it.stemLines.join(' ').replace(/\s+/g, ' ').trim();
    delete it.stemLines;
  }
  return { items, errors };
}

export function loadQuestionSources(dir = 'content/questions') {
  const files = readdirSync(dir).filter((f) => f.endsWith('.txt')).sort();
  const all = [];
  const errors = [];
  for (const f of files) {
    const { items, errors: e } = parseQuestionFile(readFileSync(join(dir, f), 'utf8'), f);
    all.push(...items);
    errors.push(...e);
  }
  return { items: all, errors, files };
}

/** Stable id from subject + normalized stem, or the pinned id of an item whose stem was corrected later. */
export function questionId(item) {
  if (item.pinnedId) return item.pinnedId;
  return `${SUBJECT_PREFIX[item.subject] ?? 'UNK'}-${sha(`${item.subject}|${normalize(item.stem)}`, 10)}`;
}

/** Hash of everything that affects the answer key; a changed item invalidates its cross-check. */
export function contentHash(item) {
  return sha(JSON.stringify([item.stem, item.choices.map((c) => c.trim()), item.answerIdx]), 16);
}

/**
 * Lesson file format:
 *   === LESSON dev-01
 *   subject: developmental
 *   order: 1
 *   title: ...
 *   topics: Topic A; Topic B
 *   summary: ...
 *   references: Ref 1; Ref 2
 *   status: VERIFIED        (optional; only after human expert review, and only with reviewer:)
 *   reviewer: Name, credentials
 *   ## Section heading
 *   markdown-ish body (paragraphs, "- " bullets, "1. " lists, **bold**)
 *   ### TERMS        -> "- Term :: definition"
 *   ### THEORISTS    -> "- Name :: contribution"
 *   ### EXAMPLES     -> "- example"
 */
export function parseLessonFile(text, file) {
  const lessons = [];
  const errors = [];
  let cur = null;
  let mode = 'header';
  let section = null;
  const flushSection = () => {
    if (cur && section) { section.body = section.body.trim(); cur.sections.push(section); }
    section = null;
  };
  const flush = () => {
    flushSection();
    if (cur) lessons.push(cur);
    cur = null;
  };
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/\s+$/, '');
    let m;
    if ((m = line.match(/^===\s*LESSON\s+(\S+)/))) {
      flush();
      cur = { id: m[1], subject: '', order: 0, title: '', summary: '', topics: [], sections: [], keyTerms: [], theorists: [], examples: [], references: [], readingMinutes: 0, status: 'REVIEW_REQUIRED', reviewer: '' };
      mode = 'header';
      return;
    }
    if (!cur) { if (line.trim()) errors.push(`${file}:${i + 1}: text outside lesson`); return; }
    if (mode === 'header' && (m = line.match(/^(subject|order|title|topics|summary|references|status|reviewer):\s*(.*)$/))) {
      const [, k, v] = m;
      if (k === 'order') cur.order = Number(v);
      else if (k === 'topics' || k === 'references') cur[k] = v.split(';').map((s) => s.trim()).filter(Boolean);
      else cur[k] = v.trim();
      return;
    }
    if ((m = line.match(/^###\s*(TERMS|THEORISTS|EXAMPLES)\s*$/))) { flushSection(); mode = m[1]; return; }
    if ((m = line.match(/^##\s+(.+)$/))) { flushSection(); mode = 'section'; section = { heading: m[1].trim(), body: '' }; return; }
    if (mode === 'TERMS' || mode === 'THEORISTS') {
      if (!line.trim()) return;
      const mm = line.match(/^-\s*(.+?)\s*::\s*(.+)$/);
      if (!mm) { errors.push(`${file}:${i + 1}: bad ${mode} line`); return; }
      if (mode === 'TERMS') cur.keyTerms.push({ term: mm[1], definition: mm[2] });
      else cur.theorists.push({ name: mm[1], contribution: mm[2] });
      return;
    }
    if (mode === 'EXAMPLES') {
      if (!line.trim()) return;
      cur.examples.push(line.replace(/^-\s*/, '').trim());
      return;
    }
    if (mode === 'section' && section) { section.body += line + '\n'; return; }
    if (line.trim()) errors.push(`${file}:${i + 1}: unexpected line in ${mode}`);
  });
  flush();
  for (const l of lessons) {
    const words = [l.summary, ...l.sections.map((s) => s.body), ...l.keyTerms.map((t) => t.definition)].join(' ').split(/\s+/).length;
    l.readingMinutes = Math.max(3, Math.round(words / 200));
  }
  return { lessons, errors };
}

export function loadLessonSources(dir = 'content/lessons') {
  const files = readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
  const lessons = [];
  const errors = [];
  for (const f of files) {
    const r = parseLessonFile(readFileSync(join(dir, f), 'utf8'), f);
    lessons.push(...r.lessons);
    errors.push(...r.errors);
  }
  return { lessons, errors };
}

/** Hash of everything a reader sees in a lesson; any edit invalidates its review. */
export function lessonHash(l) {
  return sha(JSON.stringify([l.title, l.summary, l.topics, l.sections, l.keyTerms, l.theorists, l.examples, l.references]), 16);
}

/** Word 3-gram shingles for near-duplicate detection. */
export function shingles(text, n = 3) {
  const w = normalize(text).split(' ').filter(Boolean);
  const out = new Set();
  if (w.length < n) { out.add(w.join(' ')); return out; }
  for (let i = 0; i <= w.length - n; i++) out.add(w.slice(i, i + n).join(' '));
  return out;
}

export function jaccard(a, b) {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  const union = a.size + b.size - inter;
  return union ? inter / union : 0;
}
