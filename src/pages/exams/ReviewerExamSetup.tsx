import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, FileText, Info, Upload } from 'lucide-react';
import { db } from '@/db/db';
import { applyOverride } from '@/db/content';
import { SUBJECT_MAP } from '@/data/subjects';
import { Toggle } from '@/components/ui';
import { eligiblePool, listReviewerSources, type ReviewerSource, type SourceList } from '@/lib/exam/reviewer';
import { cx, formatDate } from '@/lib/utils';
import type { ExamConfig, Question, SubjectId } from '@/types';

export interface ReviewerPool {
  loading: boolean;
  /** Reading the local reviewer records failed (damaged database); nothing is offered. */
  failed: boolean;
  list: SourceList;
  /** The chosen reviewers that still exist. */
  chosen: ReviewerSource[];
  /** Questions available with the current settings. */
  available: number;
}

const EMPTY: SourceList = { sources: [], emptyImports: 0, orphanQuestions: 0 };

/** Live view of the saved reviewer questions: a newly saved import appears without reloading. */
export function useReviewerPool(config: ExamConfig): ReviewerPool {
  const data = useLiveQuery(async () => {
    try {
      const [imports, qs, overrides] = await Promise.all([
        db.imports.toArray(),
        db.questions.where('source').equals('import').toArray(),
        db.reviewOverrides.toArray(),
      ]);
      const byId = new Map(overrides.map((o) => [o.questionId, o]));
      const questions: Question[] = qs.map((q) => applyOverride(q, byId.get(q.id)));
      return { imports: imports as unknown[], questions, failed: false };
    } catch (err) {
      console.warn('Reviewer Import Examination: could not read the saved reviewers', err);
      return { imports: [] as unknown[], questions: [] as Question[], failed: true };
    }
  }, []);
  return useMemo(() => {
    if (!data) return { loading: true, failed: false, list: EMPTY, chosen: [], available: 0 };
    const list = listReviewerSources(data.imports, data.questions);
    const chosenIds = new Set(config.importIds ?? []);
    const chosen = list.sources.filter((s) => chosenIds.has(s.importId));
    const available = eligiblePool(data.questions, {
      importIds: chosen.map((s) => s.importId),
      answerKeys: config.answerKeys ?? 'verified',
      subjects: config.subjects,
      topics: config.topics,
    }).length;
    return { loading: false, failed: data.failed, list, chosen, available };
  }, [data, config.importIds, config.answerKeys, config.subjects, config.topics]);
}

const toggleIn = <T,>(arr: readonly T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

/** Settings of a Reviewer Import Examination (the exam card's right-hand panel). */
export function ReviewerExamSetup({ config, set, pool }: { config: ExamConfig; set: (patch: Partial<ExamConfig>) => void; pool: ReviewerPool }) {
  const { list, chosen, available, loading, failed } = pool;
  const importIds = config.importIds ?? [];
  const practice = config.answerKeys === 'all';
  const [useAll, setUseAll] = useState(false);

  // Forget chosen reviewers that no longer exist (deleted, or emptied in Reviewer Import).
  useEffect(() => {
    if (loading) return;
    const present = new Set(list.sources.map((s) => s.importId));
    if (importIds.some((id) => !present.has(id))) set({ importIds: importIds.filter((id) => present.has(id)) });
  }, [loading, list.sources, importIds, set]);

  // Filters only offer what the chosen reviewers contain.
  const subjects = useMemo(() => [...new Set(chosen.flatMap((s) => s.subjects))], [chosen]);
  const topics = useMemo(() => {
    const merged = new Map<string, { subject: SubjectId; topic: string; count: number }>();
    for (const s of chosen) for (const t of s.topics) {
      const key = `${t.subject}::${t.topic}`;
      const m = merged.get(key);
      merged.set(key, m ? { ...m, count: m.count + t.count } : { ...t });
    }
    return [...merged.entries()].filter(([, t]) => !config.subjects.length || config.subjects.includes(t.subject));
  }, [chosen, config.subjects]);
  useEffect(() => {
    const okSubjects = config.subjects.filter((s) => subjects.includes(s));
    const topicKeys = new Set(topics.map(([k]) => k));
    const okTopics = config.topics.filter((t) => topicKeys.has(t));
    if (okSubjects.length !== config.subjects.length || okTopics.length !== config.topics.length) set({ subjects: okSubjects, topics: okTopics });
  }, [subjects, topics, config.subjects, config.topics, set]);

  // The question count never exceeds what is eligible.
  useEffect(() => {
    if (loading || available === 0) return;
    if (useAll && config.count !== available) set({ count: available });
    else if (config.count > available) set({ count: available });
  }, [loading, available, useAll, config.count, set]);

  if (loading) return <p className="text-sm text-muted">Reading your imported reviewers…</p>;

  return (
    <div className="flex flex-col gap-4" data-testid="reviewer-exam-setup">
      {failed && (
        <p role="alert" className="glass-soft flex gap-2 p-3 text-sm"><AlertTriangle size={16} className="mt-0.5 shrink-0 text-[var(--warning)]" /> Your imported reviewers could not be read on this device. Try reloading the app; if it keeps happening, restore a backup from Settings.</p>
      )}
      <div role="group" aria-labelledby="reviewer-sources-label">
        <div className="mb-1 flex items-center justify-between gap-2">
          <span id="reviewer-sources-label" className="label mb-0">Imported reviewers</span>
          {list.sources.length > 1 && (
            <button type="button" className="link-tap text-xs font-semibold text-accent" onClick={() => set({ importIds: importIds.length === list.sources.length ? [] : list.sources.map((s) => s.importId) })}>
              {importIds.length === list.sources.length ? 'Clear' : 'Select all'}
            </button>
          )}
        </div>
        {list.sources.length === 0 ? (
          <div className="glass-soft p-3 text-sm" data-testid="reviewer-empty">
            <p className="font-semibold">No saved reviewer questions yet</p>
            <p className="mt-1 text-muted">Import a reviewer, approve its questions and save them. They appear here right away.</p>
            <Link to="/import" className="btn btn-sm btn-primary mt-3"><Upload size={15} /> Open Reviewer Import</Link>
          </div>
        ) : (
          <ul className="scrollbar-thin -m-1 flex max-h-80 flex-col gap-2 overflow-y-auto p-1" aria-label="Imported reviewers">
            {list.sources.map((s) => {
              const on = importIds.includes(s.importId);
              return (
                <li key={s.importId}>
                  <label className={cx('glass-soft flex cursor-pointer items-start gap-3 p-3 transition', on && 'ring-2 ring-accent')} data-testid="reviewer-source">
                    <input type="checkbox" className="mt-1 shrink-0" checked={on} onChange={() => set({ importIds: toggleIn(importIds, s.importId) })} aria-describedby={`src-${s.importId}`} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 font-semibold"><FileText size={15} className="shrink-0 text-accent" /><span className="truncate">{s.fileName}</span></span>
                      <span id={`src-${s.importId}`} className="mt-0.5 block text-xs text-muted">
                        Imported {s.createdAt ? formatDate(s.createdAt, { year: 'numeric', month: 'short', day: 'numeric' }) : 'on an unknown date'}
                        {s.subjects.length > 0 && <> · {s.subjects.map((id) => SUBJECT_MAP[id]?.short ?? id).join(', ')}</>}
                      </span>
                      <span className="mt-1.5 flex flex-wrap gap-1 text-xs">
                        <span className="chip chip-muted" data-count="saved">{s.saved} saved</span>
                        <span className="chip chip-success" data-count="verified">{s.verified} verified</span>
                        {s.needsReview > 0 && <span className="chip chip-warning" data-count="review">{s.needsReview} need review</span>}
                        {s.excluded > 0 && <span className="chip chip-muted" title="Rejected, draft or incomplete items are never used">{s.excluded} not usable</span>}
                      </span>
                      {s.topics.length > 0 && (
                        <span className="mt-1 block truncate text-xs text-faint">{s.topics.map((t) => `${t.topic} (${t.count})`).join(' · ')}</span>
                      )}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {(list.emptyImports > 0 || list.orphanQuestions > 0) && (
          <div className="mt-2 flex flex-col gap-1 text-xs text-muted">
            {list.emptyImports > 0 && <p className="flex gap-1.5"><Info size={13} className="mt-0.5 shrink-0" /> <span>{list.emptyImports === 1 ? '1 imported reviewer has' : `${list.emptyImports} imported reviewers have`} no saved questions yet. Approve and save them in <Link className="font-semibold text-accent" to="/import">Reviewer Import</Link>.</span></p>}
            {list.orphanQuestions > 0 && <p className="flex gap-1.5"><Info size={13} className="mt-0.5 shrink-0" /> <span>{list.orphanQuestions} saved {list.orphanQuestions === 1 ? 'question belongs' : 'questions belong'} to a reviewer that was deleted, so {list.orphanQuestions === 1 ? 'it is' : 'they are'} not offered here.</span></p>}
          </div>
        )}
      </div>

      {list.sources.length > 0 && (
        <>
          <fieldset>
            <legend className="label">Answer keys</legend>
            <div className="grid gap-2" role="radiogroup" aria-label="Answer keys">
              <label className={cx('glass-soft flex cursor-pointer items-start gap-2 p-3 text-sm', !practice && 'ring-2 ring-accent')}>
                <input type="radio" name="answer-keys" className="mt-1" checked={!practice} onChange={() => set({ answerKeys: 'verified', scored: true })} />
                <span><b>Verified answer keys only</b><span className="block text-xs text-muted">A scored exam: counts towards your scores and analytics.</span></span>
              </label>
              <label className={cx('glass-soft flex cursor-pointer items-start gap-2 p-3 text-sm', practice && 'ring-2 ring-accent')}>
                <input type="radio" name="answer-keys" className="mt-1" checked={practice} onChange={() => set({ answerKeys: 'all', scored: false })} />
                <span><b>Include unverified answer keys</b><span className="block text-xs text-muted">Unscored practice: no pass or fail, not counted anywhere.</span></span>
              </label>
            </div>
            {practice && (
              <p role="note" className="mt-2 flex gap-2 rounded-xl border border-[var(--warning)] bg-[var(--warning-soft)] p-3 text-xs" data-testid="practice-warning">
                <AlertTriangle size={15} className="mt-0.5 shrink-0 text-[var(--warning)]" />
                <span><b>Unscored practice.</b> Some answer keys were not checked when they were imported and may be wrong. Every such item is marked “Answer key not verified”, and this attempt is not scored or counted.</span>
              </p>
            )}
          </fieldset>

          {chosen.length > 0 && subjects.length > 1 && (
            <fieldset>
              <legend className="label">Subjects {config.subjects.length ? '' : '(all)'}</legend>
              <div className="grid grid-cols-2 gap-2">
                {subjects.map((s) => (
                  <button key={s} type="button" className={cx('btn btn-sm', config.subjects.includes(s) && 'bg-brand text-white')} aria-pressed={config.subjects.includes(s)}
                    onClick={() => set({ subjects: toggleIn(config.subjects, s), topics: [] })}>{SUBJECT_MAP[s]?.short ?? s}</button>
                ))}
              </div>
            </fieldset>
          )}
          {chosen.length > 0 && topics.length > 1 && (
            <fieldset>
              <legend className="label">Topics {config.topics.length ? `(${config.topics.length})` : '(all)'}</legend>
              <div className="scrollbar-thin flex max-h-44 flex-col gap-1 overflow-y-auto pr-1">
                {topics.map(([key, t]) => (
                  <label key={key} className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-accent-soft">
                    <input type="checkbox" className="mt-1" checked={config.topics.includes(key)} onChange={() => set({ topics: toggleIn(config.topics, key) })} />
                    <span>{t.topic} <span className="text-xs text-faint">· {SUBJECT_MAP[t.subject]?.short ?? t.subject} · {t.count}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <fieldset>
            <legend className="label">Question order</legend>
            <div className="grid grid-cols-2 gap-2">
              {(['random', 'sequential'] as const).map((o) => (
                <button key={o} type="button" className={cx('btn btn-sm', (config.questionOrder ?? 'random') === o && 'bg-brand text-white')} aria-pressed={(config.questionOrder ?? 'random') === o}
                  onClick={() => set({ questionOrder: o })}>{o === 'random' ? 'Random' : 'As in the reviewer'}</button>
              ))}
            </div>
          </fieldset>

          <div>
            <div className="flex items-end gap-3">
              <div className="flex-1">
                <label className="label" htmlFor="reviewer-count">Questions</label>
                <input id="reviewer-count" type="number" inputMode="numeric" min={1} max={Math.max(1, available)} className="input" value={available ? Math.min(config.count, available) : 0}
                  disabled={useAll || available === 0}
                  onChange={(e) => set({ count: Math.max(1, Math.min(available, Math.floor(Number(e.target.value)) || 1)) })} />
              </div>
              <label className="flex shrink-0 cursor-pointer items-center gap-2 pb-2.5 text-sm">
                <input type="checkbox" checked={useAll} disabled={available === 0} onChange={(e) => { setUseAll(e.target.checked); if (e.target.checked) set({ count: available }); }} />
                All available
              </label>
            </div>
            <p className="mt-1.5 text-sm" aria-live="polite" data-testid="reviewer-available">
              {chosen.length === 0
                ? <span className="text-muted">Choose one or more reviewers.</span>
                : <><b>{available}</b> eligible {available === 1 ? 'question' : 'questions'} available{practice ? '' : ' with verified answer keys'}.</>}
            </p>
          </div>

          <div>
            <Toggle label="Timed" description={config.timeLimitMinutes ? `${config.timeLimitMinutes} minutes` : 'No time limit'} checked={config.timeLimitMinutes != null}
              onChange={(v) => set({ timeLimitMinutes: v ? Math.max(5, Math.min(600, config.count || 20)) : null })} />
            {config.timeLimitMinutes != null && (
              <div className="mt-1">
                <label className="label" htmlFor="reviewer-time">Time limit (minutes)</label>
                <input id="reviewer-time" type="number" inputMode="numeric" min={1} max={600} className="input" value={config.timeLimitMinutes}
                  onChange={(e) => set({ timeLimitMinutes: Math.max(1, Math.min(600, Math.floor(Number(e.target.value)) || 1)) })} />
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
