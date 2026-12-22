import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, Bot, CheckCircle2, Download, Layers, MinusCircle, RotateCcw, Trophy, XCircle } from 'lucide-react';
import { db } from '@/db/db';
import { SUBJECT_MAP } from '@/data/subjects';
import { Card, PageHeader, ProgressBar, StatusBadge, Tabs, useToast } from '@/components/ui';
import { attemptQuestions, createAttemptFromIds, isScored } from '@/lib/exam/service';
import { scoreText } from '@/lib/exam/scoring';
import { cardFromQuestion, mistakeCardId } from '@/lib/learning/cards';
import { normalizeText, nowIso } from '@/lib/utils';
import { isMistakeCard } from '@/lib/srs';
import { ExamChanges } from '@/components/ExamChanges';
import { AuditBadge, QuestionReferences } from '@/components/QuestionAudit';
import { cx, formatDate, formatDuration, LETTERS } from '@/lib/utils';
import type { Question, SubjectId } from '@/types';
import NotFound from '../NotFound';
import { ImportedExplanation, ReviewerItemChips, isImported, sourceLabel } from './ReviewerItemInfo';
import { kyleSpeech } from '@/kyle/speech/controller';
import { citation, displayText, passageText, spokenReference, verseFor } from '@/ai/faith';
import { useApp } from '@/state/AppState';
import { useKyleSpeech } from '@/kyle/speech/useKyleSpeech';
import { HimmelAvatar3D } from '@/kyle/avatar/HimmelAvatar3D';
import { KyleSpeechStatus, KyleVoiceControls } from '@/kyle/KylePanel';

/**
 * HIMMEL reacts to the result: happy when passed, encouraging when not. Speaks only when asked.
 * After a result that falls short, a verse from the checked library goes with the encouragement,
 * unless the examinee asked for Scripture only on request.
 */
function KyleEncouragement({ passed, attemptId }: { passed: boolean; attemptId: string }) {
  const { settings } = useApp();
  const verse = !passed && (settings.faithContent ?? 'when-helpful') === 'when-helpful' ? verseFor(['failure', 'discouragement'], attemptId) : null;
  const message = passed
    ? 'Congratulations, you passed this exam! Review the items you missed so they stick.'
    : "Not quite there yet, and that's okay. Every mistake is a lesson. Let's review the explanations together. You've got this!";
  const spoken = verse ? `${message} Here's a verse to carry with you, from ${spokenReference(verse)}: ${passageText(verse)}` : message;
  const sourceId = `results:${attemptId}`;
  const snap = useKyleSpeech();
  useEffect(() => {
    kyleSpeech.load(spoken, { sourceId, intent: passed ? 'celebration' : 'encouragement', idleExpression: passed ? 'happy' : 'encouraging' });
    return () => { if (kyleSpeech.getSnapshot().sourceId === sourceId) kyleSpeech.stop(); };
  }, [spoken, sourceId, passed]);
  const mine = snap.sourceId === sourceId;
  return (
    <div className="flex items-start gap-3 xl:w-80 xl:shrink-0" data-testid="kyle-encouragement">
      <HimmelAvatar3D size={76} bindSpeech expression={passed ? 'happy' : 'encouraging'} debugId="results" />
      <div className="glass-soft min-w-0 flex-1 p-3 text-sm">
        <p>{message}</p>
        {verse && (
          <figure className="mt-2 border-l-2 border-accent pl-2.5" data-testid="results-verse" data-ref={verse.ref}>
            <blockquote className="leading-snug">{displayText(verse)}</blockquote>
            <figcaption className="mt-0.5 text-xs text-muted">{citation(verse)}</figcaption>
          </figure>
        )}
        {mine && (
          <>
            <KyleSpeechStatus snap={snap} className="mt-2" />
            <KyleVoiceControls snap={snap} size="sm" className="mt-1" />
          </>
        )}
      </div>
    </div>
  );
}

type Filter = 'all' | 'incorrect' | 'correct' | 'marked' | 'unanswered';

export default function ExamResults() {
  const { attemptId = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const attempt = useLiveQuery(() => db.attempts.get(attemptId), [attemptId]);
  const [questions, setQuestions] = useState<Map<string, Question>>(new Map());
  const [filter, setFilter] = useState<Filter>('all');
  const cards = useLiveQuery(async () => {
    const all = await db.flashcards.toArray();
    return { ids: new Set(all.map((c) => c.id)), texts: new Set(all.filter(isMistakeCard).map((c) => normalizeText(c.front))) };
  }, []);
  // Imported questions still on this device (HIMMEL can only discuss those).
  const [present, setPresent] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!attempt) return;
    void attemptQuestions(attempt).then((qs) => setQuestions(new Map(qs.map((q) => [q.id, q]))));
    void db.questions.bulkGet(attempt.questionIds).then((qs) => setPresent(new Set(qs.filter((q) => !!q).map((q) => q!.id))));
  }, [attempt?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => {
    if (!attempt) return [];
    return attempt.questionIds.map((id, i) => {
      const q = questions.get(id);
      const a = attempt.answers[i];
      // As marked when the exam was submitted, even if the question was corrected since.
      return { i, q, a, order: attempt.choiceOrder[i], marked: attempt.marked[i], ok: attempt.marks?.[i] ?? (q ? a === q.answer : false) };
    }).filter((r) => r.q);
  }, [attempt, questions]);

  if (attempt === undefined) return null;
  if (!attempt || !attempt.result) return <NotFound />;
  const r = attempt.result;
  const shown = rows.filter((x) => filter === 'all' || (filter === 'incorrect' && x.a != null && !x.ok) || (filter === 'correct' && x.ok) || (filter === 'marked' && x.marked) || (filter === 'unanswered' && x.a == null));
  const missedIds = rows.filter((x) => !x.ok).map((x) => x.q!.id);
  // Wrong answers become cards by themselves; this is what is left (blank answers, practice, or the setting is off).
  const withoutCard = cards ? rows.filter((x) => !x.ok && !cards.ids.has(mistakeCardId(x.q!.id)) && !cards.texts.has(normalizeText(x.q!.stem))) : [];
  const mock = attempt.config.mode === 'mock-board';
  const reviewerMode = attempt.config.mode === 'reviewer-import';
  const scored = isScored(attempt);
  const incorrect = rows.filter((x) => x.a != null && !x.ok).length;
  const unanswered = rows.filter((x) => x.a == null).length;
  const unverified = rows.filter((x) => x.q && isImported(x.q) && x.q.status !== 'VERIFIED').length;

  async function retakeMissed() {
    const title = `Retake: ${attempt!.config.title}`;
    const timeLimitMinutes = Math.max(5, Math.ceil(missedIds.length * 1.2));
    // A Reviewer Import exam retakes from its own copy of the questions, still as a reviewer exam.
    const a = reviewerMode
      ? await createAttemptFromIds(missedIds, { ...attempt!.config, title, timeLimitMinutes, instantFeedback: true }, attempt!)
      : await createAttemptFromIds(missedIds, { ...attempt!.config, mode: 'custom', title, timeLimitMinutes, instantFeedback: true });
    if (a) navigate(`/exams/take/${a.id}`);
  }

  /** The whole exam again: same questions and settings, with the choices reshuffled if they were shuffled. */
  async function retakeAll() {
    const title = attempt!.config.title.startsWith('Retake: ') ? attempt!.config.title : `Retake: ${attempt!.config.title}`;
    const a = await createAttemptFromIds(attempt!.questionIds, { ...attempt!.config, title }, attempt!);
    if (a) navigate(`/exams/take/${a.id}`);
  }

  async function addMissedToFlashcards() {
    const at = nowIso();
    await db.flashcards.bulkPut(withoutCard.map((x) => cardFromQuestion(x.q!, x.a != null && !x.ok ? x.q!.choices[x.a] : null, at)));
    toast(`${withoutCard.length} ${withoutCard.length === 1 ? 'flashcard' : 'flashcards'} added.`, 'success');
  }

  async function downloadPdf() {
    const { downloadExamReport } = await import('@/lib/reports');
    const profile = await db.profile.get('me');
    await downloadExamReport(attempt!, [...questions.values()], profile?.fullName ?? '');
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <PageHeader eyebrow="Examination results" title={attempt.config.title} subtitle={`Submitted ${formatDate(attempt.submittedAt, { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${formatDuration(r.durationMs)}`}
        actions={<><button className="btn" onClick={downloadPdf}><Download size={16} /> PDF report</button><Link className="btn btn-primary" to="/exams">New exam</Link></>} />

      <Card className="relative overflow-clip">
        <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-brand opacity-20 blur-3xl" aria-hidden />
        {/* HIMMEL's encouragement sits beside the score only where there is room for both. */}
        <div className="relative flex flex-col gap-5 xl:flex-row xl:items-center">
          <div className="flex min-w-0 flex-1 flex-col gap-5 sm:flex-row sm:items-center">
          <div className={cx('grid h-28 w-28 shrink-0 place-items-center rounded-full border-4 text-center', !scored ? 'border-accent' : r.passed ? 'border-success' : 'border-danger')} data-testid="result-percent">
            <div><div className="text-3xl font-extrabold">{scoreText(attempt)}</div><div className="text-[0.65rem] font-semibold uppercase text-muted">{mock ? 'weighted avg' : scored ? 'score' : 'practice'}</div></div>
          </div>
          <div className="min-w-0 flex-1">
            {scored ? (
              <div className={cx('flex items-center gap-2 text-lg font-bold', r.passed ? 'text-success' : 'text-danger')} data-testid="result-outcome">
                {r.passed ? <Trophy size={20} /> : <XCircle size={20} />} {r.passed ? 'Passed' : 'Not yet passing'}
              </div>
            ) : (
              <div className="flex items-center gap-2 text-lg font-bold" data-testid="result-outcome">Unscored practice</div>
            )}
            <div className="text-sm text-muted">{r.correct} of {r.total} correct · {r.answered} answered{scored ? ` · Rule: ${r.passRule}` : ''}{scored && !mock && r.weightedAverage != null ? ` · With PRC subject weights: ${Math.round(r.weightedAverage)}%` : ''}</div>
            {!scored && (
              <p className="mt-2 flex gap-2 text-sm text-warning" data-testid="practice-note"><AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden />
                {unverified} of {r.total} answer {unverified === 1 ? 'key was' : 'keys were'} not verified, so this practice has no pass or fail and is not counted in your scores, analytics or weak topics.</p>
            )}
            {reviewerMode && (
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center sm:grid-cols-6" data-testid="reviewer-stats">
                {[
                  ['Total', r.total],
                  ['Correct', r.correct],
                  ['Incorrect', incorrect],
                  ['Unanswered', unanswered],
                  ['Score', `${r.percent.toFixed(1)}%`],
                  ['Time used', attempt.config.timeLimitMinutes ? `${formatDuration(r.durationMs)} of ${attempt.config.timeLimitMinutes} min` : formatDuration(r.durationMs)],
                ].map(([k, v]) => (
                  <div key={k} className="glass-soft px-2 py-2">
                    <dt className="text-[0.65rem] font-semibold uppercase text-muted">{k}</dt>
                    <dd className="text-sm font-bold" data-stat={k}>{v}</dd>
                  </div>
                ))}
              </dl>
            )}
            {r.failedSubjects.length > 0 && <div className="mt-1 text-sm text-danger">Below the 60% subject floor: {r.failedSubjects.map((s) => SUBJECT_MAP[s].short).join(', ')}</div>}
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(Object.entries(r.bySubject) as [SubjectId, { correct: number; total: number; percent: number }][]).map(([s, v]) => (
                <div key={s}>
                  <div className="mb-1 flex justify-between gap-2 text-xs"><span className="font-semibold">{SUBJECT_MAP[s].short}</span><span className="text-muted">{v.correct}/{v.total} · {Math.round(v.percent)}%</span></div>
                  <ProgressBar value={v.percent} label={`${SUBJECT_MAP[s].name} score`} />
                </div>
              ))}
            </div>
          </div>
          </div>
          {scored && <KyleEncouragement passed={r.passed} attemptId={attempt.id} />}
        </div>
        <div className="relative mt-4 flex flex-wrap gap-2">
          <button className="btn btn-sm" onClick={retakeAll}><RotateCcw size={15} /> Retake exam</button>
          {missedIds.length > 0 && <button className="btn btn-sm" onClick={retakeMissed}><RotateCcw size={15} /> Retake {missedIds.length} missed</button>}
          {withoutCard.length > 0 && <button className="btn btn-sm" onClick={addMissedToFlashcards}><Layers size={15} /> Add {withoutCard.length} {withoutCard.every((x) => x.a == null) ? 'unanswered' : 'missed'} to flashcards</button>}
          <Link className="btn btn-sm" to="/weakness">See weak topics</Link>
        </div>
      </Card>

      <ExamChanges attempt={attempt} />

      <Tabs label="Filter answers" value={filter} onChange={setFilter} tabs={[
        { id: 'all', label: `All (${rows.length})` },
        { id: 'incorrect', label: `Incorrect (${rows.filter((x) => x.a != null && !x.ok).length})` },
        { id: 'correct', label: `Correct (${rows.filter((x) => x.ok).length})` },
        { id: 'marked', label: `Marked (${rows.filter((x) => x.marked).length})` },
        { id: 'unanswered', label: `Unanswered (${rows.filter((x) => x.a == null).length})` },
      ]} />

      <ol className="flex flex-col gap-3">
        {shown.map(({ i, q, a, order, ok, marked }) => (
          <li key={q!.id}>
            <Card as="article" className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={cx('chip', ok ? 'chip-success' : a == null ? 'chip-muted' : 'chip-danger')}>
                  {ok ? <CheckCircle2 size={13} /> : a == null ? <MinusCircle size={13} /> : <XCircle size={13} />} Q{i + 1}
                </span>
                <span className="chip chip-wrap chip-muted">{SUBJECT_MAP[q!.subject].short} · {q!.topic}</span>
                {marked && <span className="chip chip-warning">Marked</span>}
                {isImported(q!) ? <ReviewerItemChips q={q!} /> : <><StatusBadge status={q!.status} /><AuditBadge q={q!} /></>}
              </div>
              <p className="font-semibold leading-relaxed">{q!.stem}</p>
              <ul className="flex flex-col gap-1.5 text-sm">
                {order.map((orig, pos) => (
                  <li key={orig} className={cx('flex gap-2 rounded-xl px-3 py-2', orig === q!.answer ? 'bg-success-soft' : orig === a ? 'bg-danger-soft' : 'bg-surface-soft')}>
                    <b className="w-5 shrink-0">{LETTERS[pos]}.</b><span>{q!.choices[orig]}</span>
                    {orig === q!.answer && <span className="ml-auto shrink-0 text-xs font-semibold text-success">Correct</span>}
                    {orig === a && orig !== q!.answer && <span className="ml-auto shrink-0 text-xs font-semibold text-danger">Your answer</span>}
                  </li>
                ))}
              </ul>
              {isImported(q!) ? (
                <div className="glass-soft p-3 text-sm">
                  <ImportedExplanation q={q!} keyNote={attempt.keyNotes?.[q!.id]} />
                  <p className="mt-2 text-xs text-faint">
                    Your answer: {a == null ? 'not answered' : `${LETTERS[order.indexOf(a)]}. ${q!.choices[a]}`} · Answer key from the reviewer: {LETTERS[order.indexOf(q!.answer)]}. {q!.choices[q!.answer]}
                  </p>
                  <p className="mt-1 text-xs text-faint">Source: {sourceLabel(q!) ?? 'your imported reviewer'}</p>
                </div>
              ) : (
                <div className="glass-soft p-3 text-sm">
                  <div className="mb-1 font-semibold">Explanation</div>
                  <p>{q!.explanation}</p>
                  {q!.distractorRationale && <p className="mt-2 text-muted"><b>Why not the others:</b> {q!.distractorRationale}</p>}
                  <div className="mt-2 text-xs text-faint"><QuestionReferences q={q!} /></div>
                </div>
              )}
              {isImported(q!) ? (present.has(q!.id) && (
                <div className="flex flex-wrap items-center gap-2">
                  <Link className="btn btn-sm" to={`/himmel?question=${q!.id}${a != null ? `&chosen=${a}` : ''}`}><Bot size={15} /> Ask HIMMEL for an AI explanation</Link>
                  <span className="text-xs text-faint">AI-generated, separate from your reviewer's explanation.</span>
                </div>
              )) : (
                <div>
                  <Link className="btn btn-sm" to={`/himmel?question=${q!.id}${a != null ? `&chosen=${a}` : ''}`}><Bot size={15} /> Ask HIMMEL to explain</Link>
                </div>
              )}
            </Card>
          </li>
        ))}
      </ol>
    </div>
  );
}
