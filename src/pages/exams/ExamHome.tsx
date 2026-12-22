import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ClipboardCheck, FileStack, History, PlayCircle, Sparkles, Trash2 } from 'lucide-react';
import { db } from '@/db/db';
import { SUBJECTS, SUBJECT_MAP } from '@/data/subjects';
import { Card, NumberField, PageHeader, Toggle, useConfirm, useToast } from '@/components/ui';
import { MODE_INFO, defaultConfig, mockBoardDistribution } from '@/lib/exam/generator';
import { abandonAttempt, createAttempt, isScored } from '@/lib/exam/service';
import { scoreText } from '@/lib/exam/scoring';
import { checkReviewerConfig } from '@/lib/exam/reviewer';
import { ReviewerExamSetup, useReviewerPool } from './ReviewerExamSetup';
import { useApp } from '@/state/AppState';
import { cx, formatDate, formatDuration } from '@/lib/utils';
import type { Difficulty, ExamConfig, ExamMode, SubjectId } from '@/types';

const MODES: ExamMode[] = ['mock-board', 'random', 'subject', 'topic', 'reviewer-import', 'weakness', 'difficult', 'sequential', 'custom'];
const DIFFS: Difficulty[] = ['easy', 'moderate', 'difficult'];

export default function ExamHome() {
  const [params] = useSearchParams();
  const { settings } = useApp();
  const navigate = useNavigate();
  const toast = useToast();
  const { confirm, confirmNode } = useConfirm();
  const initialMode = (MODES.includes(params.get('mode') as ExamMode) ? params.get('mode') : 'mock-board') as ExamMode;
  const [config, setConfig] = useState<ExamConfig>(() => {
    const c = withPrefs(defaultConfig(initialMode));
    const importId = params.get('import');
    return c.mode === 'reviewer-import' && importId ? { ...c, importIds: [importId] } : c;
  });
  const [busy, setBusy] = useState(false);
  const reviewer = useReviewerPool(config);
  const isReviewer = config.mode === 'reviewer-import';

  function withPrefs(c: ExamConfig): ExamConfig {
    // Reviewer Import exams keep each item's original choice order and use only imported questions.
    if (c.mode === 'reviewer-import') return c;
    return { ...c, shuffleChoices: settings.shuffleChoices, includeImported: settings.includeUnreviewedImports };
  }

  useEffect(() => {
    const subject = params.get('subject') as SubjectId | null;
    if (subject && SUBJECT_MAP[subject]) setConfig((c) => ({ ...c, subjects: [subject], title: `${SUBJECT_MAP[subject].name} Exam` }));
  }, [params]);

  const attempts = useLiveQuery(() => db.attempts.orderBy('startedAt').reverse().toArray(), [], []);
  const inProgress = attempts.filter((a) => a.status === 'in-progress');
  const history = attempts.filter((a) => a.status === 'submitted');

  const set = useCallback((patch: Partial<ExamConfig>) => setConfig((c) => ({ ...c, ...patch })), []);
  const pickMode = (mode: ExamMode) => setConfig(withPrefs(defaultConfig(mode)));
  const toggleIn = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  const topicOptions = useMemo(() => {
    const subs = config.subjects.length ? config.subjects : SUBJECTS.map((s) => s.id);
    return subs.flatMap((s) => SUBJECT_MAP[s].topics.map((t) => ({ subject: s, topic: t.name })));
  }, [config.subjects]);

  const distTotal = Object.values(config.distribution ?? {}).reduce((a, b) => a + (b ?? 0), 0);

  async function start() {
    setBusy(true);
    try {
      let cfg = config;
      if (cfg.mode === 'custom' && distTotal > 0) cfg = { ...cfg, count: distTotal };
      if (cfg.mode === 'topic' && !cfg.topics.length) { toast('Choose at least one topic.', 'error'); return; }
      if (cfg.mode === 'subject' && cfg.subjects.length !== 1) { toast('Choose one subject.', 'error'); return; }
      if (cfg.mode === 'reviewer-import') {
        const problem = checkReviewerConfig(cfg, reviewer.available);
        if (problem) { toast(problem, 'error'); return; }
      }
      const { attempt, warnings } = await createAttempt(cfg);
      warnings.forEach((w) => toast(w));
      if (attempt) navigate(`/exams/take/${attempt.id}`);
    } finally {
      setBusy(false);
    }
  }

  const showSubjects = ['random', 'difficult', 'custom', 'topic', 'sequential', 'weakness'].includes(config.mode);
  const showTopics = config.mode === 'topic' || config.mode === 'custom';
  const showDiffs = ['random', 'custom', 'topic', 'subject', 'sequential'].includes(config.mode);

  return (
    <>
      <PageHeader eyebrow="Examination generator" title="Examinations" subtitle="Practice exams are generated and scored entirely on this device — they work offline." />
      {inProgress.length > 0 && (
        <Card className="mb-4">
          <h2 className="section-title mb-2">Continue where you left off</h2>
          <ul className="flex flex-col gap-2">
            {inProgress.map((a) => (
              <li key={a.id} className="glass-soft flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="min-w-0">
                  <div className="font-semibold">{a.config.title}</div>
                  <div className="text-xs text-muted">{a.answers.filter((x) => x != null).length}/{a.questionIds.length} answered · started {formatDate(a.startedAt, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</div>
                </div>
                <div className="flex gap-2">
                  <button className="btn btn-sm btn-ghost" aria-label="Discard exam" onClick={async () => { if (await confirm({ title: 'Discard this exam?', body: 'Your answers so far will not be scored.', confirmLabel: 'Discard', danger: true })) await abandonAttempt(a.id); }}><Trash2 size={15} /></button>
                  <Link className="btn btn-sm btn-primary" to={`/exams/take/${a.id}`}><PlayCircle size={15} /> Resume</Link>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <div className="grid grid-cols-1 content-start gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Examination type" data-tour="exam-modes">
          {MODES.map((m) => (
            <button key={m} role="radio" aria-checked={config.mode === m} onClick={() => pickMode(m)} data-mode={m}
              className={cx('glass glass-interactive p-4 text-left', m === 'reviewer-import' && 'exam-mode-new', config.mode === m && 'ring-2 ring-accent shadow-[var(--shadow-glow)]')}>
              {m === 'reviewer-import' ? (
                <>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <FileStack size={20} className="shrink-0 text-accent" aria-hidden />
                    <span className="chip shrink-0 text-xs"><Sparkles size={12} aria-hidden /> New</span>
                  </div>
                  <div className="font-semibold">{MODE_INFO[m].label}</div>
                </>
              ) : <div className="font-semibold">{MODE_INFO[m].label}</div>}
              <div className="mt-1 text-sm text-muted">{MODE_INFO[m].description}</div>
            </button>
          ))}
        </div>

        <Card className="flex flex-col gap-4 self-start xl:sticky xl:top-24">
          <h2 className="section-title">{MODE_INFO[config.mode].label}</h2>
          <div>
            <label className="label" htmlFor="exam-title">Title</label>
            <input id="exam-title" className="input" value={config.title} onChange={(e) => set({ title: e.target.value })} maxLength={80} />
          </div>
          {isReviewer && <ReviewerExamSetup config={config} set={set} pool={reviewer} />}
          {!isReviewer && <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="exam-count">Questions</label>
              <NumberField id="exam-count" min={1} max={500} value={config.mode === 'custom' && distTotal ? distTotal : config.count}
                disabled={config.mode === 'custom' && distTotal > 0} onChange={(v) => set({ count: v })} />
            </div>
            <div>
              <label className="label" htmlFor="exam-time">Time limit (min)</label>
              <input id="exam-time" type="number" inputMode="numeric" min={0} max={600} className="input" placeholder="No limit" value={config.timeLimitMinutes ?? ''}
                onChange={(e) => set({ timeLimitMinutes: e.target.value === '' || Number(e.target.value) <= 0 ? null : Math.min(600, Number(e.target.value)) })} />
            </div>
          </div>}

          {config.mode === 'mock-board' && (
            <div className="glass-soft p-3 text-sm">
              <div className="mb-1 font-semibold">Distribution (PRC weights)</div>
              <ul className="grid grid-cols-2 gap-1 text-muted">
                {Object.entries(mockBoardDistribution(config.count)).map(([s, n]) => <li key={s}>{SUBJECT_MAP[s as SubjectId].short}: <b className="text-ink">{n}</b></li>)}
              </ul>
              <p className="mt-2 text-xs text-muted">Passing follows RA 10029 §18: weighted average ≥ 75% and no subject below 60%. The real exam is 3 hours per subject; the full mock uses one combined timer. The mock uses only built-in questions whose answer was verified against a reference or by calculation. It is practice, not an official PRC examination.</p>
            </div>
          )}

          {config.mode === 'subject' && (
            <fieldset>
              <legend className="label">Subject</legend>
              <div className="grid grid-cols-2 gap-2">
                {SUBJECTS.map((s) => (
                  <button key={s.id} className={cx('btn btn-sm', config.subjects[0] === s.id && 'bg-brand text-white')} aria-pressed={config.subjects[0] === s.id}
                    onClick={() => set({ subjects: [s.id], title: `${s.name} Exam` })}>{s.short}</button>
                ))}
              </div>
            </fieldset>
          )}

          {showSubjects && (
            <fieldset>
              <legend className="label">Subjects {config.subjects.length ? '' : '(all)'}</legend>
              <div className="grid grid-cols-2 gap-2">
                {SUBJECTS.map((s) => (
                  <button key={s.id} className={cx('btn btn-sm', config.subjects.includes(s.id) && 'bg-brand text-white')} aria-pressed={config.subjects.includes(s.id)}
                    onClick={() => set({ subjects: toggleIn(config.subjects, s.id), topics: [] })}>{s.short}</button>
                ))}
              </div>
            </fieldset>
          )}

          {showTopics && (
            <fieldset>
              <legend className="label">Topics {config.topics.length ? `(${config.topics.length})` : config.mode === 'custom' ? '(all)' : ''}</legend>
              <div className="scrollbar-thin flex max-h-56 flex-col gap-1 overflow-y-auto pr-1">
                {topicOptions.map(({ subject, topic }) => (
                  <label key={subject + topic} className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-accent-soft">
                    <input type="checkbox" className="mt-1" checked={config.topics.includes(topic)} onChange={() => set({ topics: toggleIn(config.topics, topic) })} />
                    <span>{topic} <span className="text-xs text-faint">· {SUBJECT_MAP[subject].short}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {config.mode === 'custom' && (
            <fieldset>
              <legend className="label">Subject distribution (optional)</legend>
              <div className="grid grid-cols-2 gap-2">
                {SUBJECTS.map((s) => (
                  <label key={s.id} className="text-xs text-muted">{s.short}
                    <input type="number" min={0} max={300} className="input mt-1" value={config.distribution?.[s.id] ?? ''} placeholder="0"
                      onChange={(e) => set({ distribution: { ...config.distribution, [s.id]: Math.max(0, Number(e.target.value) || 0) } })} />
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {showDiffs && (
            <fieldset>
              <legend className="label">Difficulty {config.difficulties.length ? '' : '(all)'}</legend>
              <div className="grid grid-cols-3 gap-2">
                {DIFFS.map((d) => (
                  <button key={d} className={cx('btn btn-sm capitalize', config.difficulties.includes(d) && 'bg-brand text-white')} aria-pressed={config.difficulties.includes(d)}
                    onClick={() => set({ difficulties: toggleIn(config.difficulties, d) })}>{d}</button>
                ))}
              </div>
            </fieldset>
          )}

          {config.mode !== 'mock-board' && config.scored !== false && (!isReviewer || reviewer.list.sources.length > 0) && (
            <div>
              <label className="label" htmlFor="exam-pass">Passing threshold: {config.passingPercent}%</label>
              <input id="exam-pass" type="range" min={50} max={95} step={5} className="w-full accent-[var(--accent)]" value={config.passingPercent} onChange={(e) => set({ passingPercent: Number(e.target.value) })} />
            </div>
          )}
          <div className="border-t border-line pt-2">
            {!isReviewer && <Toggle label="Shuffle answer choices" checked={config.shuffleChoices} onChange={(v) => set({ shuffleChoices: v })} />}
            {config.mode !== 'mock-board' && <Toggle label="Practice mode" description="Show the answer and explanation right after each item." checked={config.instantFeedback} onChange={(v) => set({ instantFeedback: v })} />}
            {!isReviewer && <Toggle label="Include my imported questions" description="Adds reviewed questions from your uploaded reviewers." checked={config.includeImported} onChange={(v) => set({ includeImported: v })} />}
            {isReviewer && <p className="mt-2 text-xs text-muted">Questions, choices, answer keys and explanations are used exactly as saved from your reviewers, in their original choice order. No AI is used and nothing from the built-in bank is added.</p>}
          </div>
          <button className="btn btn-primary w-full" onClick={start} disabled={busy || (isReviewer && (reviewer.loading || reviewer.available === 0 || !reviewer.chosen.length))} data-tour="exam-start">
            <ClipboardCheck size={18} /> {busy ? 'Preparing…' : isReviewer && config.scored === false ? 'Start unscored practice' : 'Start examination'}
          </button>
        </Card>
      </div>

      <Card className="mt-4">
        <h2 className="section-title mb-3 flex items-center gap-2"><History size={18} /> Examination history</h2>
        {history.length === 0 ? <p className="text-sm text-muted">Your submitted exams will appear here.</p> : (
          <div className="relative overflow-x-auto" role="region" aria-label="Examination history" tabIndex={0}>
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead className="text-xs text-muted"><tr><th className="py-2 pr-3">Exam</th><th className="pr-3">Date</th><th className="pr-3">Items</th><th className="pr-3">Time</th><th className="pr-3">Score</th><th><span className="sr-only">Open</span></th></tr></thead>
              <tbody>
                {history.map((a) => (
                  <tr key={a.id} className="border-t border-line">
                    <td className="py-2 pr-3 font-medium">{a.config.title}</td>
                    <td className="pr-3 text-muted">{formatDate(a.submittedAt)}</td>
                    <td className="pr-3">{a.result?.total}</td>
                    <td className="pr-3 text-muted">{formatDuration(a.elapsedMs)}</td>
                    <td className="pr-3">{isScored(a)
                      ? <span className={a.result?.passed ? 'chip chip-success' : 'chip chip-danger'}>{scoreText(a)}</span>
                      : <span className="chip chip-muted" title="Unscored practice: not counted">{Math.round(a.result?.percent ?? 0)}% · Practice</span>}</td>
                    <td><Link className="link-tap text-sm font-semibold text-accent" to={`/exams/results/${a.id}`}>Review</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {confirmNode}
    </>
  );
}
