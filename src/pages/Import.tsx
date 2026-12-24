import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, Bot, Check, CheckCheck, ClipboardCheck, FileText, FileUp, Layers, Trash2, Upload, X } from 'lucide-react';
import { db } from '@/db/db';
import { getAllQuestions, invalidateQuestionCache } from '@/db/content';
import { invalidateKnowledge } from '@/ai/rag';
import { generateFlashcards, summarizeText } from '@/ai/tasks';
import { finishedPart } from '@/ai/continueAnswer';
import { AiError } from '@/ai/router';
import { SUBJECTS, SUBJECT_MAP } from '@/data/subjects';
import { Card, EmptyState, PageHeader, ProgressBar, Spinner, Tabs, Toggle, useConfirm, useToast } from '@/components/ui';
import { Markdown } from '@/components/Markdown';
import { ACCEPT, extractFile, ImportError, LIMITS } from '@/lib/import/extract';
import { defaultTopicHints, extractCandidates, jaccard, shingles } from '@/lib/import/parse';
import { candidateToQuestion, isSavable } from '@/lib/import/save';
import type { OcrLang } from '@/lib/import/ocr';
import { newCard } from '@/lib/srs';
import { logStudy } from '@/lib/studyTimer';
import { cx, formatBytes, formatDate, LETTERS, nowIso, uid } from '@/lib/utils';
import { useApp } from '@/state/AppState';
import type { Difficulty, ImportCandidate, ImportRecord, Question, SubjectId } from '@/types';

export default function ImportPage() {
  const [params, setParams] = useSearchParams();
  const id = params.get('id');
  const history = useLiveQuery(() => db.imports.orderBy('createdAt').reverse().toArray(), []);
  const record = useLiveQuery(() => (id ? db.imports.get(id) : undefined), [id]);
  return (
    <>
      <PageHeader eyebrow="Smart Reviewer Import" title={record ? record.fileName : 'Import your reviewers'}
        subtitle={record ? `${record.pages} pages · ${formatBytes(record.size)} · imported ${formatDate(record.createdAt)}` : 'PDF, Word (DOCX), PowerPoint (PPTX), text and photos (JPG/PNG). Everything is processed on this device.'}
        actions={record && <button className="btn" onClick={() => setParams({})}><FileUp size={16} /> Import another</button>} />
      {id && record ? <ImportReview key={record.id} record={record} onDeleted={() => setParams({})} /> : (
        <>
          <Uploader onDone={(newId) => setParams({ id: newId })} />
          {!!history?.length && (
            <Card className="mt-4">
              <h2 className="section-title mb-3">Previous imports</h2>
              <ul className="flex flex-col gap-2">
                {history.map((h) => (
                  <li key={h.id}>
                    <button className="glass-soft flex w-full items-center gap-3 p-3 text-left hover:bg-accent-soft" onClick={() => setParams({ id: h.id })}>
                      <FileText size={20} className="shrink-0 text-accent" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold">{h.fileName}</div>
                        <div className="text-xs text-muted">{formatDate(h.createdAt)} · {h.candidates} questions found · {h.approved} saved{h.usedOcr ? ' · OCR' : ''}{h.useInKnowledge ? ' · used by HIMMEL' : ''}</div>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </>
  );
}

/* ---------------- Upload & extraction ---------------- */

function Uploader({ onDone }: { onDone: (id: string) => void }) {
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [ocr, setOcr] = useState(true);
  const [lang, setLang] = useState<OcrLang>('eng');
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ stage: string; page?: number; pages?: number; fraction?: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const abort = useRef<AbortController | null>(null);

  async function run() {
    if (!file) return;
    setBusy(true); setError(null);
    abort.current = new AbortController();
    const t0 = Date.now();
    try {
      const ex = await extractFile(file, { ocr, ocrLang: lang, onProgress: setProgress, signal: abort.current.signal });
      setProgress({ stage: 'Finding questions…' });
      const lessons = await db.lessons.toArray();
      const found = extractCandidates(ex.pages, defaultTopicHints(lessons));
      const rec: ImportRecord = {
        id: uid('imp'), fileName: file.name, mimeType: file.type || ex.kind, size: file.size, pages: ex.pages.length, createdAt: nowIso(),
        status: 'extracted', usedOcr: ex.usedOcr, text: ex.pages.map((p) => `--- Page ${p.page} ---\n${p.text}`).join('\n\n'),
        pageTexts: ex.pages.map((p) => p.text), candidates: found.length, approved: 0, useInKnowledge: false, warnings: ex.warnings,
        candidateList: found.map((c) => ({ ...c, decision: 'pending', answerChecked: false })), copyrightAck: true,
      };
      await db.imports.put(rec);
      void logStudy('import', (Date.now() - t0) / 60000);
      toast(`Found ${found.length} possible questions in ${ex.pages.length} pages.`, 'success');
      onDone(rec.id);
    } catch (e) {
      setError(e instanceof ImportError ? e.message : `Import failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false); setProgress(null);
    }
  }

  const pick = (f?: File | null) => { if (f) { setFile(f); setError(null); } };

  return (
    <Card>
      <div
        className={cx('flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed p-6 text-center transition-colors sm:p-10', drag ? 'border-[var(--accent)] bg-accent-soft' : 'border-line-strong')}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}>
        <Upload size={34} className="text-accent" />
        {file ? (
          <div><div className="font-semibold">{file.name}</div><div className="text-xs text-muted">{formatBytes(file.size)}</div></div>
        ) : <div className="text-sm text-muted">Drop a file here, or</div>}
        <input ref={inputRef} type="file" accept={ACCEPT} className="sr-only" onChange={(e) => pick(e.target.files?.[0])} aria-label="Choose a reviewer file" />
        <button className="btn" onClick={() => inputRef.current?.click()} disabled={busy}>{file ? 'Choose a different file' : 'Choose file'}</button>
        <p className="text-xs text-faint">Limits: PDF/PPTX 60 MB, DOCX 30 MB, images 15 MB, TXT 5 MB · up to {LIMITS.maxPages} pages · OCR up to {LIMITS.maxOcrPages} scanned pages per file.</p>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Toggle checked={ocr} onChange={setOcr} label="Read scanned pages and images (OCR)" description="Slower; runs on this device. Needed for photos and scanned PDFs." />
        <label className="py-2"><span className="label">OCR language</span>
          <select className="select" value={lang} onChange={(e) => setLang(e.target.value as OcrLang)} disabled={!ocr}>
            <option value="eng">English</option><option value="eng+fil">English + Filipino</option>
          </select></label>
      </div>
      <label className="mt-2 flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-1 h-5 w-5 accent-[var(--accent)]" checked={ack} onChange={(e) => setAck(e.target.checked)} />
        <span>I own this material or have permission to use it for my personal study. I understand imports stay on this device and must not be redistributed. <span className="text-muted">AFLR RPm does not upload your files.</span></span>
      </label>

      {error && <p className="mt-3 rounded-xl bg-danger-soft p-3 text-sm text-danger" role="alert">{error}</p>}
      {progress && (
        <div className="mt-3" aria-live="polite">
          <div className="mb-1 flex justify-between text-sm"><span>{progress.stage}</span>{progress.pages ? <span className="text-muted">{progress.page} / {progress.pages}</span> : null}</div>
          <ProgressBar value={progress.pages ? (((progress.page ?? 1) - 1 + (progress.fraction ?? 0)) / progress.pages) * 100 : 50} label="Import progress" />
        </div>
      )}
      <div className="mt-4 flex gap-2">
        <button className="btn btn-primary" onClick={run} disabled={!file || !ack || busy}>{busy ? <><Spinner size={16} /> Processing…</> : <><FileUp size={16} /> Extract questions</>}</button>
        {busy && <button className="btn" onClick={() => abort.current?.abort()}>Cancel</button>}
      </div>
    </Card>
  );
}

/* ---------------- Review ---------------- */

const PAGE_SIZE = 15;

function ImportReview({ record, onDeleted }: { record: ImportRecord; onDeleted: () => void }) {
  const toast = useToast();
  const { settings } = useApp();
  const { confirm, confirmNode } = useConfirm();
  const [tab, setTab] = useState<'questions' | 'text' | 'summary'>('questions');
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected' | 'flagged'>('all');
  const [page, setPage] = useState(0);
  const [list, setList] = useState<ImportCandidate[]>(record.candidateList ?? []);
  const [bank, setBank] = useState<Question[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => { setList(record.candidateList ?? []); }, [record.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { getAllQuestions().then(setBank); }, []);

  // Edits are written shortly after the last change, and at once when leaving the page.
  const unsaved = useRef<ImportCandidate[] | null>(null);
  const flush = useCallback(() => {
    clearTimeout(saveTimer.current);
    if (unsaved.current) void db.imports.update(record.id, { candidateList: unsaved.current });
    unsaved.current = null;
  }, [record.id]);
  const persist = (next: ImportCandidate[]) => {
    setList(next);
    unsaved.current = next;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flush, 400);
  };
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => { window.removeEventListener('pagehide', flush); flush(); };
  }, [flush]);
  const update = (key: string, patch: Partial<ImportCandidate>) => persist(list.map((c) => (c.key === key ? { ...c, ...patch } : c)));

  // Duplicate detection against the question bank and within this import.
  const dupes = useMemo(() => {
    const out = new Map<string, string>();
    if (!bank) return out;
    const bankSh = bank.filter((q) => q.importId !== record.id).map((q) => ({ q, sh: shingles(q.stem) }));
    const mine = list.map((c) => ({ c, sh: shingles(c.stem) }));
    mine.forEach(({ c, sh }, i) => {
      for (const b of bankSh) { const j = jaccard(sh, b.sh); if (j >= 0.6) { out.set(c.key, `Similar (${Math.round(j * 100)}%) to a question already in ${b.q.source === 'bank' ? 'the built-in bank' : 'your saved questions'}.`); return; } }
      for (let k = 0; k < i; k++) { const j = jaccard(sh, mine[k].sh); if (j >= 0.75) { out.set(c.key, `Similar (${Math.round(j * 100)}%) to item #${k + 1} in this file.`); return; } }
    });
    return out;
  }, [bank, list, record.id]);

  const filtered = list.filter((c) => filter === 'all' || (filter === 'flagged' ? c.flags.length > 0 || dupes.has(c.key) : c.decision === filter));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const shown = filtered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const counts = { approved: list.filter((c) => c.decision === 'approved').length, pending: list.filter((c) => c.decision === 'pending').length, saved: list.filter((c) => c.questionId).length };

  const valid = isSavable;

  async function saveApproved() {
    const toSave = list.filter((c) => c.decision === 'approved' && !c.questionId);
    const invalid = toSave.filter((c) => !valid(c));
    if (invalid.length) return toast(`${invalid.length} approved item(s) still need a question, two or more choices, an answer and a subject.`, 'error');
    if (!toSave.length) return toast('Approve some questions first.');
    clearTimeout(saveTimer.current); // an older copy of the list must not be written over the one saved here
    unsaved.current = null;
    const now = nowIso();
    const qs = toSave.map((c) => candidateToQuestion(c, record, now));
    const ids = new Map(toSave.map((c, i) => [c.key, qs[i].id]));
    const next = list.map((c) => (ids.has(c.key) ? { ...c, questionId: ids.get(c.key) } : c));
    await db.transaction('rw', db.questions, db.imports, async () => {
      await db.questions.bulkPut(qs);
      await db.imports.update(record.id, { candidateList: next, approved: next.filter((c) => c.questionId).length, status: 'reviewed' });
    });
    setList(next);
    invalidateQuestionCache();
    const unchecked = qs.filter((q) => q.status !== 'VERIFIED').length;
    toast(`${qs.length} questions saved.${unchecked ? ` ${unchecked} are marked “Review required” and are used in exams only if you allow unreviewed imports in Settings or verify them in Content Review.` : ''}`, 'success');
  }

  async function removeImport() {
    const ok = await confirm({ title: 'Delete this import?', body: 'Deletes the extracted text and its unsaved candidates. Questions you already saved are kept unless you also delete them below.', danger: true, confirmLabel: 'Delete import' });
    if (!ok) return;
    const alsoQs = counts.saved > 0 && await confirm({ title: 'Also delete saved questions?', body: `${counts.saved} questions from this file are in your question bank.`, danger: true, confirmLabel: 'Delete them too' });
    await db.transaction('rw', db.imports, db.questions, async () => {
      await db.imports.delete(record.id);
      if (alsoQs) await db.questions.where('importId').equals(record.id).delete();
    });
    invalidateQuestionCache(); invalidateKnowledge();
    toast('Import deleted.', 'success');
    onDeleted();
  }

  async function summarize() {
    setBusy('summary');
    try {
      const r = await summarizeText(record.fileName, record.pageTexts.join('\n\n'));
      // A summary that hit the length limit says so instead of ending mid-sentence.
      await db.imports.update(record.id, { summary: r.truncated ? `${finishedPart(r.content).text}\n\n_This summary reached the length limit, so the last part may be missing._` : r.content });
      setTab('summary');
    } catch (e) {
      toast(e instanceof AiError ? e.message : 'HIMMEL could not summarise this right now.', 'error');
    } finally { setBusy(null); }
  }
  async function makeCards() {
    setBusy('cards');
    try {
      const topic = `${record.fileName.replace(/\.[^.]+$/, '')}: ${record.summary?.slice(0, 300) ?? record.pageTexts.join(' ').slice(0, 300)}`;
      const r = await generateFlashcards(topic, undefined, 10);
      const now = Date.now();
      await db.flashcards.bulkPut(r.cards.map((c, i) => newCard({ id: `ai-${now}-${i}`, front: c.front, back: c.back, source: 'ai' })));
      toast(`${r.cards.length} AI flashcards added. They are AI-generated — double-check them.`, 'success');
    } catch (e) {
      toast(e instanceof AiError ? e.message : 'HIMMEL could not create flashcards right now.', 'error');
    } finally { setBusy(null); }
  }

  const cloudNote = settings.aiMode === 'local-only' ? 'Local AI Only is on: the text stays on this device.' : 'This sends up to 14,000 characters of the extracted text to the online AI provider (Groq or Gemini). Turn on Local AI Only in Settings to keep it on this device.';

  return (
    <>
      {!!record.warnings?.length && (
        <div className="mb-3 rounded-xl bg-warning-soft p-3 text-sm" role="note">
          {record.warnings.map((w) => <div key={w} className="flex gap-2"><AlertTriangle size={16} className="mt-0.5 shrink-0 text-warning" />{w}</div>)}
        </div>
      )}
      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-3">
          <Toggle checked={record.useInKnowledge} onChange={async (v) => { await db.imports.update(record.id, { useInKnowledge: v }); invalidateKnowledge(); }}
            label="Let HIMMEL use this reviewer when answering" description="Passages are labelled “unverified” in HIMMEL's sources. When HIMMEL is online, relevant passages are sent to the AI provider with your question." />
          <div className="ml-auto flex flex-wrap gap-2">
            <button className="btn" onClick={summarize} disabled={!!busy} title={cloudNote}>{busy === 'summary' ? <Spinner size={16} /> : <Bot size={16} />} Summarize with HIMMEL</button>
            <button className="btn" onClick={makeCards} disabled={!!busy} title={cloudNote}>{busy === 'cards' ? <Spinner size={16} /> : <Layers size={16} />} Flashcards</button>
            <button className="btn btn-danger" onClick={removeImport}><Trash2 size={16} /> Delete</button>
          </div>
        </div>
        <p className="mt-2 text-xs text-faint">{cloudNote}</p>
      </Card>

      <Tabs label="Import sections" value={tab} onChange={setTab} tabs={[
        { id: 'questions', label: `Questions (${list.length})` }, { id: 'text', label: 'Extracted text' }, { id: 'summary', label: 'Summary' },
      ]} />

      {tab === 'text' && (
        <Card>
          {record.pageTexts.map((t, i) => (
            <details key={i} className="border-b border-line py-2" open={i === 0}>
              <summary className="cursor-pointer text-sm font-semibold">Page {i + 1}</summary>
              <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap text-xs text-muted">{t || '(no text)'}</pre>
            </details>
          ))}
        </Card>
      )}
      {tab === 'summary' && (
        <Card>
          {record.summary ? (<><div className="mb-2 chip chip-warning">AI-generated summary — double-check against the source</div><Markdown text={record.summary} /></>)
            : <EmptyState icon={<Bot size={28} />} title="No summary yet" body="Ask HIMMEL to summarise the key concepts in this reviewer." action={<button className="btn btn-primary" onClick={summarize} disabled={!!busy}>Summarize</button>} />}
        </Card>
      )}
      {tab === 'questions' && (
        list.length === 0 ? (
          <EmptyState icon={<FileText size={28} />} title="No multiple-choice questions detected" body="The text is still saved — you can let HIMMEL use it, summarise it, or check the Extracted text tab. Numbered questions with lettered choices (A–D) are detected best." />
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <select className="select !w-auto max-w-full" value={filter} onChange={(e) => { setFilter(e.target.value as typeof filter); setPage(0); }} aria-label="Filter candidates">
                <option value="all">All ({list.length})</option><option value="pending">To review ({counts.pending})</option><option value="approved">Approved ({counts.approved})</option>
                <option value="rejected">Rejected</option><option value="flagged">Flagged</option>
              </select>
              <button className="btn btn-sm" onClick={() => persist(list.map((c) => (c.decision === 'pending' && c.confidence >= 0.8 && valid(c) && !dupes.has(c.key) ? { ...c, decision: 'approved' } : c)))}><CheckCheck size={14} /> Approve high-confidence</button>
              <button className="btn btn-sm" onClick={() => persist(list.map((c) => (c.decision === 'pending' && (c.confidence < 0.4 || dupes.has(c.key)) ? { ...c, decision: 'rejected' } : c)))}><X size={14} /> Reject low-confidence & duplicates</button>
              <button className="btn btn-primary ml-auto" onClick={saveApproved}><Check size={16} /> Save approved ({list.filter((c) => c.decision === 'approved' && !c.questionId).length})</button>
            </div>
            <p className="mb-3 text-xs text-muted">Check each question against your reviewer. Tick “I checked the answer” only when you are sure the key is correct — those become <b>Verified</b>. Others are saved as <b>Review required</b>. {counts.saved > 0 && <Link className="text-accent" to="/review?source=import">{counts.saved} saved — view in Content Review</Link>}</p>
            {counts.saved > 0 && (
              <div className="mb-3">
                <Link className="btn btn-sm" to={`/exams?mode=reviewer-import&import=${encodeURIComponent(record.id)}`} data-testid="exam-from-reviewer"><ClipboardCheck size={15} /> Create an exam from this reviewer</Link>
              </div>
            )}
            <ol className="flex flex-col gap-3">
              {shown.map((c) => <CandidateCard key={c.key} c={c} index={list.indexOf(c)} dupe={dupes.get(c.key)} onChange={(p) => update(c.key, p)} />)}
            </ol>
            {pages > 1 && (
              <div className="mt-4 flex items-center justify-center gap-2">
                <button className="btn btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
                <span className="text-sm text-muted">Page {page + 1} of {pages}</span>
                <button className="btn btn-sm" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button>
              </div>
            )}
          </>
        )
      )}
      {confirmNode}
    </>
  );
}

function CandidateCard({ c, index, dupe, onChange }: { c: ImportCandidate; index: number; dupe?: string; onChange: (p: Partial<ImportCandidate>) => void }) {
  const [open, setOpen] = useState(c.confidence < 0.8 && c.decision === 'pending');
  const subject = c.subject ? SUBJECT_MAP[c.subject] : null;
  const confCls = c.confidence >= 0.8 ? 'chip-success' : c.confidence >= 0.5 ? 'chip-warning' : 'chip-danger';
  const locked = !!c.questionId;
  return (
    <li className={cx('glass-soft p-3', c.decision === 'rejected' && 'opacity-60')}>
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="font-bold">#{index + 1}</span>
        <span className="text-muted">page {c.page}{c.number != null ? ` · item ${c.number}` : ''}</span>
        <span className={cx('chip', confCls)}>{Math.round(c.confidence * 100)}% confidence</span>
        {c.answerSource && <span className="chip chip-muted">answer from {c.answerSource === 'key' ? 'answer key' : c.answerSource === 'marked' ? 'marked choice' : 'answer line'}</span>}
        {locked && <span className="chip chip-success">Saved</span>}
        {c.decision === 'approved' && !locked && <span className="chip chip-success">Approved</span>}
        {c.decision === 'rejected' && <span className="chip chip-danger">Rejected</span>}
        <button className="link-tap ml-auto px-2 text-xs font-semibold text-accent" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Collapse' : 'Edit'}</button>
      </div>
      {!open ? (
        <div className="mt-2 text-sm">
          <p className="font-medium">{c.stem}</p>
          <ul className="mt-1 grid grid-cols-1 gap-0.5 text-muted sm:grid-cols-2">{c.choices.map((ch, i) => <li key={i} className={i === c.answer ? 'font-semibold text-success' : ''}>{LETTERS[i]}. {ch}</li>)}</ul>
        </div>
      ) : (
        <fieldset className="mt-2 grid grid-cols-1 gap-2" disabled={locked}>
          <label><span className="label">Question</span><textarea className="textarea min-h-20" value={c.stem} onChange={(e) => onChange({ stem: e.target.value })} /></label>
          {c.choices.map((ch, i) => (
            <div key={i} className="flex items-center gap-2">
              <label className="flex shrink-0 items-center gap-1 text-sm font-bold"><input type="radio" name={`ans-${c.key}`} checked={c.answer === i} onChange={() => onChange({ answer: i })} className="h-4 w-4 accent-[var(--accent)]" aria-label={`Choice ${LETTERS[i]} is correct`} />{LETTERS[i]}</label>
              <input className="input" value={ch} onChange={(e) => onChange({ choices: c.choices.map((x, k) => (k === i ? e.target.value : x)) })} aria-label={`Choice ${LETTERS[i]}`} />
              <button className="btn btn-ghost btn-icon" onClick={() => onChange({ choices: c.choices.filter((_, k) => k !== i), answer: c.answer == null ? null : c.answer === i ? null : c.answer > i ? c.answer - 1 : c.answer })} aria-label={`Remove choice ${LETTERS[i]}`}><X size={14} /></button>
            </div>
          ))}
          {c.choices.length < 5 && <button className="btn btn-sm self-start" onClick={() => onChange({ choices: [...c.choices, ''] })}>Add choice</button>}
          <label><span className="label">Explanation (optional)</span><textarea className="textarea min-h-16" value={c.explanation} onChange={(e) => onChange({ explanation: e.target.value })} /></label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label><span className="label">Subject</span><select className="select" value={c.subject ?? ''} onChange={(e) => onChange({ subject: (e.target.value || null) as SubjectId | null, topic: null })}><option value="">Choose…</option>{SUBJECTS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <label><span className="label">Topic</span><select className="select" value={c.topic ?? ''} onChange={(e) => onChange({ topic: e.target.value || null })} disabled={!subject}><option value="">Imported (no topic)</option>{subject?.topics.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}</select></label>
            <label><span className="label">Difficulty</span><select className="select" value={c.difficulty} onChange={(e) => onChange({ difficulty: e.target.value as Difficulty })}><option value="easy">Easy</option><option value="moderate">Moderate</option><option value="difficult">Difficult</option></select></label>
          </div>
        </fieldset>
      )}
      {(c.flags.length > 0 || dupe) && (
        <ul className="mt-2 flex flex-col gap-0.5 text-xs text-warning">
          {dupe && <li className="flex gap-1"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{dupe}</li>}
          {c.flags.map((f) => <li key={f} className="flex gap-1"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{f}</li>)}
        </ul>
      )}
      {!locked && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="mr-auto flex items-center gap-2 text-xs"><input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={c.answerChecked} onChange={(e) => onChange({ answerChecked: e.target.checked })} />I checked the answer is correct</label>
          <button className={cx('btn btn-sm', c.decision === 'rejected' && 'btn-danger')} onClick={() => onChange({ decision: c.decision === 'rejected' ? 'pending' : 'rejected' })}><X size={14} /> {c.decision === 'rejected' ? 'Rejected' : 'Reject'}</button>
          <button className={cx('btn btn-sm', c.decision === 'approved' && 'btn-primary')} onClick={() => onChange({ decision: c.decision === 'approved' ? 'pending' : 'approved' })}><Check size={14} /> {c.decision === 'approved' ? 'Approved' : 'Approve'}</button>
        </div>
      )}
    </li>
  );
}
