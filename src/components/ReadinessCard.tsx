import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Info, PlayCircle } from 'lucide-react';
import { Card, Dialog, ProgressBar } from '@/components/ui';
import { SUBJECTS, SUBJECT_MAP } from '@/data/subjects';
import { computeReadiness, FLOOR_CAP, PART_LABEL, READINESS_WEIGHTS, readinessChange, SUBJECT_FLOOR, type Readiness } from '@/lib/learning/readiness';
import type { LearningData } from '@/lib/learning/data';
import { recommend, type Recommendation } from '@/lib/learning/recommend';
import { useStartTask } from '@/lib/learning/tasks';
import { cx, formatDate, pct } from '@/lib/utils';
import type { ReadinessPart, ReadinessSnapshot } from '@/types';

export const NOT_A_PREDICTION = 'It shows how your preparation is going. It is not a prediction or a guarantee of passing the board exam.';

function Change({ points, label }: { points: number | null; label: string }) {
  const Icon = points == null || points === 0 ? ArrowRight : points > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <div className="glass-soft min-w-0 px-2 py-2 text-center">
      <div className="text-[0.7rem] text-muted">{label}</div>
      <div className={cx('flex items-center justify-center gap-0.5 text-sm font-bold', points == null || points === 0 ? '' : points > 0 ? 'text-success' : 'text-danger')}>
        {points == null ? <span className="font-medium text-muted">No earlier result</span> : <><Icon size={15} aria-hidden />{points > 0 ? `+${points}` : points === 0 ? 'Same' : points}</>}
      </div>
    </div>
  );
}

export function Ring({ value, size = 132, children }: { value: number; size?: number; children: React.ReactNode }) {
  const r = 52;
  const len = 2 * Math.PI * r;
  return (
    <div className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--border-strong)" strokeWidth="9" />
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--accent)" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${(len * Math.max(0, Math.min(100, value))) / 100} ${len}`} style={{ transition: 'stroke-dasharray 600ms ease' }} />
      </svg>
      <div className="relative text-center">{children}</div>
    </div>
  );
}

export function ReadinessCard({ data, className }: { data: LearningData; className?: string }) {
  const [how, setHow] = useState(false);
  const r = computeReadiness(data);
  const next = recommend(data, 1)[0];
  return (
    <Card className={className} data-testid="readiness-card" data-tour="readiness">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-title">RPm Readiness Score</h2>
        <button className="btn btn-sm btn-ghost -mr-2 shrink-0 !gap-1 !px-2" onClick={() => setHow(true)}><Info size={15} /> How it works</button>
      </div>
      {r.ready ? <Ready r={r} data={data} /> : <NotReady r={r} />}
      <NextStep rec={next} />
      <HowDialog open={how} onClose={() => setHow(false)} r={r} snapshots={data.snapshots} />
    </Card>
  );
}

function Ready({ r, data }: { r: Extract<Readiness, { ready: true }>; data: LearningData }) {
  const change = readinessChange(r.score, data.snapshots, data.now);
  return (
    <>
      <div className="flex flex-col items-center gap-4 min-[420px]:flex-row min-[420px]:items-center">
        <div role="img" aria-label={`Readiness ${r.score} percent: ${r.level}`}>
          <Ring value={r.score}><span className="font-display text-3xl font-extrabold leading-none" data-testid="readiness-score">{r.score}%</span></Ring>
        </div>
        <div className="min-w-0 flex-1 text-center min-[420px]:text-left">
          <div className="font-display text-lg font-extrabold leading-tight" data-testid="readiness-level">{r.level}</div>
          <dl className="mt-2 flex flex-col gap-1 text-sm">
            <div><dt className="inline text-muted">Strongest: </dt><dd className="inline font-semibold">{SUBJECT_MAP[r.strongest].name} ({Math.round(r.subjects[r.strongest].mastery)}%)</dd></div>
            <div><dt className="inline text-muted">Needs most work: </dt><dd className="inline font-semibold">{SUBJECT_MAP[r.weakest].name} ({Math.round(r.subjects[r.weakest].mastery)}%)</dd></div>
          </dl>
          {r.heldBy.length > 0 && <p className="mt-2 text-xs text-muted">Held at {FLOOR_CAP}% until {r.heldBy.map((s) => SUBJECT_MAP[s].short).join(' and ')} {r.heldBy.length > 1 ? 'reach' : 'reaches'} {SUBJECT_FLOOR}%: the board exam needs at least {SUBJECT_FLOOR}% in every subject.</p>}
        </div>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2" data-testid="readiness-change">
        <Change points={change.since} label={change.previous ? `Since ${formatDate(`${change.previous.date}T00:00:00`, { month: 'short', day: 'numeric' })}` : 'Last result'} />
        <Change points={change.week} label="Past week" />
        <Change points={change.month} label="Past month" />
      </div>
      <p className="mt-2 text-xs text-muted">{NOT_A_PREDICTION}</p>
    </>
  );
}

function NotReady({ r }: { r: Extract<Readiness, { ready: false }> }) {
  return (
    <div data-testid="readiness-needs">
      <p className="text-sm font-semibold">Complete more practice examinations to calculate your RPm Readiness Score.</p>
      <ul className="mt-3 flex flex-col gap-2 text-sm">
        {r.needs.map((n) => (
          <li key={n.label}>
            <div className="mb-1 flex justify-between gap-2 text-xs"><span className="first-letter:uppercase">{n.label}</span><span className="shrink-0 text-muted">{n.have} of {n.need}</span></div>
            <ProgressBar value={pct(n.have, n.need)} label={n.label} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function NextStep({ rec, label = 'Recommended next' }: { rec?: Recommendation; label?: string }) {
  const { start, starting } = useStartTask();
  if (!rec) return null;
  return (
    <div className="glass-soft mt-4 flex flex-wrap items-center gap-3 p-3" data-testid="next-step">
      <div className="min-w-0 flex-[1_1_11rem]">
        <div className="text-xs text-muted">{label}</div>
        <div className="break-words text-sm font-semibold">{rec.title}</div>
        <div className="text-xs text-muted">{rec.reason} About {rec.minutes} min.</div>
      </div>
      <button className="btn btn-sm btn-primary" disabled={starting} onClick={() => start(rec.task)}><PlayCircle size={15} /> Start</button>
    </div>
  );
}

const PART_HELP: Record<ReadinessPart, string> = {
  subjects: 'Your latest answer to each different question, by subject, weighted like the board exam (Assessment 40%, the others 20% each).',
  topics: 'The same for every topic in the outline. A topic with fewer than 3 answered questions counts as 0, because it is still untested.',
  recent: 'How many of your last 100 answers were correct.',
  exams: 'Finished practice exams in the last 60 days (8 or more), two of them mock boards.',
  consistency: 'Study days in the last 14 days (10 for full marks).',
  improvement: 'Your later answers compared with your earlier ones, once there are 40 or more.',
};

function HowDialog({ open, onClose, r, snapshots }: { open: boolean; onClose: () => void; r: Readiness; snapshots: ReadinessSnapshot[] }) {
  return (
    <Dialog open={open} onClose={onClose} title="How the score is calculated">
      <p className="text-sm">{NOT_A_PREDICTION} It is worked out on this device from your own answers, and no AI is involved.</p>
      <ul className="mt-4 flex flex-col gap-3 text-sm">
        {(Object.keys(READINESS_WEIGHTS) as ReadinessPart[]).map((k) => {
          const v = r.ready ? r.parts[k] : undefined;
          return (
            <li key={k}>
              <div className="flex justify-between gap-2"><b>{PART_LABEL[k]} <span className="font-normal text-muted">({READINESS_WEIGHTS[k]}% of the score)</span></b>{v != null && <span className="shrink-0 font-semibold">{v}%</span>}</div>
              {v != null && <ProgressBar value={v} label={PART_LABEL[k]} className="my-1" />}
              <p className="text-xs text-muted">{PART_HELP[k]}{r.ready && v == null ? ' Not enough answers yet, so its share goes to the other parts.' : ''}</p>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-sm">Studying a lot without correct answers does not raise the score much, and answering the same questions again adds nothing. Blank answers are not counted as wrong. With few answers, a subject starts near 50% and moves as you answer more. Below {SUBJECT_FLOOR}% in any subject, the score stops at {FLOOR_CAP}%.</p>
      <p className="mt-2 text-sm">Levels: 0–39 Needs More Preparation, 40–59 Developing, 60–74 Improving, 75–89 Strong Preparation, 90–100 Excellent Preparation.</p>
      {snapshots.length > 1 && <Link to="/analytics#readiness" className="btn btn-sm mt-4">See the history</Link>}
    </Dialog>
  );
}

/** Subject mastery now and a month (or the longest time) ago: improvement or decline by subject. */
export function subjectChanges(r: Extract<Readiness, { ready: true }>, snapshots: ReadinessSnapshot[], today: string) {
  const first = snapshots.filter((s) => s.date < today)[0];
  return SUBJECTS.map((s) => ({ subject: s, now: Math.round(r.subjects[s.id].mastery), then: first?.subjects[s.id] ?? null, since: first?.date ?? null }));
}
