import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, PolarAngleAxis, PolarGrid, Radar, RadarChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3, Clock, Flame, ListChecks } from 'lucide-react';
import { SUBJECTS, SUBJECT_MAP } from '@/data/subjects';
import { Card, EmptyState, PageHeader, Stat } from '@/components/ui';
import { StatsNav } from '@/components/StatsNav';
import { NOT_A_PREDICTION, subjectChanges } from '@/components/ReadinessCard';
import { useLearning, type LearningData } from '@/lib/learning/data';
import { computeReadiness, readinessChange } from '@/lib/learning/readiness';
import { lastNDays, minutesByDate, studyStreak, subjectPerformance, topicPerformance } from '@/lib/analytics';
import { headlineScore } from '@/lib/exam/scoring';
import { formatDate, localDate } from '@/lib/utils';

const tooltipStyle = { background: 'var(--surface-strong)', border: '1px solid var(--border-strong)', borderRadius: 12, color: 'var(--text)', fontSize: 12 };
const axis = { stroke: 'var(--text-faint)', fontSize: 11 };

export default function Analytics() {
  const data = useLearning();
  const { hash } = useLocation();
  const ready = !!data;
  useEffect(() => {
    if (!hash || !ready) return;
    const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }), 200);
    return () => clearTimeout(t);
  }, [hash, ready]);
  if (!data) return null;
  // Scores and trends use scored exams only; unscored practice still counts as study activity.
  const { stats, log, scored: attempts } = data;
  const totalMinutes = Math.round(log.reduce((n, l) => n + l.minutes, 0));
  const answered = stats.reduce((n, s) => n + s.seen, 0);
  const streak = studyStreak(data.activeDates);
  const best = attempts.reduce((m, a) => Math.max(m, headlineScore(a)), 0);

  const scoreSeries = attempts.map((a, i) => ({ n: i + 1, label: formatDate(a.submittedAt, { month: 'short', day: 'numeric' }), score: Math.round(headlineScore(a)), title: a.config.title }));
  const mins = minutesByDate(log);
  const days = lastNDays(30).map((d) => ({ d: formatDate(d, { month: 'short', day: 'numeric' }), minutes: Math.round(mins.get(d) ?? 0) }));
  const perf = subjectPerformance(stats).map((s) => ({ subject: s.name, accuracy: Math.round(s.accuracy * 100), coverage: Math.round(s.coverage * 100) }));
  const topics = topicPerformance(stats).filter((t) => t.total >= 3).sort((a, b) => a.accuracy - b.accuracy);

  // Per-subject trend across exams that included the subject.
  const subjectTrend = attempts.map((a, i) => {
    const row: Record<string, number | string> = { n: i + 1 };
    for (const s of SUBJECTS) { const v = a.result!.bySubject[s.id]; if (v) row[s.id] = Math.round(v.percent); }
    return row;
  });

  return (
    <>
      <PageHeader eyebrow="Your performance" title="Statistics" subtitle="Everything here is calculated from data stored on this device." />
      <StatsNav />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Exams taken" value={attempts.length} hint={best ? `Best: ${Math.round(best)}%` : undefined} icon={<BarChart3 size={18} />} />
        <Stat label="Questions answered" value={answered} hint={`${stats.length} unique`} icon={<ListChecks size={18} />} tone="success" />
        <Stat label="Measured study time" value={`${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`} hint="Active time on study screens" icon={<Clock size={18} />} tone="warning" />
        <Stat label="Current streak" value={`${streak} ${streak === 1 ? 'day' : 'days'}`} icon={<Flame size={18} />} tone="danger" />
      </div>

      {attempts.length === 0 && answered === 0 ? (
        <EmptyState icon={<BarChart3 size={32} />} title="No data yet" body="Take an exam or review flashcards and your charts will appear here." />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ReadinessHistory data={data} />
          <Card>
            <h2 className="section-title mb-3">Exam scores over time</h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={scoreSeries} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                  <defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity={0.5} /><stop offset="1" stopColor="var(--accent)" stopOpacity={0} /></linearGradient></defs>
                  <CartesianGrid stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="n" {...axis} />
                  <YAxis domain={[0, 100]} {...axis} />
                  <Tooltip contentStyle={tooltipStyle} labelFormatter={(n) => scoreSeries[Number(n) - 1]?.title ?? ''} />
                  <ReferenceLine y={75} stroke="var(--success)" strokeDasharray="4 4" label={{ value: '75%', fill: 'var(--success)', fontSize: 11, position: 'insideTopRight' }} />
                  <Area type="monotone" dataKey="score" stroke="var(--accent)" strokeWidth={2.5} fill="url(#sg)" name="Score %" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Card>
            <h2 className="section-title mb-3">Subject accuracy & coverage</h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={perf} outerRadius="72%">
                  <PolarGrid stroke="var(--border-strong)" />
                  <PolarAngleAxis dataKey="subject" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                  <Radar name="Accuracy %" dataKey="accuracy" stroke="var(--accent)" fill="var(--accent)" fillOpacity={0.35} />
                  <Radar name="Bank seen %" dataKey="coverage" stroke="var(--accent-2)" fill="var(--accent-2)" fillOpacity={0.15} />
                  <Tooltip contentStyle={tooltipStyle} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Card>
            <h2 className="section-title mb-3">Study minutes (last 30 days)</h2>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={days} margin={{ top: 5, right: 5, left: -25, bottom: 0 }}>
                  <CartesianGrid stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="d" {...axis} interval={6} />
                  <YAxis {...axis} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="minutes" fill="var(--accent-2)" radius={[6, 6, 0, 0]} name="Minutes" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Card>
            <h2 className="section-title mb-3">Improvement by subject</h2>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={subjectTrend} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="n" {...axis} />
                  <YAxis domain={[0, 100]} {...axis} />
                  <Tooltip contentStyle={tooltipStyle} />
                  {SUBJECTS.map((s) => <Line key={s.id} type="monotone" dataKey={s.id} name={s.short} stroke={s.color} strokeWidth={2} dot={false} connectNulls />)}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Card className="lg:col-span-2">
            <h2 className="section-title mb-3">Topic performance</h2>
            {topics.length === 0 ? <p className="text-sm text-muted">Topics appear after 3+ answers each.</p> : (
              <div className="relative overflow-x-auto" role="region" aria-label="Topic performance" tabIndex={0}>
                <table className="w-full min-w-[32rem] text-left text-sm">
                  <thead className="text-xs text-muted"><tr><th className="py-2 pr-3">Topic</th><th className="pr-3">Subject</th><th className="pr-3">Answers</th><th className="pr-3">Accuracy</th></tr></thead>
                  <tbody>
                    {topics.map((t) => (
                      <tr key={t.subject + t.topic} className="border-t border-line">
                        <td className="py-2 pr-3">{t.topic}</td>
                        <td className="pr-3 text-muted">{SUBJECT_MAP[t.subject].short}</td>
                        <td className="pr-3">{t.total}</td>
                        <td className="pr-3"><span className={t.accuracy >= 0.75 ? 'chip chip-success' : t.accuracy >= 0.6 ? 'chip chip-warning' : 'chip chip-danger'}>{Math.round(t.accuracy * 100)}%</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </>
  );
}

/** The saved Readiness Score of each day it was calculated, and what changed in each subject. */
function ReadinessHistory({ data }: { data: LearningData }) {
  const r = computeReadiness(data);
  const today = localDate(data.now);
  if (!r.ready && data.snapshots.length === 0) {
    return <Card id="readiness" className="scroll-mt-24 lg:col-span-2"><h2 className="section-title mb-2">RPm Readiness Score over time</h2><p className="text-sm text-muted">Complete more practice examinations to calculate your RPm Readiness Score.</p></Card>;
  }
  const series = data.snapshots.map((s) => ({ t: new Date(`${s.date}T00:00:00`).getTime(), score: s.score }));
  const day = (t: number) => formatDate(new Date(t).toISOString(), { month: 'short', day: 'numeric' });
  const change = r.ready ? readinessChange(r.score, data.snapshots, data.now) : null;
  const rows = r.ready ? subjectChanges(r, data.snapshots, today) : [];
  const since = rows[0]?.since;
  const say = (n: number | null, when: string) => (n == null ? null : `${n > 0 ? `${n} points higher` : n < 0 ? `${-n} points lower` : 'the same'} ${when}`);
  const words = change ? [say(change.week, 'than a week ago'), say(change.month, 'than a month ago')].filter(Boolean) : [];
  return (
    <Card id="readiness" className="scroll-mt-24 lg:col-span-2" data-testid="readiness-history">
      <h2 className="section-title">RPm Readiness Score over time</h2>
      <p className="mb-3 mt-1 text-sm text-muted">{r.ready ? `Now ${r.score}%${words.length ? `: ${words.join(', ')}` : ''}. ` : ''}{NOT_A_PREDICTION}</p>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {series.length < 2 ? <p className="self-center text-sm text-muted">The line starts once there are results from two different days.</p> : (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={day} minTickGap={36} {...axis} />
                <YAxis domain={[0, 100]} {...axis} />
                <Tooltip contentStyle={tooltipStyle} labelFormatter={(t) => day(Number(t))} />
                <Line type="linear" dataKey="score" name="Readiness %" stroke="var(--accent)" strokeWidth={2} dot={series.length <= 20 ? { r: 4, fill: 'var(--accent)', stroke: 'var(--surface-strong)', strokeWidth: 2 } : false} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
        {rows.length > 0 && (
          <div className="relative min-w-0 self-center overflow-x-auto" role="region" aria-label="Mastery by subject" tabIndex={0}>
          <table className="w-full text-left text-sm">
            <caption className="pb-2 text-left text-xs text-muted">Estimated mastery by subject</caption>
            <thead className="text-xs text-muted"><tr><th className="py-1.5 pr-2">Subject</th>{since && <th className="pr-2">{formatDate(`${since}T00:00:00`, { month: 'short', day: 'numeric' })}</th>}<th className="pr-2">Now</th>{since && <th>Change</th>}</tr></thead>
            <tbody>
              {rows.map(({ subject, now, then }) => (
                <tr key={subject.id} className="border-t border-line">
                  <th scope="row" className="py-2 pr-2 font-medium">{subject.short}</th>
                  {since && <td className="pr-2 text-muted">{then == null ? '—' : `${Math.round(then)}%`}</td>}
                  <td className="pr-2 font-semibold">{now}%</td>
                  {since && <td className={then == null || now === Math.round(then) ? 'text-muted' : now > then ? 'text-success' : 'text-danger'}>{then == null ? '—' : now === Math.round(then) ? 'Same' : `${now > then ? '▲ +' : '▼ '}${now - Math.round(then)}`}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>
    </Card>
  );
}
