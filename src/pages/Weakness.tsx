import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { AlertTriangle, Target, TrendingDown, TrendingUp } from 'lucide-react';
import { db } from '@/db/db';
import { getQuestionsByIds } from '@/db/content';
import { SUBJECT_MAP } from '@/data/subjects';
import { Card, EmptyState, PageHeader, ProgressBar, useToast } from '@/components/ui';
import { improvementTrend, repeatedMistakes, subjectPerformance, topicPerformance, weakTopics } from '@/lib/analytics';
import { createAttempt } from '@/lib/exam/service';
import { defaultConfig } from '@/lib/exam/generator';
import { headlineScore } from '@/lib/exam/scoring';
import { useApp } from '@/state/AppState';

export default function Weakness() {
  const navigate = useNavigate();
  const toast = useToast();
  const { settings } = useApp();
  const data = useLiveQuery(async () => {
    const stats = await db.questionStats.toArray();
    const attempts = (await db.attempts.where('status').equals('submitted').toArray()).filter((a) => a.config.scored !== false).sort((a, b) => (a.submittedAt ?? '').localeCompare(b.submittedAt ?? ''));
    const mistakes = repeatedMistakes(stats).slice(0, 15);
    const mq = await getQuestionsByIds(mistakes.map((m) => m.questionId));
    const lessons = await db.lessons.toArray();
    return { stats, attempts, mistakes, mq: new Map(mq.map((q) => [q.id, q])), lessons };
  }, []);
  if (!data) return null;
  const { stats, attempts, mistakes, mq, lessons } = data;
  const answered = stats.reduce((n, s) => n + s.seen, 0);

  if (answered < 10) {
    return (
      <>
        <PageHeader eyebrow="Based on your real results" title="Weakness Analysis" />
        <EmptyState icon={<Target size={32} />} title="Not enough data yet" body={`Answer at least 10 exam questions so HIMMEL can find patterns (you have ${answered}). All analysis uses only your results stored on this device.`}
          action={<Link className="btn btn-primary" to="/exams">Take an exam</Link>} />
      </>
    );
  }

  const weak = weakTopics(stats, 4, 10);
  const subjects = subjectPerformance(stats).filter((s) => s.total > 0).sort((a, b) => a.lower - b.lower);
  const trend = improvementTrend(attempts.map(headlineScore));
  const strong = topicPerformance(stats).filter((t) => t.total >= 4 && t.accuracy >= 0.85).sort((a, b) => b.lower - a.lower).slice(0, 5);

  async function drill(subject: string, topic: string) {
    const cfg = { ...defaultConfig('topic'), subjects: [subject as never], topics: [topic], count: 15, timeLimitMinutes: 20, title: `Weak-topic drill: ${topic}`, instantFeedback: true, shuffleChoices: settings.shuffleChoices };
    const { attempt, warnings } = await createAttempt(cfg);
    warnings.forEach((w) => toast(w));
    if (attempt) navigate(`/exams/take/${attempt.id}`);
  }
  async function weaknessExam() {
    const { attempt, warnings } = await createAttempt({ ...defaultConfig('weakness'), shuffleChoices: settings.shuffleChoices });
    warnings.forEach((w) => toast(w));
    if (attempt) navigate(`/exams/take/${attempt.id}`);
  }

  return (
    <>
      <PageHeader eyebrow="Based on your real results" title="Weakness Analysis" subtitle={`From ${answered} answers across ${attempts.length} submitted exams on this device. Topics need at least 4 answers to be rated.`}
        actions={<button className="btn btn-primary" onClick={weaknessExam}><Target size={16} /> Weakness-based exam</button>} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="section-title mb-3">Subjects, weakest first</h2>
          <ul className="flex flex-col gap-3">
            {subjects.map((s) => (
              <li key={s.subject}>
                <div className="mb-1 flex justify-between text-sm"><span className="font-semibold">{SUBJECT_MAP[s.subject].name}</span><span className="text-muted">{Math.round(s.accuracy * 100)}% · {s.total} answers</span></div>
                <ProgressBar value={s.accuracy * 100} label={`${s.name} accuracy`} />
              </li>
            ))}
          </ul>
          <div className="mt-4 flex items-center gap-2 text-sm">
            {trend == null ? <span className="text-muted">Take 4+ exams to see your improvement trend.</span>
              : trend >= 0 ? <><TrendingUp className="text-success" size={18} /> Your recent exams average <b>{trend} points higher</b> than your earlier ones.</>
                : <><TrendingDown className="text-danger" size={18} /> Your recent exams average <b>{Math.abs(trend)} points lower</b> than earlier ones — time for focused review.</>}
          </div>
        </Card>
        <Card>
          <h2 className="section-title mb-3">Weak topics</h2>
          {weak.length === 0 ? <p className="text-sm text-muted">No topic is below 75% with enough answers. Keep going!</p> : (
            <ul className="flex flex-col gap-2">
              {weak.map((t) => {
                const lesson = lessons.find((l) => l.subject === t.subject && l.topics.includes(t.topic));
                return (
                  <li key={t.subject + t.topic} className="glass-soft flex flex-wrap items-center justify-between gap-2 p-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">{t.topic}</div>
                      <div className="text-xs text-muted">{SUBJECT_MAP[t.subject].short} · {Math.round(t.accuracy * 100)}% of {t.total} answers</div>
                    </div>
                    <div className="flex gap-1.5">
                      {lesson && <Link className="btn btn-sm" to={`/lessons/${lesson.id}`}>Review lesson</Link>}
                      <button className="btn btn-sm btn-primary" onClick={() => drill(t.subject, t.topic)}>Drill</button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card className="lg:col-span-2">
          <h2 className="section-title mb-3 flex items-center gap-2"><AlertTriangle size={18} className="text-warning" /> Repeated mistakes</h2>
          {mistakes.length === 0 ? <p className="text-sm text-muted">No question has been missed twice yet.</p> : (
            <ul className="flex flex-col gap-2">
              {mistakes.map((m) => {
                const q = mq.get(m.questionId);
                if (!q) return null;
                return (
                  <li key={m.questionId} className="glass-soft p-3 text-sm">
                    <div className="font-medium">{q.stem}</div>
                    <div className="mt-1 text-xs text-muted">Missed {m.wrong}× of {m.seen} · Answer: <b className="text-ink">{q.choices[q.answer]}</b></div>
                    <Link className="mt-1 inline-block text-xs font-semibold text-accent" to={`/himmel?question=${q.id}`}>Ask HIMMEL why</Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        {strong.length > 0 && (
          <Card className="lg:col-span-2">
            <h2 className="section-title mb-2">Strengths</h2>
            <div className="flex flex-wrap gap-2">{strong.map((t) => <span key={t.topic} className="chip chip-wrap chip-success">{t.topic} · {Math.round(t.accuracy * 100)}%</span>)}</div>
          </Card>
        )}
      </div>
    </>
  );
}
