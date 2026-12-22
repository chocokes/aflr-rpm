import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import type { ReactNode } from 'react';
import { motion, type Variants } from 'framer-motion';
import { BookOpen, Bot, CalendarClock, ChevronRight, ClipboardCheck, Flame, Layers, PlayCircle, Target, Timer, Trophy, Zap } from 'lucide-react';
import { db } from '@/db/db';
import { useApp } from '@/state/AppState';
import { APP, dashboardHeadline } from '@/db/defaults';
import { SUBJECTS } from '@/data/subjects';
import { Card, IconOrb, ProgressBar, Stat, useToast, type Tone } from '@/components/ui';
import { HimmelAvatar3D } from '@/kyle/avatar/HimmelAvatar3D';
import { activeDatesFrom, studyStreak, subjectPerformance, weakTopics } from '@/lib/analytics';
import { daysBetween, formatDate, localDate, parseLocalDate, pct, useMediaQuery } from '@/lib/utils';
import { createAttempt } from '@/lib/exam/service';
import { defaultConfig } from '@/lib/exam/generator';
import { headlineScore, scoreText } from '@/lib/exam/scoring';
import { isDue } from '@/lib/srs';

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
  const showHeroAvatar = useMediaQuery('(min-width: 640px)');
  const navigate = useNavigate();
  const toast = useToast();
  const today = localDate();

  const data = useLiveQuery(async () => {
    const [attempts, stats, log, lessons, progress, cards] = await Promise.all([
      db.attempts.toArray(), db.questionStats.toArray(), db.studyLog.toArray(), db.lessons.toArray(),
      db.lessonProgress.toArray(), db.flashcards.toArray(),
    ]);
    return { attempts, stats, log, lessons, progress, cards };
  }, []);

  if (!data) return null;
  const { attempts, stats, log, lessons, progress, cards } = data;
  const submitted = attempts.filter((a) => a.status === 'submitted' && a.result).sort((a, b) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? ''));
  const inProgress = attempts.filter((a) => a.status === 'in-progress').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const todayLog = log.filter((l) => l.date === today);
  const todayQuestions = todayLog.reduce((n, l) => n + (l.questions ?? 0), 0);
  const todayMinutes = Math.round(todayLog.reduce((n, l) => n + l.minutes, 0));
  const streak = studyStreak(activeDatesFrom(log, attempts));
  // Unscored practice (unverified answer keys) is listed but never averaged.
  const scored = submitted.filter((a) => a.config.scored !== false);
  const avgScore = scored.length ? Math.round(scored.slice(0, 10).reduce((n, a) => n + headlineScore(a), 0) / Math.min(10, scored.length)) : null;
  const completed = new Set(progress.filter((p) => p.completedAt).map((p) => p.lessonId));
  const perf = subjectPerformance(stats);
  const weak = weakTopics(stats, 4, 3);
  const dueCards = cards.filter((c) => isDue(c)).length;
  const daysLeft = profile.examDate ? daysBetween(new Date(), parseLocalDate(profile.examDate)) : null;

  // Recommended lesson: first incomplete lesson in the weakest subject (or the next in order).
  const weakestSubject = weak[0]?.subject ?? [...perf].filter((p) => p.total > 0).sort((a, b) => a.lower - b.lower)[0]?.subject;
  const ordered = [...lessons].sort((a, b) => (a.subject === weakestSubject ? -1 : 0) - (b.subject === weakestSubject ? -1 : 0) || a.order - b.order);
  const recommended = ordered.find((l) => !completed.has(l.id) && (weak[0] ? l.topics.includes(weak[0].topic) : true)) ?? ordered.find((l) => !completed.has(l.id));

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
            <div className="text-sm font-medium text-muted">{greeting()}, {profile.nickname || 'there'} 👋</div>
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
          <Card>
            <h2 className="section-title mb-2">Recommended next</h2>
            {recommended ? (
              <Link to={`/lessons/${recommended.id}`} className="glass-soft glass-interactive flex items-start gap-3 p-3">
                <IconOrb tone="accent" small><BookOpen size={17} /></IconOrb>
                <div className="min-w-0 break-words">
                  <div className="font-semibold">{recommended.title}</div>
                  <div className="text-xs text-muted">{SUBJECTS.find((s) => s.id === recommended.subject)?.short} · {recommended.readingMinutes} min read{weak[0] ? ` · targets your weak topic "${weak[0].topic}"` : ''}</div>
                </div>
              </Link>
            ) : ordered.length === 0 ? (
              <p className="text-sm text-muted">Lessons are not installed in this version yet. Start with a quick practice exam or ask HIMMEL about a topic.</p>
            ) : <p className="text-sm text-muted">You've completed every lesson — amazing! Keep practising with mock exams.</p>}
            {weak.length > 0 && (
              <button className="btn btn-sm mt-3 w-full" onClick={() => quickExam('weakness')}><Target size={15} /> Practice my weak topics</button>
            )}
          </Card>
        </div>
      </motion.div>

      <motion.div variants={item}><Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="section-title">Recent activity</h2>
          <Link to="/analytics" className="link-tap text-sm font-semibold text-accent hover:underline">Analytics</Link>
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
