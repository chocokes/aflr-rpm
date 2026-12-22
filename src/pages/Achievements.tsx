import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Award, CalendarCheck, ChevronLeft, ChevronRight, Flame, Footprints, Layers, Lock, Medal, Sparkles, Trophy, TrendingUp, type LucideIcon } from 'lucide-react';
import { db } from '@/db/db';
import { Card, Dialog, IconOrb, PageHeader, ProgressBar, Stat } from '@/components/ui';
import { StatsNav } from '@/components/StatsNav';
import { longestStreak, minutesByDate, weekStart } from '@/lib/analytics';
import { useLearning } from '@/lib/learning/data';
import { badgeProgress, currentStreak, levelFor, XP_LABEL, XP_RULES } from '@/lib/learning/xp';
import { addDays, cx, formatDate, localDate, parseLocalDate, pct } from '@/lib/utils';
import type { BadgeId, XpEvent } from '@/types';

const ICON: Record<BadgeId, LucideIcon> = {
  'first-exam': Footprints, 'first-100': Medal, 'flashcard-beginner': Layers, 'consistent-learner': CalendarCheck, 'seven-day-streak': Flame, 'subject-master': Trophy, 'improvement-champion': TrendingUp, 'mock-finisher': Award,
};
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

export default function Achievements() {
  const data = useLearning();
  const saved = useLiveQuery(async () => ({ xp: await db.xpEvents.toArray(), badges: await db.badges.toArray() }), []);
  const [how, setHow] = useState(false);
  if (!data || !saved) return null;
  const total = saved.xp.reduce((n, e) => n + e.amount, 0);
  const level = levelFor(total);
  const streak = currentStreak(data);
  const longest = longestStreak(data.activeDates);
  const today = localDate();
  const xpToday = saved.xp.filter((e) => e.date === today).reduce((n, e) => n + e.amount, 0);
  const earned = new Map(saved.badges.map((b) => [b.id, b]));
  const badges = badgeProgress(data);

  return (
    <>
      <PageHeader eyebrow="From your real study records" title="Achievements" actions={<button className="btn" onClick={() => setHow(true)}><Sparkles size={16} /> How XP works</button>} />
      <StatsNav />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" data-testid="level-card">
          <div className="flex items-center gap-4">
            <div className="nav-active grid h-16 w-16 shrink-0 place-items-center rounded-2xl text-white"><div className="text-center leading-none"><div className="text-[0.65rem] font-semibold">Level</div><div className="font-display text-2xl font-extrabold" data-testid="level">{level.level}</div></div></div>
            <div className="min-w-0 flex-1">
              <div className="font-display text-lg font-extrabold">{level.title}</div>
              <div className="text-sm text-muted"><span data-testid="xp-total">{total.toLocaleString()}</span> XP in total · {xpToday} today</div>
            </div>
          </div>
          <ProgressBar value={level.percent} label={`Progress to level ${level.level + 1}`} className="mt-4" />
          <div className="mt-1 flex justify-between text-xs text-muted"><span>{level.into} of {level.size} XP</span><span>{level.toNext} XP to level {level.level + 1}</span></div>
        </Card>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
          <Stat label="Current streak" value={days(streak)} hint={streak ? (data.activeDates.has(today) ? 'Today is counted' : 'Study today to keep it') : 'Study today to start one'} icon={<Flame size={18} />} tone="warning" />
          <Stat label="Longest streak" value={days(longest.days)} hint={longest.end ? `Ended ${longest.end === today ? 'today' : formatDate(`${longest.end}T00:00:00`, { month: 'short', day: 'numeric' })}` : undefined} icon={<Trophy size={18} />} tone="violet" />
        </div>

        <Card className="lg:col-span-3">
          <h2 className="section-title mb-3">Badges ({earned.size} of {badges.length})</h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {badges.map((b) => {
              const got = earned.get(b.id);
              const Icon = got ? ICON[b.id] : Lock;
              return (
                <li key={b.id} className="glass-soft flex min-w-0 flex-col gap-2 p-4" data-badge={b.id} data-earned={got ? 'yes' : 'no'}>
                  <div className="flex items-center gap-3">
                    {got ? <IconOrb tone="accent" small><Icon size={17} /></IconOrb> : <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-line-strong text-muted" aria-hidden><Icon size={16} /></span>}
                    <div className="min-w-0 font-semibold leading-tight">{b.name}</div>
                  </div>
                  <p className="text-xs text-muted">{b.how}</p>
                  {got ? <p className="mt-auto text-xs font-semibold text-success">Earned {formatDate(got.earnedAt)}{got.detail ? ` · ${got.detail}` : ''}</p>
                    : <div className="mt-auto"><ProgressBar value={pct(b.value, b.target)} label={b.name} /><div className="mt-1 text-xs text-muted">{b.unit.startsWith('%') ? `${b.value}% of ${b.target}${b.unit}` : `${b.value} of ${b.target} ${b.unit}`}</div></div>}
                </li>
              );
            })}
          </ul>
        </Card>

        <StudyCalendar active={data.activeDates} minutes={minutesByDate(data.log)} today={today} />
        <WeekActivity minutes={minutesByDate(data.log)} questions={sumQuestions(data.log)} today={today} />
        <History events={saved.xp} />
      </div>
      <Dialog open={how} onClose={() => setHow(false)} title="How XP works">
        <p className="mb-3 text-sm">XP follows your normal studying. There is nothing extra to do, and nothing is lost when you rest.</p>
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
          <li><b>Exams:</b> 2 XP for each correct answer and 1 for each wrong one, plus 10 for finishing an exam of 10 or more questions (40 for a mock board). Up to {XP_RULES.examPerDay} XP a day.</li>
          <li><b>Flashcards:</b> 1 XP for each different card in a day, up to {XP_RULES.cardsPerDay}.</li>
          <li><b>Study plan:</b> 10 XP for each finished task, up to {XP_RULES.planTasksPerDay} a day, on days you really studied.</li>
          <li><b>Lessons:</b> 15 XP the first time you finish a lesson after reading it.</li>
          <li><b>Improvement:</b> 25 XP when an exam with mostly new questions beats your best by 5 points.</li>
          <li><b>Consistency:</b> 5 XP for each study day and 25 for every 7 days in a row.</li>
          <li><b>Mastery:</b> 100 XP once for each subject you bring to {XP_RULES.masteryPercent}% over {XP_RULES.masteryQuestions} different questions.</li>
        </ul>
        <p className="mt-3 text-sm text-muted">The same question counts once a day. Blank answers and exams clicked through faster than 3 seconds a question earn nothing.</p>
      </Dialog>
    </>
  );
}

function sumQuestions(log: { date: string; questions?: number }[]) {
  const m = new Map<string, number>();
  for (const l of log) m.set(l.date, (m.get(l.date) ?? 0) + (l.questions ?? 0));
  return m;
}

/** One month; darker days have more study time. Each day also says so in words. */
function StudyCalendar({ active, minutes, today }: { active: Set<string>; minutes: Map<string, number>; today: string }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const first = parseLocalDate(`${month}-01`);
  const cells = useMemo(() => {
    const lead = (first.getDay() + 6) % 7; // weeks start on Monday, like the planner
    const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    return [...Array.from({ length: lead }, () => null), ...Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  }, [month]); // eslint-disable-line react-hooks/exhaustive-deps
  const studied = cells.filter((d) => d && active.has(d)).length;
  const step = (n: number) => setMonth(localDate(new Date(first.getFullYear(), first.getMonth() + n, 1)).slice(0, 7));
  const strength = (d: string) => (!active.has(d) ? 0 : (minutes.get(d) ?? 0) >= 60 ? 40 : (minutes.get(d) ?? 0) >= 20 ? 26 : 14);
  return (
    <Card className="lg:col-span-2" data-testid="study-calendar">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-2">
        <h2 className="section-title">Study calendar</h2>
        <div className="flex flex-wrap items-center sm:-mr-2">
          <button className="btn btn-sm btn-ghost btn-icon" aria-label="Previous month" onClick={() => step(-1)}><ChevronLeft size={18} /></button>
          <span className="min-w-28 whitespace-nowrap text-center text-sm font-semibold" aria-live="polite">{formatDate(first.toISOString(), { month: 'long', year: 'numeric' })}</span>
          <button className="btn btn-sm btn-ghost btn-icon" aria-label="Next month" disabled={month >= today.slice(0, 7)} onClick={() => step(1)}><ChevronRight size={18} /></button>
        </div>
      </div>
      <div className="mb-1 grid grid-cols-7 gap-1 text-center text-[0.7rem] text-muted" aria-hidden>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d}>{d}</span>)}</div>
      <ul className="grid grid-cols-7 gap-1">
        {cells.map((d, i) => (d === null ? <li key={`x${i}`} aria-hidden /> : (
          <li key={d} title={`${formatDate(`${d}T00:00:00`, { month: 'short', day: 'numeric' })}: ${active.has(d) ? `${Math.round(minutes.get(d) ?? 0)} min studied` : 'no study'}`}
            className={cx('grid h-10 place-items-center rounded-lg border text-sm', active.has(d) ? 'border-transparent font-bold' : 'border-line text-muted', d === today && 'ring-2 ring-accent')}
            style={active.has(d) ? { background: `color-mix(in srgb, var(--accent) ${strength(d)}%, transparent)` } : undefined}>
            <span>{Number(d.slice(8))}<span className="sr-only">{active.has(d) ? `, studied ${Math.round(minutes.get(d) ?? 0)} minutes` : ''}</span></span>
          </li>
        )))}
      </ul>
      <p className="mt-3 text-xs text-muted">{studied} study {studied === 1 ? 'day' : 'days'} this month. Darker means more time: under 20 minutes, 20 or more, an hour or more.</p>
    </Card>
  );
}

function WeekActivity({ minutes, questions, today }: { minutes: Map<string, number>; questions: Map<string, number>; today: string }) {
  const week = Array.from({ length: 7 }, (_, i) => localDate(addDays(parseLocalDate(weekStart()), i)));
  const max = Math.max(30, ...week.map((d) => minutes.get(d) ?? 0));
  const total = Math.round(week.reduce((n, d) => n + (minutes.get(d) ?? 0), 0));
  const q = week.reduce((n, d) => n + (questions.get(d) ?? 0), 0);
  return (
    <Card data-testid="week-activity">
      <h2 className="section-title mb-1">This week</h2>
      <p className="mb-3 text-sm text-muted">{total} minutes · {q} questions and cards</p>
      <ul className="flex h-36 items-end justify-between gap-2">
        {week.map((d) => {
          const m = Math.round(minutes.get(d) ?? 0);
          return (
            <li key={d} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1 text-[0.7rem]" title={`${formatDate(`${d}T00:00:00`, { weekday: 'long' })}: ${m} min, ${questions.get(d) ?? 0} questions and cards`}>
              <span className="text-muted">{m || ''}</span>
              <span className="w-full max-w-6 rounded-t" style={{ height: `${Math.max(m ? 4 : 1, (m / max) * 100)}%`, background: m ? 'var(--accent)' : 'var(--border-strong)' }} aria-hidden />
              <span className={d === today ? 'font-bold text-accent' : 'text-muted'}>{formatDate(`${d}T00:00:00`, { weekday: 'short' })}<span className="sr-only">: {m} minutes</span></span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function History({ events }: { events: XpEvent[] }) {
  const [all, setAll] = useState(false);
  const byDay = useMemo(() => {
    const m = new Map<string, XpEvent[]>();
    for (const e of [...events].sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at))) (m.get(e.date) ?? m.set(e.date, []).get(e.date)!).push(e);
    return [...m.entries()];
  }, [events]);
  const shown = byDay.slice(0, all ? 60 : 5);
  return (
    <Card className="lg:col-span-3" data-testid="xp-history">
      <h2 className="section-title mb-3">XP history</h2>
      {shown.length === 0 ? <p className="text-sm text-muted">Your first exam, lesson or flashcard review will appear here.</p> : (
        <ol className="flex flex-col gap-4">
          {shown.map(([date, list]) => (
            <li key={date}>
              <div className="mb-1 flex justify-between gap-2 text-sm"><b>{formatDate(`${date}T00:00:00`, { weekday: 'short', month: 'short', day: 'numeric' })}</b><span className="font-semibold">+{list.reduce((n, e) => n + e.amount, 0)} XP</span></div>
              <ul className="flex flex-col gap-1">
                {list.map((e) => <li key={e.key} className="flex justify-between gap-3 text-sm text-muted"><span className="min-w-0 break-words">{XP_LABEL[e.kind]}: {e.label}</span><span className="shrink-0">+{e.amount}</span></li>)}
              </ul>
            </li>
          ))}
        </ol>
      )}
      {!all && byDay.length > 5 && <button className="btn btn-sm mt-3" onClick={() => setAll(true)}>Show more days</button>}
    </Card>
  );
}
