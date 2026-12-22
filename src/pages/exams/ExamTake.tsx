import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, Bookmark, BookmarkCheck, CheckCircle2, ChevronLeft, ChevronRight, Clock, Flag, Grid3x3, Send, XCircle } from 'lucide-react';
import { db } from '@/db/db';
import { attemptQuestions, isScored, saveProgress, submitAttempt } from '@/lib/exam/service';
import { SUBJECT_MAP } from '@/data/subjects';
import { Card, Dialog, Spinner, StatusBadge, useToast } from '@/components/ui';
import { toggleBookmark } from '@/lib/userdata';
import { cx, formatDuration, LETTERS } from '@/lib/utils';
import type { ExamAttempt, Question } from '@/types';
import { AuditBadge } from '@/components/QuestionAudit';
import { ImportedExplanation, ReviewerItemChips, isImported } from './ReviewerItemInfo';

export default function ExamTake() {
  const { attemptId = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [attempt, setAttempt] = useState<ExamAttempt | null>(null);
  const [questions, setQuestions] = useState<Map<string, Question>>(new Map());
  const [loading, setLoading] = useState(true);
  const [navOpen, setNavOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [bookmarks, setBookmarks] = useState<Set<string>>(new Set());
  const elapsedRef = useRef(0);
  const [elapsed, setElapsed] = useState(0);
  const submittedRef = useRef(false);
  const saveFailed = useRef(false);
  const stemRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let cancel = false;
    (async () => {
      const a = await db.attempts.get(attemptId);
      if (!a) { setLoading(false); return; }
      if (a.status === 'submitted') { navigate(`/exams/results/${a.id}`, { replace: true }); return; }
      const qs = await attemptQuestions(a);
      const bm = await db.bookmarks.where('type').equals('question').primaryKeys();
      if (cancel) return;
      elapsedRef.current = a.elapsedMs;
      setElapsed(a.elapsedMs);
      setAttempt(a);
      setQuestions(new Map(qs.map((q) => [q.id, q])));
      setBookmarks(new Set(bm.map((k) => String(k).replace(/^question:/, ''))));
      setLoading(false);
    })();
    return () => { cancel = true; };
  }, [attemptId, navigate]);

  const limitMs = attempt?.config.timeLimitMinutes ? attempt.config.timeLimitMinutes * 60_000 : null;
  const remaining = limitMs != null ? Math.max(0, limitMs - elapsed) : null;

  const doSubmit = useCallback(async (auto = false) => {
    if (!attempt || submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    try {
      // Everything on screen, in case an earlier autosave could not be written.
      await saveProgress(attempt.id, { answers: attempt.answers, marked: attempt.marked, currentIndex: attempt.currentIndex, elapsedMs: elapsedRef.current });
      await submitAttempt(attempt.id);
      if (auto) toast("Time's up! Your exam was submitted automatically.");
      navigate(`/exams/results/${attempt.id}`, { replace: true });
    } catch (e) {
      submittedRef.current = false;
      setSubmitting(false);
      toast(`Could not submit: ${e instanceof Error ? e.message : e}`, 'error');
    }
  }, [attempt, navigate, toast]);

  // Timer: counts while the exam screen is visible; persisted every 5 s (resume-safe).
  useEffect(() => {
    if (!attempt) return;
    let last = Date.now();
    let sinceSave = 0;
    const id = setInterval(() => {
      const now = Date.now();
      const dt = now - last;
      last = now;
      if (document.visibilityState !== 'visible' || dt > 15_000) return;
      elapsedRef.current += dt;
      sinceSave += dt;
      setElapsed(elapsedRef.current);
      if (sinceSave >= 5000) { sinceSave = 0; void saveProgress(attempt.id, { elapsedMs: elapsedRef.current }); }
    }, 1000);
    const onHide = () => { if (document.visibilityState === 'hidden') void saveProgress(attempt.id, { elapsedMs: elapsedRef.current }); };
    document.addEventListener('visibilitychange', onHide);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onHide); void saveProgress(attempt.id, { elapsedMs: elapsedRef.current }); };
  }, [attempt?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (remaining === 0 && attempt && !submittedRef.current) void doSubmit(true);
  }, [remaining, attempt, doSubmit]);

  const update = useCallback((patch: Partial<Pick<ExamAttempt, 'answers' | 'marked' | 'currentIndex'>>) => {
    setAttempt((a) => {
      if (!a) return a;
      const next = { ...a, ...patch };
      saveProgress(a.id, { ...patch, elapsedMs: elapsedRef.current }).then(() => { saveFailed.current = false; }, (e) => {
        console.error('Exam autosave failed', e);
        if (!saveFailed.current) toast('Your last answer could not be saved: this device may be out of storage. Keep this page open, free some space, then submit.', 'error');
        saveFailed.current = true;
      });
      return next;
    });
  }, [toast]);

  const idx = attempt?.currentIndex ?? 0;
  const qid = attempt?.questionIds[idx];
  const q = qid ? questions.get(qid) : undefined;
  const order = attempt?.choiceOrder[idx] ?? [0, 1, 2, 3];
  const chosen = attempt?.answers[idx] ?? null;
  const feedback = !!attempt?.config.instantFeedback && chosen != null;

  const go = useCallback((i: number) => {
    if (!attempt) return;
    const n = Math.max(0, Math.min(attempt.questionIds.length - 1, i));
    update({ currentIndex: n });
    setNavOpen(false);
    requestAnimationFrame(() => stemRef.current?.focus());
  }, [attempt, update]);

  const choose = useCallback((orig: number) => {
    if (!attempt) return;
    if (attempt.config.instantFeedback && attempt.answers[idx] != null) return; // locked after feedback
    const answers = attempt.answers.slice();
    answers[idx] = answers[idx] === orig && !attempt.config.instantFeedback ? null : orig;
    update({ answers });
  }, [attempt, idx, update]);

  const toggleMark = useCallback(() => {
    if (!attempt) return;
    const marked = attempt.marked.slice();
    marked[idx] = !marked[idx];
    update({ marked });
  }, [attempt, idx, update]);

  // Keyboard shortcuts: A–D / 1–4 choose, ←/→ navigate, M mark.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (confirmOpen || navOpen || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      const k = e.key.toLowerCase();
      const pos = ['a', 'b', 'c', 'd', 'e'].indexOf(k) >= 0 ? ['a', 'b', 'c', 'd', 'e'].indexOf(k) : ['1', '2', '3', '4', '5'].indexOf(k);
      if (pos >= 0 && order[pos] != null) { e.preventDefault(); choose(order[pos]); }
      else if (e.key === 'ArrowRight') go(idx + 1);
      else if (e.key === 'ArrowLeft') go(idx - 1);
      else if (k === 'm') toggleMark();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [order, choose, go, idx, toggleMark, confirmOpen, navOpen]);

  const counts = useMemo(() => {
    if (!attempt) return { answered: 0, marked: 0, unanswered: 0 };
    const answered = attempt.answers.filter((x) => x != null).length;
    return { answered, marked: attempt.marked.filter(Boolean).length, unanswered: attempt.questionIds.length - answered };
  }, [attempt]);

  if (loading) return <div className="flex items-center gap-2 p-6 text-muted"><Spinner /> Loading exam…</div>;
  if (!attempt) return <Card><p>This exam could not be found on this device.</p></Card>;
  if (!q) return <Card><p>This question is no longer available in the question bank. {idx < attempt.questionIds.length - 1
    ? <button className="btn btn-sm" onClick={() => go(idx + 1)}>Skip</button>
    : <button className="btn btn-sm btn-primary" disabled={submitting} onClick={() => doSubmit(false)}>Submit exam</button>}</p></Card>;

  const total = attempt.questionIds.length;
  const reviewerMode = attempt.config.mode === 'reviewer-import';
  const practice = !isScored(attempt);
  const low = remaining != null && remaining < 5 * 60_000;

  const Navigator = (
    <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8 xl:grid-cols-6" role="group" aria-label="Question navigator">
      {attempt.questionIds.map((id, i) => {
        const ans = attempt.answers[i] != null;
        const mk = attempt.marked[i];
        const qq = questions.get(id);
        const wrong = attempt.config.instantFeedback && ans && qq && attempt.answers[i] !== qq.answer;
        return (
          <button key={id} onClick={() => go(i)} aria-label={`Question ${i + 1}${ans ? ', answered' : ''}${mk ? ', marked for review' : ''}`} aria-current={i === idx ? 'step' : undefined}
            className={cx('relative h-9 rounded-lg border text-xs font-semibold', i === idx ? 'border-accent bg-brand text-white' : wrong ? 'border-transparent bg-danger-soft text-danger' : ans ? 'border-transparent bg-accent-soft text-accent' : 'border-line bg-surface-soft text-muted')}>
            {i + 1}
            {mk && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-warning" aria-hidden />}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4">
      <h1 className="sr-only">{attempt.config.title}</h1>
      <div className="glass exam-bar sticky top-[5.25rem] z-20 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{attempt.config.title}</div>
          <div className="text-xs text-muted">Question {idx + 1} of {total} · {counts.answered} answered{counts.marked ? ` · ${counts.marked} marked` : ''}</div>
        </div>
        {/* Said once a minute near the end, not every second. */}
        <span className="sr-only" role="status">{low && remaining != null ? `${Math.ceil(remaining / 60_000)} ${Math.ceil(remaining / 60_000) === 1 ? 'minute' : 'minutes'} left` : ''}</span>
        <div className="flex items-center gap-2">
          <span className={cx('chip', low ? 'chip-danger' : 'chip-muted')} role="timer" aria-live="off">
            <Clock size={13} aria-hidden /> {remaining != null ? formatDuration(remaining) : formatDuration(elapsed)}
          </span>
          <button className="btn btn-sm xl:hidden" onClick={() => setNavOpen(true)} aria-label="Open question navigator"><Grid3x3 size={15} /></button>
          <button className="btn btn-sm btn-primary" onClick={() => setConfirmOpen(true)} disabled={submitting}><Send size={15} /> Submit</button>
        </div>
      </div>
      {practice && (
        <p role="note" className="flex gap-2 rounded-2xl border border-[var(--warning)] bg-[var(--warning-soft)] px-4 py-2.5 text-sm" data-testid="practice-banner">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[var(--warning)]" aria-hidden />
          <span><b>Unscored practice.</b> Some answer keys here were not verified and may be wrong. This attempt has no pass or fail and is not counted in your scores.</span>
        </p>
      )}
      <div className="h-1 overflow-hidden rounded-full bg-surface-soft" aria-hidden><div className="h-full bg-brand transition-all" style={{ width: `${((idx + 1) / total) * 100}%` }} /></div>

      <div className="grid gap-4 xl:grid-cols-[1fr_17rem]">
        <Card className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="chip">{SUBJECT_MAP[q.subject].short}</span>
            <span className="chip chip-wrap chip-muted">{q.topic}</span>
            <span className="chip chip-muted capitalize">{q.difficulty}</span>
            {q.source !== 'bank' && <span className="chip chip-warning">Imported</span>}
            <ReviewerItemChips q={q} />
          </div>
          <h2 ref={stemRef} tabIndex={-1} className="text-lg font-semibold leading-relaxed outline-none sm:text-xl">
            <span className="sr-only">Question {idx + 1}. </span>{q.stem}
          </h2>
          <div className="flex flex-col gap-2.5" role="radiogroup" aria-label="Answer choices">
            {order.map((orig, pos) => {
              const selected = chosen === orig;
              const isKey = orig === q.answer;
              const state = feedback ? (isKey ? 'correct' : selected ? 'wrong' : 'idle') : selected ? 'selected' : 'idle';
              return (
                <button key={orig} role="radio" aria-checked={selected} onClick={() => choose(orig)} disabled={feedback && !selected && !isKey ? false : undefined}
                  className={cx('flex min-h-12 items-start gap-3 rounded-2xl border px-4 py-3 text-left transition-colors',
                    state === 'selected' && 'border-accent bg-accent-soft',
                    state === 'correct' && 'border-success bg-success-soft',
                    state === 'wrong' && 'border-danger bg-danger-soft',
                    state === 'idle' && 'border-line bg-surface-soft hover:border-line-strong hover:bg-accent-soft')}>
                  <span className={cx('grid h-7 w-7 shrink-0 place-items-center rounded-lg text-sm font-bold', selected || state === 'correct' ? 'bg-brand text-white' : 'bg-surface text-muted')}>{LETTERS[pos]}</span>
                  <span className="pt-0.5">{q.choices[orig]}</span>
                  {state === 'correct' && <CheckCircle2 size={18} className="ml-auto mt-1 shrink-0 text-success" aria-label="Correct answer" />}
                  {state === 'wrong' && <XCircle size={18} className="ml-auto mt-1 shrink-0 text-danger" aria-label="Your answer (incorrect)" />}
                </button>
              );
            })}
          </div>

          {feedback && (
            <div className={cx('rounded-2xl p-4 text-sm', chosen === q.answer ? 'bg-success-soft' : 'bg-danger-soft')} role="status">
              <div className="mb-1 font-semibold">{chosen === q.answer ? 'Correct! 🎉' : `Not quite — the answer is ${LETTERS[order.indexOf(q.answer)]}.`}</div>
              {isImported(q)
                ? <ImportedExplanation q={q} keyNote={attempt.keyNotes?.[q.id]} />
                : <p className="text-ink">{q.explanation}</p>}
              {q.distractorRationale && <p className="mt-2 text-muted"><b>Why not the others:</b> {q.distractorRationale}</p>}
              {!reviewerMode && <div className="mt-2 flex flex-wrap gap-1.5"><StatusBadge status={q.status} /><AuditBadge q={q} /></div>}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <div className="flex gap-2">
              <button className={cx('btn btn-sm', attempt.marked[idx] && 'bg-warning-soft text-warning')} onClick={toggleMark} aria-pressed={attempt.marked[idx]}>
                <Flag size={15} /> {attempt.marked[idx] ? 'Marked' : 'Mark for review'}
              </button>
              <button className="btn btn-sm" aria-label="Save this question" aria-pressed={bookmarks.has(q.id)} onClick={async () => {
                const on = await toggleBookmark('question', q.id);
                setBookmarks((s) => { const n = new Set(s); if (on) n.add(q.id); else n.delete(q.id); return n; });
              }}>{bookmarks.has(q.id) ? <BookmarkCheck size={15} className="text-accent" /> : <Bookmark size={15} />}<span className="hidden sm:inline">Save</span></button>
            </div>
            <div className="flex gap-2">
              <button className="btn" onClick={() => go(idx - 1)} disabled={idx === 0}><ChevronLeft size={16} /> Previous</button>
              {idx < total - 1
                ? <button className="btn btn-primary" onClick={() => go(idx + 1)}>Next <ChevronRight size={16} /></button>
                : <button className="btn btn-primary" onClick={() => setConfirmOpen(true)}>Finish <Send size={15} /></button>}
            </div>
          </div>
          <p className="hidden text-xs text-faint sm:block">Shortcuts: A–D or 1–4 to answer · ← → to move · M to mark. Answers save automatically.</p>
        </Card>

        <aside className="hidden xl:block">
          <Card className="sticky top-40">
            <h3 className="mb-3 text-sm font-semibold">Questions</h3>
            {Navigator}
            <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted">
              <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-accent-soft" /> Answered</span>
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-warning" /> Marked</span>
            </div>
          </Card>
        </aside>
      </div>

      <Dialog open={navOpen} onClose={() => setNavOpen(false)} title="Jump to question">{Navigator}</Dialog>

      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Submit examination?" size="sm"
        footer={<><button className="btn" onClick={() => setConfirmOpen(false)}>Keep answering</button>
          <button className="btn btn-primary" disabled={submitting} onClick={() => doSubmit(false)}>{submitting ? 'Scoring…' : 'Submit now'}</button></>}>
        <ul className="flex flex-col gap-1.5 text-sm">
          <li>Answered: <b>{counts.answered}</b> of {total}</li>
          {counts.unanswered > 0 && <li className="flex items-center gap-1.5 text-warning"><AlertTriangle size={15} /> {counts.unanswered} unanswered (scored as incorrect)</li>}
          {counts.marked > 0 && <li className="flex items-center gap-1.5 text-warning"><Flag size={15} /> {counts.marked} marked for review</li>}
        </ul>
      </Dialog>
    </div>
  );
}
