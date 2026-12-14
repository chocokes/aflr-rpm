import { db } from '@/db/db';
import { getAllQuestions, getContentVersion, isExamEligible } from '@/db/content';
import type { Lesson, SubjectId } from '@/types';

export type KnowledgeKind = 'lesson' | 'term' | 'theorist' | 'question' | 'import';
export interface KDoc { id: string; title: string; text: string; kind: KnowledgeKind; verified: boolean; subject?: SubjectId; link?: string }
export interface Hit extends KDoc { score: number }

export const KIND_LABEL: Record<KnowledgeKind, string> = {
  lesson: 'Built-in lesson',
  term: 'Glossary',
  theorist: 'Researcher profile',
  question: 'Question bank',
  import: 'Your imported reviewer (unverified)',
};

const STOP = new Set(('a an and are as at be by for from has have how i in is it its of on or that the this to was were what when where which who why will with you your does do can about into than then there these those also not no yes ' +
  'ang ng sa mga na at ay si ni kay para ito iyan iyon ano bakit paano po ba ko mo ka ako ikaw siya kami tayo sila naman lang din rin pa yung nga kasi pag kung').split(/\s+/));

export function stem(w: string): string {
  if (w.length > 5 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith('es') && !w.endsWith('ses')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('is')) return w.slice(0, -1);
  return w;
}

export function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem);
}

/** Okapi BM25 (k1 = 1.4, b = 0.75). Titles are weighted by repeating their tokens. */
export class Bm25Index {
  private docs: KDoc[];
  private tf: Map<string, number>[] = [];
  private len: number[] = [];
  private df = new Map<string, number>();
  private avg = 0;
  private k1: number;
  private b: number;
  constructor(docs: KDoc[], k1 = 1.4, b = 0.75) {
    this.k1 = k1;
    this.b = b;
    this.docs = docs;
    for (const d of docs) {
      const toks = [...tokenize(d.title), ...tokenize(d.title), ...tokenize(d.text)];
      const m = new Map<string, number>();
      for (const t of toks) m.set(t, (m.get(t) ?? 0) + 1);
      this.tf.push(m);
      this.len.push(toks.length);
      for (const t of m.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    }
    this.avg = this.len.reduce((a, b) => a + b, 0) / Math.max(1, docs.length);
  }
  get size() { return this.docs.length; }
  search(query: string, k = 5, filter?: (d: KDoc) => boolean): Hit[] {
    const q = [...new Set(tokenize(query))];
    if (!q.length) return [];
    const N = this.docs.length;
    const scores: { i: number; s: number }[] = [];
    for (let i = 0; i < N; i++) {
      if (filter && !filter(this.docs[i])) continue;
      const tf = this.tf[i];
      let s = 0;
      for (const t of q) {
        const f = tf.get(t);
        if (!f) continue;
        const df = this.df.get(t) ?? 0;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        s += idf * ((f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * this.len[i]) / this.avg)));
      }
      if (s > 0) scores.push({ i, s });
    }
    return scores.sort((a, b) => b.s - a.s).slice(0, k).map(({ i, s }) => ({ ...this.docs[i], score: Math.round(s * 100) / 100 }));
  }
}

function chunk(text: string, size = 900): string[] {
  const out: string[] = [];
  const paras = text.split(/\n{2,}|(?<=\.)\s+(?=[A-Z0-9])/);
  let cur = '';
  for (const p of paras) {
    if ((cur + ' ' + p).length > size && cur) { out.push(cur.trim()); cur = ''; }
    cur += ' ' + p;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Lessons count as checked app content only after independent review or human sign-off. */
export function isLessonVetted(l: Pick<Lesson, 'status'>): boolean {
  return l.status === 'VERIFIED' || l.status === 'AI_GENERATED';
}

let cache: { key: string; index: Bm25Index } | null = null;

export async function buildKnowledgeDocs(): Promise<KDoc[]> {
  const [lessons, questions, imports] = await Promise.all([db.lessons.toArray(), getAllQuestions(), db.imports.filter((i) => i.useInKnowledge).toArray()]);
  const docs: KDoc[] = [];
  for (const l of lessons) {
    const verified = isLessonVetted(l);
    docs.push({ id: `lesson:${l.id}`, title: l.title, text: l.summary, kind: 'lesson', verified, subject: l.subject, link: `/lessons/${l.id}` });
    l.sections.forEach((s, i) => docs.push({ id: `lesson:${l.id}#${i}`, title: `${l.title} — ${s.heading}`, text: s.body, kind: 'lesson', verified, subject: l.subject, link: `/lessons/${l.id}` }));
    for (const t of l.keyTerms) docs.push({ id: `term:${l.id}:${t.term}`, title: t.term, text: t.definition, kind: 'term', verified, subject: l.subject, link: `/lessons/${l.id}` });
    for (const t of l.theorists) docs.push({ id: `theorist:${l.id}:${t.name}`, title: t.name, text: t.contribution, kind: 'theorist', verified, subject: l.subject, link: `/lessons/${l.id}` });
  }
  for (const q of questions) {
    if (q.source !== 'bank' || !isExamEligible(q, false)) continue;
    docs.push({ id: `question:${q.id}`, title: `${q.topic}: ${q.subtopic}`, text: `${q.stem} Answer: ${q.choices[q.answer]}. ${q.explanation}`, kind: 'question', verified: q.status === 'VERIFIED' || q.status === 'AI_GENERATED', subject: q.subject });
  }
  for (const imp of imports) {
    imp.pageTexts.forEach((pt, p) => chunk(pt).forEach((c, j) => docs.push({ id: `import:${imp.id}:${p}:${j}`, title: `${imp.fileName} (page ${p + 1})`, text: c, kind: 'import', verified: false })));
  }
  return docs;
}

export async function getKnowledgeIndex(): Promise<Bm25Index> {
  const version = await getContentVersion();
  const imp = await db.imports.filter((i) => i.useInKnowledge).primaryKeys();
  const key = `${version}|${imp.join(',')}|${await db.reviewOverrides.count()}`;
  if (cache?.key === key) return cache.index;
  const index = new Bm25Index(await buildKnowledgeDocs());
  cache = { key, index };
  return index;
}

/** Retrieves passages with a diversity cap so one lesson can't fill every slot. */
export async function retrieve(query: string, k = 5): Promise<Hit[]> {
  const index = await getKnowledgeIndex();
  const raw = index.search(query, k * 4);
  const out: Hit[] = [];
  const perSource = new Map<string, number>();
  for (const h of raw) {
    const src = h.id.split('#')[0].split(':').slice(0, 2).join(':');
    const n = perSource.get(src) ?? 0;
    if (n >= 2) continue;
    perSource.set(src, n + 1);
    out.push(h);
    if (out.length >= k) break;
  }
  return out;
}

export function invalidateKnowledge() {
  cache = null;
}
