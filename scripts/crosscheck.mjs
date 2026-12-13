#!/usr/bin/env node
/**
 * Independent answer-key cross-check for the question bank.
 *
 * The bank is authored by one AI model (Claude). To avoid a model "verifying its own answers",
 * every item is answered BLIND by independent models from other vendors via Groq:
 *   - the answer key, explanation and references are never sent;
 *   - choices are re-shuffled per model, so the authored position carries no signal;
 *   - each model answers in batches with JSON output.
 * Results go to content/validation/crosscheck.json (answers stored as choice TEXT so later
 * re-ordering of choices does not invalidate them). The build marks an item exam-ready
 * (AI_GENERATED) only when every checker chose the keyed answer; otherwise REVIEW_REQUIRED.
 * Items still need a human to become VERIFIED.
 *
 * Usage:
 *   GROQ_API_KEY=... node scripts/crosscheck.mjs [--limit N] [--subject assessment] [--force] [--models a,b]
 * In environments with an egress proxy, run with NODE_USE_ENV_PROXY=1.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { contentHash, loadQuestionSources, normalize, questionId, sha } from './lib/content-format.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const FORCE = args.includes('--force');
const LIMIT = Number(opt('limit', '100000'));
const SUBJECT = opt('subject', null);
const MODELS = opt('models', 'openai/gpt-oss-120b,qwen/qwen3.8-27b').split(',').map((s) => s.trim()).filter(Boolean);
const BATCH = Number(opt('batch', '10'));
const API = process.env.GROQ_BASE_URL ?? 'https://api.groq.com/openai/v1/chat/completions';
const KEY = process.env.GROQ_API_KEY;
const OUT = 'content/validation/crosscheck.json';
const LETTERS = ['A', 'B', 'C', 'D', 'E'];

if (!KEY) { console.error('Set GROQ_API_KEY.'); process.exit(1); }

const { items, errors } = loadQuestionSources();
if (errors.length) { console.error(`Fix parse errors first (${errors.length}). Run npm run content.`); process.exit(1); }
mkdirSync('content/validation', { recursive: true });
const cross = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};

function save() {
  const sorted = Object.fromEntries(Object.entries(cross).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(OUT + '.tmp', JSON.stringify(sorted, null, 1));
  renameSync(OUT + '.tmp', OUT);
}

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function shuffled(arr, seedStr) {
  const r = seeded(parseInt(sha(seedStr, 8), 16));
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Prepare work: valid-looking items only (structural validation happens in build-content).
const work = [];
for (const it of items) {
  if (it.choices.length !== 4 || it.answerIdx.length !== 1) continue;
  if (SUBJECT && it.subject !== SUBJECT) continue;
  const id = questionId(it);
  const hash = contentHash(it);
  let entry = cross[id];
  if (!entry || entry.contentHash !== hash || FORCE) {
    entry = cross[id] = { contentHash: hash, authoredAt: entry?.authoredAt ?? new Date().toISOString(), byModel: {} };
  }
  entry.byModel ??= {};
  work.push({ it, id, entry });
}
save();

function finalize(entry, it) {
  if (!MODELS.every((m) => entry.byModel[m])) return;
  const key = normalize(it.choices[it.answerIdx[0]]);
  const answers = MODELS.map((m) => entry.byModel[m].answer);
  const correct = answers.filter((a) => a != null && normalize(a) === key).length;
  entry.models = [...MODELS];
  entry.answers = answers;
  entry.agreement = correct === MODELS.length ? 'full' : correct > 0 ? 'partial' : 'none';
  entry.checkedAt = MODELS.map((m) => entry.byModel[m].checkedAt).sort().at(-1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callModel(model, batch) {
  const lines = batch.map((w, i) => {
    const order = shuffled(w.it.choices, `${w.id}|${model}`);
    w.order ??= {};
    w.order[model] = order;
    return `Question ${i + 1}: ${w.it.stem}\n${order.map((c, k) => `${LETTERS[k]}. ${c}`).join('\n')}`;
  });
  const body = {
    model,
    temperature: 0,
    max_completion_tokens: 6000,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: 'You are an expert psychologist and psychometrician answering Philippine Psychometrician licensure-exam style multiple-choice questions. For each question choose the single best answer. Respond with JSON only, exactly: {"answers":[{"q":1,"a":"B"}, ...]} with one entry per question. If unsure, still choose the most defensible option.' },
      { role: 'user', content: lines.join('\n\n') },
    ],
  };
  if (model.startsWith('openai/gpt-oss')) { body.reasoning_effort = 'medium'; body.include_reasoning = false; }
  if (model.startsWith('qwen/')) { body.reasoning_effort = 'medium'; body.reasoning_format = 'hidden'; }
  for (let attempt = 0; attempt < 8; attempt++) {
    let res;
    try {
      res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
    } catch (e) {
      console.warn(`[${model}] network error: ${e.message}; retrying`);
      await sleep(5000 * (attempt + 1));
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      const text = await res.text();
      const ra = Number(res.headers.get('retry-after'));
      const m = text.match(/try again in (?:(\d+)m)?([\d.]+)s/i);
      const wait = ra ? ra * 1000 : m ? (Number(m[1] ?? 0) * 60 + Number(m[2])) * 1000 + 500 : 15000 * (attempt + 1);
      if (/per day|RPD|TPD/i.test(text) && wait > 10 * 60_000) throw new Error(`[${model}] daily limit reached: ${text.slice(0, 200)}`);
      console.warn(`[${model}] ${res.status}; waiting ${Math.round(wait / 1000)}s`);
      await sleep(Math.min(wait, 15 * 60_000));
      continue;
    }
    if (!res.ok) throw new Error(`[${model}] HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    const content = data.choices?.[0]?.message?.content ?? '';
    let parsed;
    try { parsed = JSON.parse(content.replace(/<think>[\s\S]*?<\/think>/g, '')); } catch { parsed = null; }
    const list = parsed?.answers;
    if (!Array.isArray(list)) { console.warn(`[${model}] unparseable reply; retrying`); await sleep(3000); continue; }
    return { list, usage: data.usage };
  }
  throw new Error(`[${model}] gave up after retries`);
}

async function runModel(model) {
  const todo = work.filter((w) => !w.entry.byModel[model]).slice(0, LIMIT);
  console.log(`[${model}] ${todo.length} items to check`);
  let done = 0;
  for (let i = 0; i < todo.length; i += BATCH) {
    const batch = todo.slice(i, i + BATCH);
    const { list, usage } = await callModel(model, batch);
    const now = new Date().toISOString();
    batch.forEach((w, k) => {
      const got = list.find((x) => Number(x.q) === k + 1);
      const letter = typeof got?.a === 'string' ? got.a.trim().toUpperCase().charAt(0) : null;
      const idx = letter ? LETTERS.indexOf(letter) : -1;
      const answer = idx >= 0 && idx < 4 ? w.order[model][idx] : null;
      w.entry.byModel[model] = { answer, checkedAt: now };
      finalize(w.entry, w.it);
    });
    done += batch.length;
    save();
    console.log(`[${model}] ${done}/${todo.length} (tokens ${usage?.total_tokens ?? '?'})`);
  }
}

const results = await Promise.allSettled(MODELS.map(runModel));
for (const w of work) finalize(w.entry, w.it);
save();
results.forEach((r, i) => { if (r.status === 'rejected') console.error(`${MODELS[i]} stopped: ${r.reason?.message ?? r.reason}`); });
const vals = work.map((w) => w.entry.agreement ?? 'pending');
console.log('Agreement:', Object.fromEntries(['full', 'partial', 'none', 'pending'].map((k) => [k, vals.filter((v) => v === k).length])));
