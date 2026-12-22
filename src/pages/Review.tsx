import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, Download, Flag, Search, ShieldCheck, X } from 'lucide-react';
import { db } from '@/db/db';
import { getAllQuestions, invalidateQuestionCache } from '@/db/content';
import { invalidateKnowledge } from '@/ai/rag';
import { SUBJECTS, SUBJECT_MAP } from '@/data/subjects';
import { Card, Dialog, PageHeader, Stat, StatusBadge, Tabs, useToast } from '@/components/ui';
import { AUDIT_LABEL, AuditBadge, QuestionReferences, auditStatus } from '@/components/QuestionAudit';
import { shingles, jaccard } from '@/lib/import/parse';
import { cx, downloadBlob, formatDate, formatDateTime, LETTERS, nowIso } from '@/lib/utils';
import type { AuditStatus, Question, QuestionSource, QuestionStatus, SubjectId } from '@/types';

interface QcReport {
  generatedAt: string;
  totalAuthored: number;
  totalValid: number;
  target: number;
  examReady: number;
  bySubject: Record<string, number>;
  byDifficulty: Record<string, number>;
  byStatus: Record<string, number>;
  answerPositions: Record<string, number>;
  exactDuplicatesRejected: number;
  structuralFailures: number;
  nearDuplicatePairsFlagged: number;
  awaitingReview: number;
  humanVerified: number;
  crossCheck: { full: number; partial: number; none: number; missingOrStale: number; models: string[] };
  /** Missing in a report cached before the reference check existed. */
  audit?: { byStatus: Record<string, number>; byBasis: Record<string, number>; bySubject: Record<string, number>; corrected: number; mockEligible: Record<string, number> };
  topics: { subject: string; topic: string; target: number; actual: number }[];
  unresolved: { id: string; subject: string; topic: string; flags: string[] }[];
  warnings: string[];
}

const PAGE = 20;

export default function Review() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState<'browse' | 'duplicates' | 'report'>('browse');
  const [all, setAll] = useState<Question[] | null>(null);
  const overrideCount = useLiveQuery(() => db.reviewOverrides.count(), []);
  const userCount = useLiveQuery(() => db.questions.count(), []);
  useEffect(() => { invalidateQuestionCache(); getAllQuestions().then(setAll); }, [overrideCount, userCount]);
  const [report, setReport] = useState<QcReport | null>(null);
  useEffect(() => { fetch('/data/qc-report.json').then((r) => (r.ok ? r.json() : null)).then(setReport).catch(() => setReport(null)); }, []);

  const counts = useMemo(() => {
    const c: Record<QuestionStatus, number> = { DRAFT: 0, AI_GENERATED: 0, REVIEW_REQUIRED: 0, VERIFIED: 0, REJECTED: 0 };
    all?.forEach((q) => { c[q.status]++; });
    return c;
  }, [all]);

  return (
    <>
      <PageHeader eyebrow="Quality control" title="Content Review"
        subtitle="Review the question bank, imported and AI-generated items. Only a person can mark an item Verified — no AI model verifies its own answers." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Verified (human)" value={counts.VERIFIED} tone="success" />
        <Stat label="AI-authored · cross-checked" value={counts.AI_GENERATED} />
        <Stat label="Review required" value={counts.REVIEW_REQUIRED} tone="warning" />
        <Stat label="Rejected" value={counts.REJECTED} tone="danger" />
        <Stat label="Total items" value={all?.length ?? '…'} />
      </div>
      <Tabs label="Review sections" value={tab} onChange={setTab} tabs={[{ id: 'browse', label: 'Browse & review' }, { id: 'duplicates', label: 'Duplicate check' }, { id: 'report', label: 'QC report' }]} />
      {tab === 'browse' && all && <Browser all={all} initialSource={(params.get('source') as QuestionSource) || undefined} />}
      {tab === 'duplicates' && all && <Duplicates all={all} />}
      {tab === 'report' && <ReportView report={report} />}
    </>
  );
}

/* ---------------- Browser ---------------- */

function Browser({ all, initialSource }: { all: Question[]; initialSource?: QuestionSource }) {
  const toast = useToast();
  const [status, setStatus] = useState<QuestionStatus | ''>('');
  const [subject, setSubject] = useState<SubjectId | ''>('');
  const [source, setSource] = useState<QuestionSource | ''>(initialSource ?? '');
  const [audit, setAudit] = useState<AuditStatus | ''>('');
  const [flagged, setFlagged] = useState(false);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<Question | null>(null);

  const list = all.filter((x) => (!status || x.status === status) && (!subject || x.subject === subject) && (!source || x.source === source) && (!audit || auditStatus(x) === audit)
    && (!flagged || !!x.validation?.flags?.length || x.validation?.crossCheck?.agreement !== 'full')
    && (!q || `${x.id} ${x.stem} ${x.topic} ${x.choices.join(' ')}`.toLowerCase().includes(q.toLowerCase())));
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const shown = list.slice(page * PAGE, page * PAGE + PAGE);

  async function decide(question: Question, next: QuestionStatus, note?: string) {
    const now = nowIso();
    await db.transaction('rw', db.reviewOverrides, db.reviewLog, async () => {
      const prev = await db.reviewOverrides.get(question.id);
      await db.reviewOverrides.put({ ...prev, questionId: question.id, status: next, note: note ?? prev?.note, reviewedAt: now });
      await db.reviewLog.add({ questionId: question.id, action: next === 'VERIFIED' ? 'approve' : next === 'REJECTED' ? 'reject' : 'flag', detail: note, at: now });
    });
    invalidateQuestionCache(); invalidateKnowledge();
    toast(`${question.id}: ${next === 'VERIFIED' ? 'verified' : next === 'REJECTED' ? 'rejected' : 'marked for review'}.`, 'success');
  }

  async function exportReviews() {
    const overrides = await db.reviewOverrides.toArray();
    const map = new Map(all.map((x) => [x.id, x]));
    const out: Record<string, unknown> = {};
    for (const o of overrides) {
      const item = map.get(o.questionId);
      if (!item || item.source !== 'bank' || !o.status) continue;
      out[o.questionId] = { status: o.status, reviewedAt: o.reviewedAt, note: o.note, contentHash: item.contentHash };
    }
    if (!Object.keys(out).length) return toast('No decisions on built-in questions to export yet.');
    downloadBlob(new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }), 'human-review.json');
    toast('Exported. Maintainers can merge this into content/validation/human-review.json.', 'success');
  }

  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-[12rem] flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <input className="input pl-9" placeholder="Search id, stem, topic…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} aria-label="Search questions" />
        </div>
        <select className="select !w-auto max-w-full" value={status} onChange={(e) => { setStatus(e.target.value as QuestionStatus | ''); setPage(0); }} aria-label="Status">
          <option value="">Any status</option><option value="VERIFIED">Verified</option><option value="AI_GENERATED">AI-authored · cross-checked</option><option value="REVIEW_REQUIRED">Review required</option><option value="REJECTED">Rejected</option><option value="DRAFT">Draft</option>
        </select>
        <select className="select !w-auto max-w-full" value={subject} onChange={(e) => { setSubject(e.target.value as SubjectId | ''); setPage(0); }} aria-label="Subject">
          <option value="">All subjects</option>{SUBJECTS.map((s) => <option key={s.id} value={s.id}>{s.short}</option>)}
        </select>
        <select className="select !w-auto max-w-full" value={source} onChange={(e) => { setSource(e.target.value as QuestionSource | ''); setPage(0); }} aria-label="Source">
          <option value="">All sources</option><option value="bank">Built-in bank</option><option value="import">Imported</option><option value="ai">HIMMEL-generated</option><option value="custom">Custom</option>
        </select>
        <select className="select !w-auto max-w-full" value={audit} onChange={(e) => { setAudit(e.target.value as AuditStatus | ''); setPage(0); }} aria-label="Reference check">
          <option value="">Any reference check</option>{(Object.keys(AUDIT_LABEL) as AuditStatus[]).map((s) => <option key={s} value={s}>{AUDIT_LABEL[s]}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={flagged} onChange={(e) => { setFlagged(e.target.checked); setPage(0); }} /> Flagged only</label>
        <button className="btn" onClick={exportReviews}><Download size={16} /> Export decisions</button>
      </div>
      <p className="mb-2 text-sm text-muted">{list.length} items</p>
      <ul className="flex flex-col gap-2">
        {shown.map((x) => (
          <li key={x.id} className="glass-soft p-3 text-sm">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <code className="font-semibold">{x.id}</code>
              <StatusBadge status={x.status} />
              <AuditBadge q={x} />
              <span className="chip chip-muted">{SUBJECT_MAP[x.subject].short}</span>
              <span className="text-muted">{x.topic} · {x.difficulty}</span>
              <span className="text-faint">{x.source}</span>
            </div>
            <p className="mt-1.5 font-medium">{x.stem}</p>
            <ul className="mt-1 grid grid-cols-1 gap-0.5 sm:grid-cols-2">{x.choices.map((c, i) => <li key={i} className={i === x.answer ? 'font-semibold text-success' : 'text-muted'}>{LETTERS[i]}. {c}</li>)}</ul>
            <details className="mt-1.5">
              <summary className="cursor-pointer text-xs font-semibold text-accent">Explanation, validation & references</summary>
              <div className="mt-1.5 space-y-1.5 text-xs text-muted">
                <p><b className="text-ink">Explanation:</b> {x.explanation}</p>
                {x.distractorRationale && <p><b className="text-ink">Why the others are wrong:</b> {x.distractorRationale}</p>}
                {x.validation?.crossCheck && (
                  <p><b className="text-ink">Independent cross-check ({x.validation.crossCheck.agreement}):</b>{' '}
                    {x.validation.crossCheck.models.map((m, i) => { const a = x.validation!.crossCheck!.answers[i]; return `${m} → ${a == null || a < 0 ? 'no answer' : LETTERS[a]}${a === x.answer ? ' ✓' : ' ✗'}`; }).join('; ')} · {formatDate(x.validation.crossCheck.checkedAt)}</p>
                )}
                {!!x.validation?.flags?.length && <p className="text-warning"><b>Flags:</b> {x.validation.flags.join('; ')}</p>}
                <QuestionReferences q={x} />
                {x.sourceFile && <p><b className="text-ink">Source:</b> {x.sourceFile}{x.page ? `, page ${x.page}` : ''}{x.extractionConfidence != null ? ` · extraction confidence ${Math.round(x.extractionConfidence * 100)}%` : ''}</p>}
              </div>
            </details>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button className="btn btn-sm" onClick={() => decide(x, 'VERIFIED')} disabled={x.status === 'VERIFIED'}><Check size={14} /> Verify</button>
              <button className="btn btn-sm" onClick={() => decide(x, 'REVIEW_REQUIRED')} disabled={x.status === 'REVIEW_REQUIRED'}><Flag size={14} /> Needs review</button>
              <button className="btn btn-sm" onClick={() => decide(x, 'REJECTED')} disabled={x.status === 'REJECTED'}><X size={14} /> Reject</button>
              <button className="btn btn-sm btn-ghost" onClick={() => setEditing(x)}>Note / topic</button>
            </div>
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-2">
          <button className="btn btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="text-sm text-muted">Page {page + 1} of {pages}</span>
          <button className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
      <NoteDialog question={editing} onClose={() => setEditing(null)} />
    </>
  );
}

function NoteDialog({ question, onClose }: { question: Question | null; onClose: () => void }) {
  const [note, setNote] = useState('');
  const [topic, setTopic] = useState('');
  useEffect(() => {
    if (!question) return;
    db.reviewOverrides.get(question.id).then((o) => { setNote(o?.note ?? ''); setTopic(question.topic); });
  }, [question]);
  if (!question) return null;
  const topics = SUBJECT_MAP[question.subject].topics;
  async function save() {
    const prev = await db.reviewOverrides.get(question!.id);
    await db.reviewOverrides.put({ ...prev, questionId: question!.id, note: note.trim() || undefined, topic: topic !== question!.topic ? topic : prev?.topic, reviewedAt: nowIso() });
    await db.reviewLog.add({ questionId: question!.id, action: 'edit', detail: note.trim() || `topic → ${topic}`, at: nowIso() });
    invalidateQuestionCache();
    onClose();
  }
  return (
    <Dialog open onClose={onClose} title={`Review note · ${question.id}`} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={save}>Save</button></>}>
      <label className="mb-3 block"><span className="label">Topic</span><select className="select" value={topic} onChange={(e) => setTopic(e.target.value)}>{topics.map((t) => <option key={t.name}>{t.name}</option>)}{!topics.some((t) => t.name === topic) && <option>{topic}</option>}</select></label>
      <label className="block"><span className="label">Reviewer note</span><textarea className="textarea min-h-28" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Choice C is arguably also correct; reword stem." /></label>
    </Dialog>
  );
}

/* ---------------- Duplicates ---------------- */

function Duplicates({ all }: { all: Question[] }) {
  const [threshold, setThreshold] = useState(0.6);
  const [result, setResult] = useState<{ a: Question; b: Question; sim: number }[] | null>(null);
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    await new Promise((r) => setTimeout(r, 20));
    const active = all.filter((q) => q.status !== 'REJECTED');
    const sh = active.map((q) => shingles(`${q.stem} ${q.choices[q.answer]}`));
    // Inverted index on shingles keeps this fast for thousands of items.
    const index = new Map<string, number[]>();
    sh.forEach((s, i) => s.forEach((g) => (index.get(g) ?? index.set(g, []).get(g)!).push(i)));
    const pairs: { a: Question; b: Question; sim: number }[] = [];
    const seen = new Set<string>();
    sh.forEach((s, i) => {
      const cand = new Set<number>();
      s.forEach((g) => index.get(g)!.forEach((j) => { if (j > i) cand.add(j); }));
      for (const j of cand) {
        const k = `${i}:${j}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const sim = jaccard(s, sh[j]);
        if (sim >= threshold) pairs.push({ a: active[i], b: active[j], sim });
      }
    });
    setResult(pairs.sort((x, y) => y.sim - x.sim).slice(0, 200));
    setBusy(false);
  }
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <label><span className="label">Similarity threshold</span>
          <select className="select !w-auto max-w-full" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))}>{[0.5, 0.6, 0.7, 0.8].map((t) => <option key={t} value={t}>{Math.round(t * 100)}%</option>)}</select></label>
        <button className="btn btn-primary" onClick={run} disabled={busy}><ShieldCheck size={16} /> {busy ? 'Checking…' : `Check ${all.length} items`}</button>
      </div>
      <p className="mb-3 text-xs text-muted">Compares question stems plus their correct answers using word 3-gram (Jaccard) similarity. Similar pairs are not always duplicates — review them.</p>
      {result && (result.length === 0 ? <p className="text-sm text-success">No pairs above {Math.round(threshold * 100)}% similarity.</p> : (
        <ul className="flex flex-col gap-2">
          {result.map(({ a, b, sim }) => (
            <li key={a.id + b.id} className="glass-soft grid gap-2 p-3 text-xs sm:grid-cols-[auto_1fr_1fr]">
              <span className={cx('chip self-start', sim >= 0.8 ? 'chip-danger' : 'chip-warning')}>{Math.round(sim * 100)}%</span>
              {[a, b].map((x) => <div key={x.id}><code className="font-semibold">{x.id}</code> <StatusBadge status={x.status} /><p className="mt-1">{x.stem}</p><p className="text-success">→ {x.choices[x.answer]}</p></div>)}
            </li>
          ))}
        </ul>
      ))}
    </Card>
  );
}

/* ---------------- QC report ---------------- */

function ReportView({ report }: { report: QcReport | null }) {
  if (!report) return <Card><p className="text-sm text-muted">The quality-control report is not available offline until it has been loaded once.</p></Card>;
  const row = (k: string, v: React.ReactNode) => <tr key={k} className="border-t border-line"><td className="py-1.5 pr-3 text-muted">{k}</td><td className="font-semibold">{v}</td></tr>;
  const kv = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => `${SUBJECT_MAP[k as SubjectId]?.short ?? k}: ${v}`).join(' · ');
  const short = report.topics.filter((t) => t.actual !== t.target);
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card>
        <p className="mb-3 text-sm text-muted">Built {formatDateTime(report.generatedAt)} by the content pipeline.</p>
        <table className="w-full text-left text-sm"><tbody>
          {row('Target', report.target)}
          {row('Authored items', report.totalAuthored)}
          {row('Valid after structural & duplicate checks', report.totalValid)}
          {row('Exam-ready (cross-checked or verified)', report.examReady)}
          {row('Human-verified', report.humanVerified)}
          {row('Awaiting review', report.awaitingReview)}
          {row('Exact duplicates rejected', report.exactDuplicatesRejected)}
          {row('Structural failures', report.structuralFailures)}
          {row('Near-duplicate pairs flagged', report.nearDuplicatePairsFlagged)}
          {row('By subject', kv(report.bySubject))}
          {row('By difficulty', kv(report.byDifficulty))}
          {row('By status', kv(report.byStatus))}
          {row('Correct-answer positions', kv(report.answerPositions))}
        </tbody></table>
      </Card>
      <Card>
        <h3 className="section-title mb-2">Independent cross-check</h3>
        <p className="mb-2 text-xs text-muted">Each AI-authored item was answered blind by independent models ({report.crossCheck.models.join(', ') || 'none yet'}). Items where any model disagreed with the key are held as “Review required”.</p>
        <table className="w-full text-left text-sm"><tbody>
          {row('Full agreement', report.crossCheck.full)}
          {row('Partial agreement', report.crossCheck.partial)}
          {row('No agreement', report.crossCheck.none)}
          {row('Not checked / stale', report.crossCheck.missingOrStale)}
        </tbody></table>
        {report.audit && (
          <div data-testid="audit-report">
            <h3 className="section-title mb-2 mt-4">Reference check of the answers</h3>
            <p className="mb-2 text-xs text-muted">Each answer was compared with a textbook, journal abstract or official document, or recalculated. “Unverified” means no reliable open source was found, not that the answer is wrong. This is not a review by a licensed professional.</p>
            <table className="w-full text-left text-sm"><tbody>
              {(Object.keys(AUDIT_LABEL) as AuditStatus[]).map((s) => row(AUDIT_LABEL[s], report.audit!.byStatus[s] ?? 0))}
              {row('Verified, by subject', kv(report.audit.bySubject))}
              {row('Allowed in the mock board exam', kv(report.audit.mockEligible))}
              {row('Items with a recorded correction', report.audit.corrected)}
            </tbody></table>
          </div>
        )}
        {short.length > 0 && <><h3 className="section-title mb-2 mt-4">Topics off target</h3><ul className="text-xs text-muted">{short.map((t) => <li key={t.subject + t.topic}>{SUBJECT_MAP[t.subject as SubjectId]?.short} · {t.topic}: {t.actual}/{t.target}</li>)}</ul></>}
        {report.warnings.length > 0 && <><h3 className="section-title mb-2 mt-4">Warnings</h3><ul className="max-h-48 overflow-auto text-xs text-warning">{report.warnings.slice(0, 50).map((w) => <li key={w}>{w}</li>)}</ul></>}
        <p className="mt-4 text-xs text-faint">{report.unresolved.length} items have open flags (filter “Flagged only” in Browse). The full report is in docs/QC_REPORT.md.</p>
      </Card>
    </div>
  );
}
