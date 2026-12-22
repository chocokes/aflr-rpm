import { SUBJECTS, SUBJECT_MAP } from '@/data/subjects';
import { isExamEligible, isMockEligible } from '@/db/content';
import { groupBy, seededRandom, shuffle } from '@/lib/utils';
import { wilsonLowerBound } from '@/lib/analytics';
import type { Difficulty, ExamConfig, ExamMode, Question, QuestionStat, SubjectId } from '@/types';

export interface SelectionResult { ids: string[]; warnings: string[] }

export const MODE_INFO: Record<ExamMode, { label: string; description: string }> = {
  random: { label: 'Random Examination', description: 'A random mix from the subjects you choose.' },
  sequential: { label: 'Sequential Examination', description: 'Work through the bank in order, starting with questions you have not seen yet.' },
  subject: { label: 'Subject Examination', description: 'Focus on a single board subject.' },
  topic: { label: 'Topic Examination', description: 'Drill one or more specific topics.' },
  weakness: { label: 'Weakness-Based Examination', description: 'Built from your missed questions and lowest-scoring topics.' },
  difficult: { label: 'Difficult Questions', description: 'Only difficult items, plus ones you personally find hard.' },
  custom: { label: 'Custom Examination', description: 'Choose subjects, topics, difficulty and distribution.' },
  'mock-board': { label: 'Full Mock Board Examination', description: 'All four subjects weighted like the PRC exam (20/20/20/40), scored with the RA 10029 passing rule.' },
  'reviewer-import': { label: 'Reviewer Import Examination', description: 'Create a practice examination using questions from your imported reviewer materials.' },
};

/** Splits `total` across PRC subject weights with the largest-remainder method. */
export function mockBoardDistribution(total: number): Record<SubjectId, number> {
  const raw = SUBJECTS.map((s) => ({ id: s.id, exact: (total * s.prcWeight) / 100 }));
  const out = Object.fromEntries(raw.map((r) => [r.id, Math.floor(r.exact)])) as Record<SubjectId, number>;
  let left = total - Object.values(out).reduce((a, b) => a + b, 0);
  for (const r of [...raw].sort((a, b) => (b.exact % 1) - (a.exact % 1))) {
    if (left <= 0) break;
    out[r.id]++;
    left--;
  }
  return out;
}

/** Proportional (largest remainder) sample across topics so an exam mirrors the blueprint. */
export function stratifiedSample(pool: Question[], n: number, rand: () => number): Question[] {
  if (n >= pool.length) return shuffle(pool, rand);
  const byTopic = groupBy(pool, (q) => q.topic);
  const topics = Object.keys(byTopic);
  const alloc = topics.map((t) => ({ t, exact: (n * byTopic[t].length) / pool.length }));
  const counts = new Map(alloc.map((a) => [a.t, Math.floor(a.exact)]));
  let left = n - [...counts.values()].reduce((a, b) => a + b, 0);
  for (const a of shuffle(alloc, rand).sort((x, y) => (y.exact % 1) - (x.exact % 1))) {
    if (left <= 0) break;
    counts.set(a.t, counts.get(a.t)! + 1);
    left--;
  }
  const picked: Question[] = [];
  for (const t of topics) picked.push(...shuffle(byTopic[t], rand).slice(0, counts.get(t)));
  return shuffle(picked, rand);
}

function topicOrderKey(q: Question): string {
  const s = SUBJECT_MAP[q.subject];
  const si = SUBJECTS.indexOf(s);
  const ti = s?.topics.findIndex((t) => t.name === q.topic) ?? 99;
  return `${String(si).padStart(2, '0')}-${String(ti).padStart(2, '0')}-${q.id}`;
}

function filterBase(questions: Question[], config: ExamConfig): Question[] {
  const subjects = new Set(config.subjects.length ? config.subjects : SUBJECTS.map((s) => s.id));
  const diffs = new Set<Difficulty>(config.difficulties.length ? config.difficulties : ['easy', 'moderate', 'difficult']);
  const topics = new Set(config.topics);
  const mock = config.mode === 'mock-board';
  return questions.filter((q) =>
    (mock ? isMockEligible(q) : isExamEligible(q, config.includeImported)) &&
    (q.source === 'bank' || config.includeImported) &&
    subjects.has(q.subject) &&
    diffs.has(q.difficulty) &&
    (!topics.size || topics.has(q.topic)),
  );
}

export function selectQuestions(
  questions: Question[],
  config: ExamConfig,
  stats: Map<string, QuestionStat> = new Map(),
  seed = Date.now(),
): SelectionResult {
  const rand = seededRandom(seed);
  const warnings: string[] = [];
  const want = Math.max(1, Math.floor(config.count));
  let pool = filterBase(questions, config);
  let picked: Question[] = [];

  switch (config.mode) {
    case 'sequential': {
      const ordered = [...pool].sort((a, b) => topicOrderKey(a).localeCompare(topicOrderKey(b)));
      const unseen = ordered.filter((q) => !stats.get(q.id)?.seen);
      const rest = ordered.filter((q) => stats.get(q.id)?.seen);
      picked = [...unseen, ...rest].slice(0, want);
      break;
    }
    case 'weakness': {
      const scored = pool.map((q) => {
        const st = stats.get(q.id);
        const topicStats = topicAccuracy(stats, q.subject, q.topic);
        let score = 0;
        if (st && !st.lastCorrect) score += 3;
        if (st && st.wrong >= 2) score += 2;
        if (topicStats.total >= 3) score += 2 * (1 - wilsonLowerBound(topicStats.correct, topicStats.total) - 0.3);
        if (!st) score += 0.25;
        return { q, score: score + rand() * 0.5 };
      });
      const hasHistory = [...stats.values()].some((s) => s.seen > 0);
      if (!hasHistory) warnings.push('No exam history yet, so this weakness exam is a balanced random set. Take a few exams first for personalised targeting.');
      picked = scored.sort((a, b) => b.score - a.score).slice(0, want).map((x) => x.q);
      picked = shuffle(picked, rand);
      break;
    }
    case 'difficult': {
      const personalHard = pool.filter((q) => {
        const st = stats.get(q.id);
        return st && st.seen >= 1 && st.correct / st.seen < 0.5;
      });
      const hard = pool.filter((q) => q.difficulty === 'difficult');
      const merged = [...new Map([...hard, ...personalHard].map((q) => [q.id, q])).values()];
      picked = stratifiedSample(merged, want, rand);
      pool = merged;
      break;
    }
    case 'mock-board':
    case 'custom': {
      const dist = config.mode === 'mock-board' ? mockBoardDistribution(want) : config.distribution;
      if (dist && Object.keys(dist).length) {
        for (const [subject, n] of Object.entries(dist) as [SubjectId, number][]) {
          if (!n) continue;
          const sp = pool.filter((q) => q.subject === subject);
          if (sp.length < n) warnings.push(`${SUBJECT_MAP[subject].name}: only ${sp.length} eligible questions for the ${n} requested.`);
          picked.push(...stratifiedSample(sp, n, rand));
        }
        if (config.mode === 'mock-board') {
          // Keep subjects in board order (like separate exam sessions).
          const order = SUBJECTS.map((s) => s.id);
          picked.sort((a, b) => order.indexOf(a.subject) - order.indexOf(b.subject));
        } else {
          picked = shuffle(picked, rand);
        }
      } else {
        picked = stratifiedSample(pool, want, rand);
      }
      break;
    }
    default:
      picked = stratifiedSample(pool, want, rand);
  }

  if (picked.length < want) {
    warnings.push(pool.length === 0
      ? 'No eligible questions match these settings.'
      : `Only ${picked.length} eligible questions match these settings (you asked for ${want}).`);
  }
  return { ids: picked.map((q) => q.id), warnings };
}

export function topicAccuracy(stats: Map<string, QuestionStat>, subject: SubjectId, topic: string) {
  let correct = 0, total = 0;
  for (const s of stats.values()) {
    if (s.subject === subject && s.topic === topic) { correct += s.correct; total += s.seen; }
  }
  return { correct, total };
}

export function choiceOrders(questions: Question[], shuffleChoices: boolean, seed = Date.now()): number[][] {
  const rand = seededRandom(seed ^ 0x9e3779b9);
  return questions.map((q) => {
    const idx = q.choices.map((_, i) => i);
    return shuffleChoices ? shuffle(idx, rand) : idx;
  });
}

export function defaultConfig(mode: ExamMode): ExamConfig {
  const base: ExamConfig = {
    mode,
    title: MODE_INFO[mode].label,
    count: 50,
    timeLimitMinutes: 60,
    subjects: [],
    topics: [],
    difficulties: [],
    passingPercent: 75,
    shuffleChoices: true,
    includeImported: false,
    instantFeedback: false,
  };
  if (mode === 'mock-board') return { ...base, count: 200, timeLimitMinutes: 240 };
  if (mode === 'subject') return { ...base, subjects: ['assessment'] };
  if (mode === 'difficult') return { ...base, count: 30, timeLimitMinutes: 45 };
  if (mode === 'weakness') return { ...base, count: 30, timeLimitMinutes: 40 };
  if (mode === 'sequential') return { ...base, count: 25, timeLimitMinutes: null, instantFeedback: true };
  // Imported questions keep their original choice order ("all of the above" stays last).
  if (mode === 'reviewer-import') return { ...base, count: 20, timeLimitMinutes: 20, shuffleChoices: false, importIds: [], answerKeys: 'verified', questionOrder: 'random', scored: true };
  return base;
}
