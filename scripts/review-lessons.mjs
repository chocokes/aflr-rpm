#!/usr/bin/env node
/**
 * Independent factual review of the lessons.
 *
 * Lessons are written with Claude's help, so Claude must not be the one to vouch for them.
 * Each lesson is sent to independent models from other vendors (via Groq), which list any
 * statement they believe is factually wrong or seriously misleading. Results go to
 * content/validation/lesson-review.json, keyed by lesson id and tied to the lesson's content
 * hash, so any edit to the lesson invalidates its review.
 *
 * A flag is resolved in one of two ways:
 *   1. the lesson text is corrected (the hash changes and the lesson is reviewed again), or
 *   2. a written adjudication is recorded with --adjudicate, giving the source that shows
 *      the flag is mistaken. Adjudications are visible in the review file for audit.
 * build-content marks a lesson AI_GENERATED only when at least two reviewers saw the current
 * text and no flag is open. VERIFIED still requires a named human expert in the source file.
 *
 * Usage:
 *   GROQ_API_KEY=... node scripts/review-lessons.mjs [--lesson dev-01] [--force] [--models a,b]
 *   node scripts/review-lessons.mjs --flags                 # list open flags
 *   node scripts/review-lessons.mjs --adjudicate <lessonId> <flagId> "<reason with source>"
 * With an egress proxy, run with NODE_USE_ENV_PROXY=1.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { lessonHash, loadLessonSources, sha } from './lib/content-format.mjs';
import { groqJson } from './lib/groq.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const OUT = 'content/validation/lesson-review.json';
const MODELS = opt('models', 'openai/gpt-oss-120b,qwen/qwen3.8-27b').split(',').map((s) => s.trim()).filter(Boolean);
const ONLY = opt('lesson', null);
const FORCE = args.includes('--force');

mkdirSync('content/validation', { recursive: true });
const review = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
function save() {
  const sorted = Object.fromEntries(Object.entries(review).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(OUT + '.tmp', JSON.stringify(sorted, null, 1) + '\n');
  renameSync(OUT + '.tmp', OUT);
}

const { lessons, errors } = loadLessonSources();
if (errors.length) { console.error(`Fix lesson parse errors first (${errors.length}). Run npm run content.`); process.exit(1); }

function openFlags(id) {
  const r = review[id];
  if (!r) return [];
  return Object.entries(r.models ?? {}).flatMap(([model, m]) => (m.flags ?? []).filter((f) => !r.adjudicated?.[f.id]).map((f) => ({ ...f, model })));
}

/* ---------- --flags: list open flags ---------- */
if (args.includes('--flags')) {
  let n = 0;
  for (const l of lessons) {
    const r = review[l.id];
    const stale = r && r.hash !== lessonHash(l);
    for (const f of openFlags(l.id)) {
      n++;
      console.log(`\n${l.id}${stale ? ' (STALE: text changed since review)' : ''} · ${f.id} · ${f.model} · ${f.severity}`);
      console.log(`  quote:      ${f.quote}`);
      console.log(`  problem:    ${f.problem}`);
      console.log(`  correction: ${f.correction}`);
    }
  }
  console.log(`\n${n} open flag(s).`);
  process.exit(0);
}

/* ---------- --adjudicate lessonId flagId "reason" ---------- */
const adj = args.indexOf('--adjudicate');
if (adj >= 0) {
  const [id, flagId, reason] = args.slice(adj + 1);
  const r = review[id];
  const exists = r && Object.values(r.models ?? {}).some((m) => (m.flags ?? []).some((f) => f.id === flagId));
  if (!exists || !reason || reason.length < 20) {
    console.error('Usage: --adjudicate <lessonId> <flagId> "<reason citing a source, at least 20 characters>"');
    process.exit(1);
  }
  r.adjudicated ??= {};
  r.adjudicated[flagId] = { reason, at: new Date().toISOString() };
  save();
  console.log(`Recorded adjudication for ${id} ${flagId}. Open flags left on ${id}: ${openFlags(id).length}`);
  process.exit(0);
}

/* ---------- review ---------- */
function lessonText(l) {
  const parts = [`TITLE: ${l.title}`, `SUMMARY: ${l.summary}`];
  for (const s of l.sections) parts.push(`## ${s.heading}\n${s.body}`);
  if (l.keyTerms.length) parts.push('KEY TERMS:\n' + l.keyTerms.map((t) => `- ${t.term}: ${t.definition}`).join('\n'));
  if (l.theorists.length) parts.push('THEORISTS:\n' + l.theorists.map((t) => `- ${t.name}: ${t.contribution}`).join('\n'));
  if (l.examples.length) parts.push('EXAMPLES:\n' + l.examples.map((e) => `- ${e}`).join('\n'));
  return parts.join('\n\n');
}

const SYSTEM = [
  'You are a meticulous fact-checker for study material used to prepare for the Philippine Psychometrician licensure examination.',
  'You will receive one lesson. Identify every statement that is factually incorrect or seriously misleading according to standard references',
  '(DSM-5-TR, ICD-11, major psychology and psychometrics textbooks, the cited primary sources, and Philippine laws such as RA 10029, RA 11036 and RA 10173).',
  'Check names, dates, numbers, cutoffs, durations, criteria, attributions of theories to theorists, and test details.',
  'Do NOT flag: matters of style, omissions, reasonable simplifications that remain accurate, or points on which standard textbooks genuinely differ.',
  'Only flag what you are confident is wrong. Quote the exact words from the lesson.',
  'Respond with JSON only: {"flags":[{"quote":"exact text from the lesson","problem":"what is wrong","correction":"the accurate statement","severity":"error" or "doubt"}]}.',
  'Use severity "error" when you are sure the statement is wrong and "doubt" when it is likely misleading. If nothing is wrong, respond {"flags":[]}.',
].join(' ');

const todo = lessons.filter((l) => !ONLY || l.id === ONLY);
let changed = 0;
for (const l of todo) {
  const hash = lessonHash(l);
  let r = review[l.id];
  if (!r || r.hash !== hash || FORCE) r = review[l.id] = { hash, reviewedAt: null, models: {}, adjudicated: {} };
  for (const model of MODELS) {
    if (r.models[model]) continue;
    const { json, usage } = await groqJson(model, [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: lessonText(l) },
    ], { validate: (j) => Array.isArray(j.flags) });
    const flags = json.flags
      .filter((f) => f && typeof f.quote === 'string' && f.quote.trim())
      .map((f) => ({
        id: sha(`${model}|${f.quote}|${f.problem}`, 8),
        quote: String(f.quote).slice(0, 400),
        problem: String(f.problem ?? '').slice(0, 600),
        correction: String(f.correction ?? '').slice(0, 600),
        severity: f.severity === 'error' ? 'error' : 'doubt',
      }));
    r.models[model] = { flags, checkedAt: new Date().toISOString() };
    r.reviewedAt = r.models[model].checkedAt;
    changed++;
    save();
    console.log(`[${model}] ${l.id}: ${flags.length} flag(s) (tokens ${usage?.total_tokens ?? '?'})`);
  }
}
const open = lessons.reduce((n, l) => n + (review[l.id]?.hash === lessonHash(l) ? openFlags(l.id).length : 0), 0);
console.log(`Reviewed ${changed} lesson/model pair(s). Open flags on current text: ${open}. Run with --flags to list them.`);
