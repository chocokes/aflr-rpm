#!/usr/bin/env node
// Compiles content/ into public/data/*.json and writes the question-bank QC report.
//   node scripts/build-content.mjs            -> compile (fails on hard QC errors)
//   node scripts/build-content.mjs --report   -> compile + print the QC summary
//   AFLR_STRICT_COUNT=1                        -> also fail unless exactly 1,500 valid questions
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  contentHash, jaccard, lessonHash, loadLessonSources, loadQuestionSources, normalize, questionId, sha, shingles,
} from './lib/content-format.mjs';

const TAXONOMY = JSON.parse(readFileSync(new URL('./taxonomy.json', import.meta.url), 'utf8'));
const SUBJECTS = Object.keys(TAXONOMY);
const BANNED_OPTIONS = [/^all of the above$/, /^none of the above$/, /^both [a-d] and [a-d]$/, /^[a-d] and [a-d]( only)?$/, /^all of these$/, /^none of these$/];
const NEAR_DUP_FAIL = 0.72;
const NEAR_DUP_FLAG = 0.5;
const TOTAL_TARGET = 1500;

const args = new Set(process.argv.slice(2));
const hardErrors = [];
const warnings = [];

/* ---------------- Lessons ---------------- */
const lessonReviewPath = 'content/validation/lesson-review.json';
const lessonReview = existsSync(lessonReviewPath) ? JSON.parse(readFileSync(lessonReviewPath, 'utf8')) : {};
// Author's notes on disputed keys: shown to human reviewers in the report, never used to change a status.
const keyNotesPath = 'content/validation/key-notes.json';
const keyNotes = existsSync(keyNotesPath) ? JSON.parse(readFileSync(keyNotesPath, 'utf8')) : {};
// Reference check of every answer key: which source (or calculation) supports it. Keyed by item id;
// an entry only counts while its contentHash still matches the item. See docs/QUESTION_BANK_AUDIT.md.
const evidencePath = 'content/validation/evidence.json';
const evidence = existsSync(evidencePath) ? JSON.parse(readFileSync(evidencePath, 'utf8')) : {};
const AUDIT_STATUSES = ['verified', 'unverified', 'academic-review', 'needs-revision', 'duplicate', 'outdated'];
const AUDIT_BASES = ['reference', 'official', 'computed'];
const correctionsPath = 'content/validation/corrections.json';
const correctedIds = new Set((existsSync(correctionsPath) ? JSON.parse(readFileSync(correctionsPath, 'utf8')) : []).map((c) => c.id));
const { lessons, errors: lessonErrors } = loadLessonSources();
hardErrors.push(...lessonErrors);
const lessonIds = new Set();
for (const l of lessons) {
  if (lessonIds.has(l.id)) hardErrors.push(`Duplicate lesson id ${l.id}`);
  lessonIds.add(l.id);
  if (!SUBJECTS.includes(l.subject)) hardErrors.push(`Lesson ${l.id}: unknown subject ${l.subject}`);
  for (const t of l.topics) if (!TAXONOMY[l.subject]?.topics[t]) hardErrors.push(`Lesson ${l.id}: unknown topic "${t}"`);
  if (!l.title || !l.summary || !l.sections.length) hardErrors.push(`Lesson ${l.id}: missing title/summary/sections`);
  // Lesson status mirrors the question pipeline. VERIFIED is reserved for human
  // expert review recorded in the source file. AI_GENERATED means independent
  // models from other families reviewed this exact text and every flag they
  // raised was either fixed (changing the hash) or adjudicated in writing.
  if (!['REVIEW_REQUIRED', 'VERIFIED'].includes(l.status)) hardErrors.push(`Lesson ${l.id}: status must be REVIEW_REQUIRED or VERIFIED in source`);
  if (l.status === 'VERIFIED' && !l.reviewer) hardErrors.push(`Lesson ${l.id}: VERIFIED requires a reviewer: line`);
  l.contentHash = lessonHash(l);
  if (l.status !== 'VERIFIED') {
    const r = lessonReview[l.id];
    const fresh = r && r.hash === l.contentHash;
    const open = fresh ? Object.values(r.models ?? {}).flatMap((m) => m.flags ?? []).filter((f) => !r.adjudicated?.[f.id]) : [];
    const reviewedBy = fresh ? Object.keys(r.models ?? {}) : [];
    l.status = fresh && reviewedBy.length >= 2 && !open.length ? 'AI_GENERATED' : 'REVIEW_REQUIRED';
    l.review = { models: reviewedBy, openFlags: open.length, fresh: !!fresh };
    if (!fresh) warnings.push(`Lesson ${l.id}: no independent review for the current text`);
  }
}
lessons.sort((a, b) => SUBJECTS.indexOf(a.subject) - SUBJECTS.indexOf(b.subject) || a.order - b.order);

/* ---------------- Questions ---------------- */
const { items, errors: parseErrors, files } = loadQuestionSources();
hardErrors.push(...parseErrors);

const crossPath = 'content/validation/crosscheck.json';
const cross = existsSync(crossPath) ? JSON.parse(readFileSync(crossPath, 'utf8')) : {};
const reviewPath = 'content/validation/human-review.json';
const human = existsSync(reviewPath) ? JSON.parse(readFileSync(reviewPath, 'utf8')) : {};

const rejected = []; // { id, reason }
const structural = [];
for (const it of items) {
  const where = `${it.file}:${it.line}`;
  const problems = [];
  if (!SUBJECTS.includes(it.subject)) problems.push(`unknown subject "${it.subject}"`);
  else if (!TAXONOMY[it.subject].topics[it.topic]) problems.push(`unknown topic "${it.topic}" for ${it.subject}`);
  if (!it.difficulty) problems.push('missing difficulty');
  if (it.stem.length < 15) problems.push('stem too short');
  if (it.choices.length !== 4) problems.push(`expected 4 choices, found ${it.choices.length}`);
  if (it.answerIdx.length !== 1) problems.push(`expected exactly 1 correct answer, found ${it.answerIdx.length}`);
  // Signs and decimal points matter in numeric choices (+1.50 vs -1.50), so keep them here.
  const normChoices = it.choices.map((c) => c.toLowerCase().normalize('NFKD').replace(/[^a-z0-9+\-.\s]/g, ' ').replace(/\s+/g, ' ').trim());
  if (new Set(normChoices).size !== normChoices.length) problems.push('duplicate answer choices');
  if (normChoices.some((c) => !c)) problems.push('empty answer choice');
  if (normChoices.some((c) => BANNED_OPTIONS.some((re) => re.test(c)))) problems.push('uses an all/none/combination option (not allowed: choices are shuffled)');
  if (it.explanation.length < 25) problems.push('explanation missing or too short');
  if (!it.references.length) problems.push('missing reference metadata');
  if (/\b(which of the following is not|except)\b/i.test(it.stem) && !/\b(NOT|EXCEPT)\b/.test(it.stem)) problems.push('negative stem must capitalize NOT/EXCEPT');
  if (problems.length) hardErrors.push(`${where}: ${problems.join('; ')}`);
  structural.push({ it, ok: problems.length === 0 });
}

// Exact duplicates (normalized stem within a subject) and near-duplicates (stem+answer shingles).
const valid = structural.filter((s) => s.ok).map((s) => s.it);
const seen = new Map();
const unique = [];
for (const it of valid) {
  const id = questionId(it);
  it.id = id;
  if (seen.has(id)) {
    rejected.push({ id, reason: `exact duplicate of ${seen.get(id).file}:${seen.get(id).line}`, where: `${it.file}:${it.line}` });
    hardErrors.push(`${it.file}:${it.line}: exact duplicate stem of ${seen.get(id).file}:${seen.get(id).line}`);
    continue;
  }
  seen.set(id, it);
  unique.push(it);
}
const sh = unique.map((it) => shingles(`${it.stem} ${it.choices[it.answerIdx[0]]}`));
const nearPairs = [];
for (let i = 0; i < unique.length; i++) {
  for (let j = i + 1; j < unique.length; j++) {
    if (unique[i].subject !== unique[j].subject) continue;
    const s = jaccard(sh[i], sh[j]);
    if (s >= NEAR_DUP_FLAG) nearPairs.push({ a: unique[i], b: unique[j], s });
  }
}
for (const p of nearPairs) {
  const msg = `${p.b.file}:${p.b.line} ~ ${p.a.file}:${p.a.line} (similarity ${p.s.toFixed(2)})`;
  if (p.s >= NEAR_DUP_FAIL) hardErrors.push(`near-duplicate: ${msg}`);
  else warnings.push(`possible near-duplicate (review): ${msg}`);
}

/* ---------------- Choice ordering (balanced answer positions) ---------------- */
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const counters = Object.fromEntries(SUBJECTS.map((s) => [s, 0]));
const POSITIONS = [[0, 1, 2, 3], [2, 0, 3, 1], [1, 3, 0, 2], [3, 2, 1, 0]];

/** The reference-check result the app shows. Quotes stay in the repository; the app gets titles and links. */
function auditOf(id, hash) {
  const corrected = correctedIds.has(id) || undefined;
  const e = evidence[id];
  if (!e) return { status: 'unverified', corrected };
  if (e.contentHash !== hash) {
    warnings.push(`${id}: reference check is stale (item edited after it)`);
    return { status: 'unverified', note: 'The item was edited after its reference check.', corrected };
  }
  if (!AUDIT_STATUSES.includes(e.status)) hardErrors.push(`${id}: unknown audit status "${e.status}"`);
  if (e.status === 'verified') {
    if (!AUDIT_BASES.includes(e.basis)) hardErrors.push(`${id}: verified without a basis`);
    else if (e.basis === 'computed' ? !e.computation : !e.sources?.some((s) => s.title && s.url)) hardErrors.push(`${id}: verified without a source or calculation`);
  }
  return {
    status: e.status,
    basis: e.basis,
    sources: e.sources?.map(({ title, url }) => ({ title, url })),
    note: e.note ?? (e.computation ? `Calculation: ${e.computation}` : undefined),
    checkedAt: e.checkedAt,
    corrected,
  };
}

const now = new Date().toISOString();
const questions = unique.map((it) => {
  const k = counters[it.subject]++;
  const target = POSITIONS[Math.floor(k / 4) % 4][k % 4];
  const rand = seeded(parseInt(sha(it.id, 8), 16));
  const correct = it.choices[it.answerIdx[0]];
  const distractors = it.choices.filter((_, i) => i !== it.answerIdx[0]);
  for (let i = distractors.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [distractors[i], distractors[j]] = [distractors[j], distractors[i]]; }
  const choices = [...distractors];
  choices.splice(target, 0, correct);

  const hash = contentHash(it);
  const cc = cross[it.id];
  const flags = [...it.flags];
  let crossCheck;
  if (cc && cc.contentHash === hash && cc.agreement) {
    crossCheck = { models: cc.models, answers: cc.answers.map((t) => (t == null ? null : choices.findIndex((c) => normalize(c) === normalize(t)))), agreement: cc.agreement, checkedAt: cc.checkedAt };
  } else if (cc && cc.contentHash === hash) {
    flags.push('cross-check incomplete');
  } else if (cc) {
    flags.push('cross-check stale (item edited after check)');
  } else {
    flags.push('not yet cross-checked');
  }
  let hr = human[it.id];
  if (hr && hr.contentHash && hr.contentHash !== hash) {
    flags.push('human review stale (item edited after review)');
    hr = undefined;
  }
  let status;
  if (hr?.status) status = hr.status;
  else if (flags.length || !crossCheck || crossCheck.agreement !== 'full') status = 'REVIEW_REQUIRED';
  else status = 'AI_GENERATED';
  if (crossCheck && crossCheck.agreement !== 'full') flags.push(`cross-check ${crossCheck.agreement} agreement`);
  const audit = auditOf(it.id, hash);
  return {
    id: it.id,
    subject: it.subject,
    topic: it.topic,
    subtopic: it.subtopic,
    objective: it.objective,
    difficulty: it.difficulty,
    stem: it.stem,
    choices,
    answer: target,
    explanation: it.explanation,
    distractorRationale: it.distractorRationale || undefined,
    references: it.references,
    status,
    source: 'bank',
    validation: { structural: true, crossCheck, humanReviewed: !!hr, flags: flags.length ? flags : undefined, audit },
    createdAt: cc?.authoredAt ?? now,
    reviewedAt: hr?.reviewedAt ?? cc?.checkedAt,
    contentHash: hash,
  };
});

/* ---------------- Counts & report ---------------- */
const by = (arr, f) => arr.reduce((m, x) => ((m[f(x)] = (m[f(x)] ?? 0) + 1), m), {});
const bySubject = by(questions, (q) => q.subject);
const byStatus = by(questions, (q) => q.status);
const byDifficulty = by(questions, (q) => q.difficulty);
const byAnswerPos = by(questions, (q) => 'ABCD'[q.answer]);
const examReady = questions.filter((q) => q.status === 'AI_GENERATED' || q.status === 'VERIFIED');
const topicRows = [];
for (const s of SUBJECTS) {
  for (const [t, target] of Object.entries(TAXONOMY[s].topics)) {
    const n = questions.filter((q) => q.subject === s && q.topic === t).length;
    topicRows.push({ subject: s, topic: t, target, actual: n });
    if (n !== target) warnings.push(`topic count ${s} / ${t}: ${n} of ${target}`);
  }
}
for (const s of SUBJECTS) if ((bySubject[s] ?? 0) !== TAXONOMY[s].target) warnings.push(`subject count ${s}: ${bySubject[s] ?? 0} of ${TAXONOMY[s].target}`);

const report = {
  generatedAt: now,
  totalAuthored: items.length,
  totalValid: questions.length,
  target: TOTAL_TARGET,
  examReady: examReady.length,
  bySubject,
  byDifficulty,
  byStatus,
  answerPositions: byAnswerPos,
  exactDuplicatesRejected: rejected.length,
  structuralFailures: structural.filter((s) => !s.ok).length,
  nearDuplicatePairsFlagged: nearPairs.filter((p) => p.s < NEAR_DUP_FAIL).length,
  awaitingReview: questions.filter((q) => q.status === 'REVIEW_REQUIRED').length,
  humanVerified: questions.filter((q) => q.status === 'VERIFIED').length,
  crossCheck: {
    full: questions.filter((q) => q.validation.crossCheck?.agreement === 'full').length,
    partial: questions.filter((q) => q.validation.crossCheck?.agreement === 'partial').length,
    none: questions.filter((q) => q.validation.crossCheck?.agreement === 'none').length,
    missingOrStale: questions.filter((q) => !q.validation.crossCheck).length,
    models: [...new Set(Object.values(cross).flatMap((c) => c.models ?? []))],
  },
  audit: {
    byStatus: Object.fromEntries(AUDIT_STATUSES.map((s) => [s, questions.filter((q) => q.validation.audit.status === s).length])),
    byBasis: Object.fromEntries(AUDIT_BASES.map((b) => [b, questions.filter((q) => q.validation.audit.status === 'verified' && q.validation.audit.basis === b).length])),
    bySubject: Object.fromEntries(SUBJECTS.map((s) => [s, questions.filter((q) => q.subject === s && q.validation.audit.status === 'verified').length])),
    corrected: questions.filter((q) => q.validation.audit.corrected).length,
    mockEligible: Object.fromEntries(SUBJECTS.map((s) => [s, examReady.filter((q) => q.subject === s && (q.status === 'VERIFIED' || q.validation.audit.status === 'verified')).length])),
  },
  topics: topicRows,
  unresolved: questions.filter((q) => q.validation.flags?.length).map((q) => ({ id: q.id, subject: q.subject, topic: q.topic, flags: q.validation.flags, note: keyNotes[q.id] })),
  lessons: lessons.map((l) => {
    const r = lessonReview[l.id];
    const fresh = r && r.hash === l.contentHash;
    return {
      id: l.id, subject: l.subject, title: l.title, status: l.status, reviewer: l.reviewer || undefined,
      models: l.review?.models ?? [], openFlags: l.review?.openFlags ?? 0,
      adjudicated: fresh ? Object.keys(r.adjudicated ?? {}).length : 0,
    };
  }),
  warnings,
  sourceFiles: files.length,
};

// Version = content only (timestamps excluded) so rebuilding unchanged content doesn't force a re-seed.
const version = sha(JSON.stringify([questions.map(({ createdAt, reviewedAt, ...q }) => q), lessons]), 12);
mkdirSync('public/data', { recursive: true });
const questionsJson = JSON.stringify(questions);
const lessonsJson = JSON.stringify(lessons);
writeFileSync('public/data/questions.json', questionsJson);
writeFileSync('public/data/lessons.json', lessonsJson);
writeFileSync('public/data/qc-report.json', JSON.stringify(report, null, 1));
writeFileSync('public/data/manifest.json', JSON.stringify({
  version,
  generatedAt: now,
  questions: `/data/questions.json?v=${version}`,
  lessons: `/data/lessons.json?v=${version}`,
  counts: { questions: questions.length, lessons: lessons.length, bySubject },
  // Uncompressed sizes, so the first-launch screen can show real download progress.
  bytes: { questions: Buffer.byteLength(questionsJson), lessons: Buffer.byteLength(lessonsJson) },
}, null, 1));
writeFileSync('docs/QC_REPORT.md', renderMarkdown(report));

function renderMarkdown(r) {
  const row = (cells) => `| ${cells.join(' | ')} |`;
  const lines = [
    '# Content Quality-Control Report',
    '',
    `Generated: ${r.generatedAt} (regenerated by \`npm run qc\` on every build)`,
    '',
    '## Summary',
    '',
    row(['Metric', 'Value']), row(['---', '---']),
    row(['Questions authored', r.totalAuthored]),
    row(['Valid unique questions', `${r.totalValid} / ${r.target}`]),
    row(['Exam-ready (validated)', r.examReady]),
    row(['Human-verified (VERIFIED)', r.humanVerified]),
    row(['Awaiting human review (REVIEW_REQUIRED)', r.awaitingReview]),
    row(['Structural failures', r.structuralFailures]),
    row(['Exact duplicates rejected', r.exactDuplicatesRejected]),
    row(['Near-duplicate pairs flagged for review', r.nearDuplicatePairsFlagged]),
    row(['Independent cross-check: full agreement', r.crossCheck.full]),
    row(['Independent cross-check: partial agreement', r.crossCheck.partial]),
    row(['Independent cross-check: disagreement', r.crossCheck.none]),
    row(['Not cross-checked / stale', r.crossCheck.missingOrStale]),
    row(['Cross-check models', r.crossCheck.models.join(', ') || '—']),
    '',
    '## Reference check of the answer keys',
    '',
    'Each key was checked against an academic or official source, or recalculated. "Verified" means a source or a calculation supports the key; it is not a human expert review. "Unverified" means no reliable open source was found, not that the key is wrong. Method, sources and corrections: `docs/QUESTION_BANK_AUDIT.md`.',
    '',
    row(['Status', 'Questions']), row(['---', '---']),
    ...Object.entries(r.audit.byStatus).map(([s, n]) => row([s, n])),
    '',
    row(['Basis of verified keys', 'Questions']), row(['---', '---']),
    ...Object.entries(r.audit.byBasis).map(([s, n]) => row([s, n])),
    '',
    row(['Subject', 'Verified keys', 'Allowed in the mock board exam']), row(['---', '---', '---']),
    ...SUBJECTS.map((s) => row([TAXONOMY[s].name, r.audit.bySubject[s], r.audit.mockEligible[s]])),
    '',
    `Questions with a recorded correction: ${r.audit.corrected} (\`content/validation/corrections.json\`).`,
    '',
    '## Subject distribution',
    '',
    row(['Subject', 'Questions', 'Target']), row(['---', '---', '---']),
    ...SUBJECTS.map((s) => row([TAXONOMY[s].name, r.bySubject[s] ?? 0, TAXONOMY[s].target])),
    '',
    '## Difficulty distribution',
    '',
    row(['Difficulty', 'Questions']), row(['---', '---']),
    ...['easy', 'moderate', 'difficult'].map((d) => row([d, r.byDifficulty[d] ?? 0])),
    '',
    '## Correct-answer position balance',
    '',
    row(['Position', 'Count']), row(['---', '---']),
    ...['A', 'B', 'C', 'D'].map((p) => row([p, r.answerPositions[p] ?? 0])),
    '',
    '## Topic coverage',
    '',
    row(['Subject', 'Topic', 'Actual', 'Target']), row(['---', '---', '---', '---']),
    ...r.topics.map((t) => row([TAXONOMY[t.subject].name, t.topic, t.actual, t.target])),
    '',
    '## Validation method',
    '',
    '1. **Structural validation**: exactly four distinct options, exactly one key, non-trivial stem and explanation, reference metadata, no "all/none of the above" options, capitalised NOT/EXCEPT in negative stems.',
    '2. **Duplicate detection**: exact duplicates by normalised stem; near-duplicates by Jaccard similarity of word 3-gram shingles of stem + key (≥ 0.72 fails the build; 0.50–0.72 is listed for review).',
    '3. **Independent answer-key cross-check**: each item is answered *blind* (no key, no explanation) by independent models from different families than the author. Only items whose key every checker matches are marked exam-ready. The authoring model never verifies its own key.',
    '4. **Reference check**: each key is compared with an open textbook, a journal abstract, an official document or a calculation; the source is recorded in `content/validation/evidence.json`. The mock board exam uses only items that passed steps 1–4.',
    '5. **Human review**: the in-app Content Review tool lets a qualified reviewer mark items VERIFIED or REJECTED; decisions can be exported to `content/validation/human-review.json`.',
    '',
    '> Items are original and AI-authored. None has been reviewed by a licensed psychometrician or psychologist unless marked VERIFIED. Treat AI-authored items as practice material, not official PRC content.',
    '',
    '## Unresolved items',
    '',
    'These items stay out of exams until a qualified human marks them VERIFIED in Content Review. The author\'s notes say why the key was kept; they are not a verification.',
    '',
    r.unresolved.length ? r.unresolved.map((u) => `- \`${u.id}\` (${u.subject} / ${u.topic}): ${u.flags.join('; ')}${u.note ? `\n  - Author's note: ${u.note}` : ''}`).join('\n') : 'None.',
    '',
    '## Lessons',
    '',
    'Each lesson is fact-checked by independent models from other families than the author. A lesson is shown as AI-checked (AI_GENERATED) only when at least two reviewers have checked its current text and every flag they raised has been fixed or adjudicated with a cited source. Only a named human reviewer can make a lesson VERIFIED.',
    '',
    row(['Status', 'Lessons']), row(['---', '---']),
    ...['VERIFIED', 'AI_GENERATED', 'REVIEW_REQUIRED'].map((s) => row([s, r.lessons.filter((l) => l.status === s).length])),
    '',
    row(['Lesson', 'Title', 'Status', 'Reviewer models', 'Open flags', 'Adjudicated flags']), row(['---', '---', '---', '---', '---', '---']),
    ...r.lessons.map((l) => row([l.id, l.title, l.status + (l.reviewer ? ` (${l.reviewer})` : ''), l.models.join(', ') || '—', l.openFlags, l.adjudicated])),
    '',
    '## Warnings',
    '',
    r.warnings.length ? r.warnings.map((w) => `- ${w}`).join('\n') : 'None.',
    '',
  ];
  return lines.join('\n');
}

const summary = `Content ${version}: ${questions.length} valid questions (${examReady.length} exam-ready), ${lessons.length} lessons. ` +
  `Subjects ${JSON.stringify(bySubject)}. Hard errors: ${hardErrors.length}. Warnings: ${warnings.length}.`;
console.log(summary);
if (args.has('--report')) {
  console.log(JSON.stringify({ byDifficulty, byStatus, answerPositions: byAnswerPos, crossCheck: report.crossCheck }, null, 1));
  warnings.slice(0, 80).forEach((w) => console.log('WARN', w));
}
if (hardErrors.length) {
  hardErrors.slice(0, 100).forEach((e) => console.error('ERROR', e));
  process.exit(1);
}
// Strict mode checks the size of the bank, not how many items have passed the
// cross-check: REVIEW_REQUIRED items are legitimately part of the bank and must
// never be forced to exam-ready just to satisfy a count.
if (process.env.AFLR_STRICT_COUNT === '1' && questions.length !== TOTAL_TARGET) {
  console.error(`ERROR expected exactly ${TOTAL_TARGET} valid questions, have ${questions.length}`);
  process.exit(1);
}
