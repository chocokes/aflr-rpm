import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import type { ReactNode } from 'react';
import { motion, type Variants } from 'framer-motion';
import { Bot, CalendarCheck, CalendarClock, CheckCircle2, ChevronRight, Circle, ClipboardCheck, Flame, Layers, PlayCircle, Sparkles, Target, Timer, Trophy, Zap } from 'lucide-react';
import { db } from '@/db/db';
import { useApp } from '@/state/AppState';
import { APP, dashboardHeadline } from '@/db/defaults';
import { SUBJECTS } from '@/data/subjects';
import { Card, IconOrb, ProgressBar, Stat, useToast, type Tone } from '@/components/ui';
import { ReadinessCard } from '@/components/ReadinessCard';
import { useGreetingVisible } from '@/components/WelcomeGreeting';
import { HimmelAvatar3D } from '@/kyle/avatar/HimmelAvatar3D';
import { subjectPerformance } from '@/lib/analytics';
import { useLearning, waitingCards, type LearningData } from '@/lib/learning/data';
import { overdueTasks } from '@/lib/learning/plan';
import { completedLessons, recommend, weakSpots } from '@/lib/learning/recommend';
import { useStartTask } from '@/lib/learning/tasks';
import { currentStreak, levelFor } from '@/lib/learning/xp';
import { daysBetween, formatDate, localDate, parseLocalDate, pct, useMediaQuery } from '@/lib/utils';
import { createAttempt } from '@/lib/exam/service';
import { defaultConfig } from '@/lib/exam/generator';
import { headlineScore, scoreText } from '@/lib/exam/scoring';

// Restrained entrance: sections rise in one after another (skipped under reduced motion).
const list: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.06 } } };
const item: Variants = { hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.2, 0.8, 0.2, 1] } } };

function QuickTile({ icon, label, tone, onClick, to }: { icon: ReactNode; label: string; tone: Tone; onClick?: () => void; to?: string }) {
  const body = (<><IconOrb tone={tone} small>{icon}</IconOrb><span className="text-sm font-semibold leading-tight">{label}</span></>);
  const cls = 'glass-soft glass-interactive flex min-h-[5.25rem] flex-col items-center justify-center gap-2 px-2 py-3 text-center';
  return to ? <Link to={to} className={cls}>{body}</Link> : <button type="button" className={cls} onClick={onClick}>{body}</button>;
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default function Dashboard() {
  const { profile, settings } = useApp();
  const greetingShown = useGreetingVisible();
  // While HIMMEL welcomes the examinee above, he is not shown (and does not greet) twice.
  const showHeroAvatar = useMediaQuery('(min-width: 640px)') && !greetingShown;
  const navigate = useNavigate();
  const toast = useToast();
  const today = localDate();

  const data = useLearning();
  if (!data) return null;
  const { log, lessons, stats, scored } = data;
  const submitted = [...data.attempts].reverse();
  const inProgress = data.inProgress;
  const todayLog = log.filter((l) => l.date === today);
  const todayQuestions = todayLog.reduce((n, l) => n + (l.questions ?? 0), 0);
  const todayMinutes = Math.round(todayLog.reduce((n, l) => n + l.minutes, 0));
  const streak = currentStreak(data);
  // Unscored practice (unverified answer keys) is listed but never averaged.
  const recent = scored.slice(-10);
  const avgScore = recent.length ? Math.round(recent.reduce((n, a) => n + headlineScore(a), 0) / recent.length) : null;
  const completed = completedLessons(data);
  const perf = subjectPerformance(stats);
  const dueCards = waitingCards(data.cards).length;
  const daysLeft = profile.examDate ? daysBetween(new Date(), parseLocalDate(profile.examDate)) : null;

  async function quickExam(mode: 'random' | 'mock-board' | 'weakness') {
    const cfg = mode === 'random' ? { ...defaultConfig('random'), count: 20, timeLimitMinutes: 25, title: 'Quick 20' } : defaultConfig(mode);
    const { attempt, warnings } = await createAttempt({ ...cfg, shuffleChoices: settings.shuffleChoices, includeImported: settings.includeUnreviewedImports });
    warnings.forEach((w) => toast(w));
    if (attempt) navigate(`/exams/take/${attempt.id}`);
  }

  return (
    <motion.div className="flex flex-col gap-4" variants={list} initial="hidden" animate="show">
      <motion.section variants={item} className="glass glass-hero relative overflow-clip rounded-[1.75rem] p-5 sm:p-7" data-tour="dashboard-hero">
        {/* Ambient light inside the hero glass */}
        <div className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(140,90,255,0.55),transparent_68%)] blur-2xl" aria-hidden />
        <div className="pointer-events-none absolute -bottom-28 left-10 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(60,120,255,0.45),transparent_68%)] blur-2xl" aria-hidden />
        <div className="relative flex flex-col gap-5 md:flex-row md:items-center">
          {showHeroAvatar && (
            <div className="relative shrink-0 self-start md:self-center">
              <div className="absolute -inset-3 rounded-full bg-[radial-gradient(circle,rgba(120,110,255,0.55),transparent_70%)] blur-md" aria-hidden />
              <div className="relative"><HimmelAvatar3D size={92} expression="friendly" debugId="dashboard" /></div>
            </div>
          )}
          <div className="min-w-0 flex-1">
            {!greetingShown && <div className="text-sm font-medium text-muted">{greeting()}, {profile.nickname || 'there'} 👋</div>}
            <h1 className="mt-1 font-display text-[clamp(1.25rem,0.9rem+2vw,2.35rem)] font-extrabold leading-tight tracking-tight text-gradient break-words">
              {dashboardHeadline(profile.fullName)}
            </h1>
            <p className="mt-1 text-sm text-muted">{APP.tagline}</p>
          </div>
          <Link to="/planner" className="glass-soft glass-interactive flex items-center gap-3 px-4 py-3" data-tour="countdown">
            <IconOrb tone="accent" small><CalendarClock size={18} /></IconOrb>
            <div>
              {daysLeft != null ? (
                <>
                  <div className="text-2xl font-extrabold leading-none">{Math.max(0, daysLeft)}<span className="ml-1 text-sm font-semibold text-muted">days</span></div>
                  <div className="text-xs text-muted">until board exam · {formatDate(profile.examDate)}</div>
                </>
              ) : (
                <>
                  <div className="text-sm font-bold">Set your exam date</div>
                  <div className="text-xs text-muted">Start the countdown</div>
                </>
              )}
            </div>
            <ChevronRight size={18} className="ml-1 text-faint" aria-hidden />
          </Link>
        </div>
      </motion.section>

      <motion.div variants={item} className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-tour="dashboard-stats">
        <Stat label="Today's questions" value={`${todayQuestions}/${settings.dailyGoalQuestions}`} hint={<ProgressBar value={pct(todayQuestions, settings.dailyGoalQuestions)} label="Daily question goal" className="mt-1.5 w-full max-w-28" />} icon={<Target size={19} />} tone="cyan" />
        <Stat label="Study time today" value={`${todayMinutes} min`} hint={`Goal: ${settings.dailyGoalMinutes} min`} icon={<Timer size={19} />} tone="success" />
        <Stat label="Study streak" value={`${streak} day${streak === 1 ? '' : 's'}`} hint={streak ? 'Keep it going!' : 'Study today to start one'} icon={<Flame size={19} />} tone="warning" />
        <Stat label="Recent average" value={avgScore == null ? '—' : `${avgScore}%`} hint={`${scored.length} ${scored.length !== submitted.length ? 'scored ' : ''}exam${scored.length === 1 ? '' : 's'} taken`} icon={<Trophy size={19} />} tone="violet" />
      </motion.div>

      <motion.div variants={item} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ReadinessCard data={data} />
        <TodayPlan data={data} today={today} onPractice={weakSpots(stats).length ? () => quickExam('weakness') : undefined} />
      </motion.div>

      <motion.div variants={item} className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="section-title">Subject progress</h2>
            <Link to="/subjects" className="link-tap text-sm font-semibold text-accent hover:underline">All subjects</Link>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {SUBJECTS.map((s) => {
              const total = lessons.filter((l) => l.subject === s.id).length;
              const done = lessons.filter((l) => l.subject === s.id && completed.has(l.id)).length;
              const p = perf.find((x) => x.subject === s.id)!;
              return (
                <Link key={s.id} to={`/subjects/${s.id}`} className="glass-soft glass-interactive block p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color, boxShadow: `0 0 10px ${s.color}` }} aria-hidden />
                      <div className="min-w-0 truncate font-semibold">{s.name}</div>
                    </div>
                    <span className="chip chip-muted">{s.prcWeight}%</span>
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs text-muted"><span>Lessons</span><span>{done}/{total}</span></div>
                  <ProgressBar value={pct(done, total)} label={`${s.name} lessons completed`} className="mt-1" />
                  <div className="mt-2 flex items-center justify-between text-xs text-muted">
                    <span>Questions seen {Math.round(p.coverage * 100)}%</span>
                    <span>Accuracy {p.total ? `${Math.round(p.accuracy * 100)}%` : '—'}</span>
                  </div>
                </Link>
              );
            })}
          </div>
        </Card>

        <div className="grid grid-cols-1 content-start gap-4 sm:grid-cols-2 xl:grid-cols-1">
          <Card data-tour="quick-actions">
            <h2 className="section-title mb-3">Quick actions</h2>
            <div className="grid grid-cols-2 gap-2.5">
              {inProgress && (
                <Link to={`/exams/take/${inProgress.id}`} className="btn btn-primary col-span-2"><PlayCircle size={18} /> Resume exam</Link>
              )}
              <QuickTile icon={<Zap size={17} />} label="Quick 20" tone="cyan" onClick={() => quickExam('random')} />
              <QuickTile icon={<ClipboardCheck size={17} />} label="Mock board" tone="accent" onClick={() => quickExam('mock-board')} />
              <QuickTile icon={<Layers size={17} />} label={`Flashcards${dueCards ? ` (${dueCards})` : ''}`} tone="violet" to="/flashcards" />
              <QuickTile icon={<Bot size={17} />} label="Ask HIMMEL" tone="success" to="/himmel" />
            </div>
          </Card>
          <LevelLine streak={streak} />
        </div>
      </motion.div>

      <motion.div variants={item}><Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="section-title">Recent activity</h2>
          <Link to="/analytics" className="link-tap text-sm font-semibold text-accent hover:underline">Statistics</Link>
        </div>
        {submitted.length === 0 && completed.size === 0 ? (
          <p className="text-sm text-muted">Nothing yet. Start with a lesson or a quick 20-question exam — HIMMEL will track your progress here.</p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {submitted.slice(0, 5).map((a) => (
              <li key={a.id}>
                <Link to={`/exams/results/${a.id}`} className="-mx-2 flex items-center justify-between gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-hover">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{a.config.title}</div>
                    <div className="text-xs text-muted">{formatDate(a.submittedAt, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · {a.result!.total} items</div>
                  </div>
                  {a.config.scored === false
                    ? <span className="chip chip-muted">{Math.round(a.result!.percent)}% · Practice</span>
                    : <span className={a.result!.passed ? 'chip chip-success' : 'chip chip-danger'}>{scoreText(a)}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card></motion.div>
    </motion.div>
  );
}

/** Today's planned tasks, or what the results suggest when nothing is planned. */
function TodayPlan({ data, today, onPractice }: { data: LearningData; today: string; onPractice?: () => void }) {
  const { start, starting } = useStartTask();
  const tasks = data.planner.filter((p) => p.date === today && !p.skipped && p.kind !== 'rest').sort((a, b) => Number(a.done) - Number(b.done));
  const overdue = overdueTasks(data.planner, data.now).length;
  // The first recommendation is already on the readiness card.
  const more = tasks.length ? [] : recommend(data, 4).slice(1);
  const row = (key: string, icon: ReactNode, title: string, detail: ReactNode, action?: ReactNode) => (
    <li key={key} className="glass-soft flex items-center gap-3 p-3">{icon}<div className="min-w-0 flex-1"><div className="break-words text-sm font-semibold">{title}</div><div className="text-xs text-muted">{detail}</div></div>{action}</li>
  );
  return (
    <Card data-testid="today-plan">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-title">Today’s study plan</h2>
        <Link to="/planner" className="link-tap shrink-0 text-sm font-semibold text-accent hover:underline">Open planner</Link>
      </div>
      {tasks.length > 0 && <p className="mb-2 text-sm text-muted">{tasks.filter((t) => t.done).length} of {tasks.length} done</p>}
      {tasks.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {tasks.slice(0, 4).map((t) => row(t.id, t.done ? <CheckCircle2 size={20} className="shrink-0 text-success" aria-label="Done" /> : <Circle size={20} className="shrink-0 text-muted" aria-label="To do" />, t.title, <>{t.minutes} min{t.reason ? ` · ${t.reason}` : ''}</>,
            !t.done && t.task ? <button className="btn btn-sm shrink-0" disabled={starting} aria-label={`Start: ${t.title}`} onClick={() => start(t.task!)}><PlayCircle size={15} /> Start</button> : undefined))}
        </ul>
      ) : (
        <>
          <p className="mb-2 text-sm text-muted">Nothing is planned for today. {more.length ? 'Your results suggest:' : 'The planner can make a plan from your results.'}</p>
          <ul className="flex flex-col gap-2">
            {more.map((r) => row(r.id, <CalendarCheck size={20} className="shrink-0 text-accent" aria-hidden />, r.title, r.reason, <button className="btn btn-sm shrink-0" disabled={starting} aria-label={`Start: ${r.title}`} onClick={() => start(r.task)}><PlayCircle size={15} /> Start</button>))}
          </ul>
        </>
      )}
      {(overdue > 0 || tasks.length > 4) && <p className="mt-2 text-xs text-muted">{[tasks.length > 4 ? `${tasks.length - 4} more today` : '', overdue ? `${overdue} overdue ${overdue === 1 ? 'task' : 'tasks'} in the planner` : ''].filter(Boolean).join(' · ')}</p>}
      {onPractice && <button className="btn btn-sm mt-3 w-full" onClick={onPractice}><Target size={15} /> Practice my weak topics</button>}
    </Card>
  );
}

function LevelLine({ streak }: { streak: number }) {
  // The saved awards, as on the Achievements page.
  const xp = useLiveQuery(async () => (await db.xpEvents.toArray()).reduce((n, e) => n + e.amount, 0), [], 0);
  const level = levelFor(xp);
  return (
    <Card data-testid="dashboard-level">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-title">Level {level.level}</h2>
        <Link to="/achievements" className="link-tap text-sm font-semibold text-accent hover:underline">Achievements</Link>
      </div>
      <ProgressBar value={level.percent} label={`Progress to level ${level.level + 1}`} />
      <p className="mt-2 flex items-center gap-1.5 text-sm text-muted"><Sparkles size={15} className="shrink-0 text-accent" aria-hidden /> {level.title} · {level.toNext} XP to level {level.level + 1}{streak > 1 ? ` · ${streak}\u2011day streak` : ''}</p>
    </Card>
  );
}
