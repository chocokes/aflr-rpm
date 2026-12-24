import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { AlertTriangle, Minus, PlayCircle, RotateCcw, Target, TrendingDown, TrendingUp } from 'lucide-react';
import { getQuestionsByIds } from '@/db/content';
import { SUBJECT_MAP } from '@/data/subjects';
import { Card, EmptyState, PageHeader, ProgressBar } from '@/components/ui';
import { StatsNav } from '@/components/StatsNav';
import { WeaknessExplanation } from '@/components/WeaknessExplanation';
import { useLearning } from '@/lib/learning/data';
import { lessonFor, recommend, weakSpots } from '@/lib/learning/recommend';
import { useStartTask } from '@/lib/learning/tasks';
import { analyzeWeakness, answeredCount, answerTrend, MIN_TOPIC_ANSWERS, NOT_ENOUGH_DATA } from '@/lib/learning/weakness';
import { repeatedMistakes, subjectPerformance, topicPerformance } from '@/lib/analytics';

export default function Weakness() {
  const data = useLearning();
  const { start, starting } = useStartTask();
  const mistakes = data ? repeatedMistakes(data.stats).slice(0, 15) : [];
  const ids = mistakes.map((m) => m.questionId).join();
  const mq = useLiveQuery(async () => new Map((await getQuestionsByIds(ids ? ids.split(',') : [])).map((q) => [q.id, q])), [ids]);
  if (!data) return null;
  const { stats, scored, lessons } = data;
  const answered = answeredCount(stats);
  const analysis = analyzeWeakness(data);

  if (answered < 10) {
    return (
      <>
        <PageHeader eyebrow="Based on your real results" title="Weakness Analysis" />
        <StatsNav />
        <EmptyState icon={<Target size={32} />} title="Not enough study data yet" body={`${NOT_ENOUGH_DATA.replace('Not enough study data yet. ', '')} You have ${answered} answers so far. Everything here comes from your own results on this device.`}
          action={<Link className="btn btn-primary" to="/exams">Take an exam</Link>} />
      </>
    );
  }

  const weak = weakSpots(stats).slice(0, 10);
  // Without a topic that has enough answers, "no weak topics" would be a guess.
  const judged = topicPerformance(stats).some((t) => t.total >= MIN_TOPIC_ANSWERS);
  const subjects = subjectPerformance(stats).filter((s) => s.total > 0).sort((a, b) => a.lower - b.lower);
  const trend = answerTrend(data.answers);
  const next = recommend(data, 4);

  return (
    <>
      <PageHeader eyebrow="Based on your real results" title="Weakness Analysis" subtitle={`From ${answered} answers in ${scored.length} scored ${scored.length === 1 ? 'exam' : 'exams'}. Blank answers are not counted as wrong.`}
        actions={<>
          <button className="btn" disabled={starting} onClick={() => start({ type: 'mistakes', count: 20 })}><RotateCcw size={16} /> Missed questions</button>
          <button className="btn btn-primary" disabled={starting} onClick={() => start({ type: 'exam', mode: 'weakness', count: 30 })}><Target size={16} /> Weakness-based exam</button>
        </>} />
      <StatsNav />
      <WeaknessExplanation data={data} analysis={analysis} answered={answered} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
        <Card>
          <h2 className="section-title mb-3">Subjects, weakest first</h2>
          <ul className="flex flex-col gap-3">
            {subjects.map((s) => {
              const t = analysis?.subjectTrends[s.subject];
              return (
                <li key={s.subject}>
                  <div className="mb-1 flex flex-wrap justify-between gap-x-3 text-sm"><span className="font-semibold">{SUBJECT_MAP[s.subject].name}</span><span className="text-muted">{Math.round(s.accuracy * 100)}% · {s.total} answers</span></div>
                  <ProgressBar value={s.accuracy * 100} label={`${s.name} accuracy`} />
                  {t && t.direction !== 'steady' && <div className="mt-1 text-xs text-muted">{t.direction === 'up' ? 'Rising' : 'Falling'}: {t.earlier}% earlier, {t.later}% lately</div>}
                </li>
              );
            })}
          </ul>
          <div className="mt-4 flex items-start gap-2 text-sm" data-testid="weakness-trend">
            {trend == null ? <span className="text-muted">Answer 30 or more questions to see your trend.</span>
              : trend.direction === 'up' ? <><TrendingUp className="shrink-0 text-success" size={18} /><span>Improving: <b>{trend.earlier}%</b> in your earlier answers, <b>{trend.later}%</b> in your later ones.</span></>
                : trend.direction === 'down' ? <><TrendingDown className="shrink-0 text-danger" size={18} /><span>Lower lately: <b>{trend.earlier}%</b> in your earlier answers, <b>{trend.later}%</b> in your later ones.</span></>
                  : <><Minus className="shrink-0 text-muted" size={18} /><span>Steady: <b>{trend.earlier}%</b> earlier and <b>{trend.later}%</b> lately.</span></>}
          </div>
        </Card>
        {analysis && (analysis.strongSubjects.length > 0 || analysis.strongTopics.length > 0) && (
          <Card>
            <h2 className="section-title mb-2">Strengths</h2>
            <div className="flex flex-wrap gap-2">
              {analysis.strongSubjects.map((s) => <span key={s.subject} className="chip chip-wrap chip-success">{s.name} · {s.percent}%</span>)}
              {analysis.strongTopics.map((t) => <span key={t.subject + t.topic} className="chip chip-wrap chip-success">{t.topic} · {t.percent}%</span>)}
            </div>
          </Card>
        )}
        {analysis && analysis.concepts.length > 0 && (
          <Card>
            <h2 className="section-title mb-2">Concepts you miss most</h2>
            <div className="flex flex-wrap gap-2">{analysis.concepts.map((c) => <span key={c.topic + c.concept} className="chip chip-wrap chip-warning">{c.concept} · {c.wrong} wrong of {c.total}</span>)}</div>
          </Card>
        )}
        </div>
        <Card>
          <h2 className="section-title mb-3">Weak topics</h2>
          {weak.length === 0 ? <p className="text-sm text-muted" data-testid="weak-topics-none">{judged
            ? `No topic with ${MIN_TOPIC_ANSWERS} or more answers is below 75%. Keep going!`
            : `Too early to tell: no topic has ${MIN_TOPIC_ANSWERS} answers yet. Answer more questions to see which topics need work.`}</p> : (
            <ul className="flex flex-col gap-2">
              {weak.map((t) => {
                const lesson = lessonFor(lessons, t.subject, t.topic);
                return (
                  <li key={t.subject + t.topic} className="glass-soft flex flex-wrap items-center justify-between gap-2 p-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">{t.topic}</div>
                      <div className="text-xs text-muted">{SUBJECT_MAP[t.subject].short} · {t.percent}% of {t.total} answers</div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {lesson && <Link className="btn btn-sm" to={`/lessons/${lesson.id}`}>Review lesson</Link>}
                      <button className="btn btn-sm btn-primary" disabled={starting} onClick={() => start({ type: 'quiz', subject: t.subject, topic: t.topic, count: 15 })}>Drill</button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card className="lg:col-span-2" data-testid="weakness-actions">
          <h2 className="section-title mb-3">Recommended actions</h2>
          <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {next.map((r) => (
              <li key={r.id} className="glass-soft flex flex-wrap items-center gap-3 p-3">
                <div className="min-w-0 flex-[1_1_11rem]"><div className="text-sm font-semibold">{r.title}</div><div className="text-xs text-muted">{r.reason} About {r.minutes} min.</div></div>
                <button className="btn btn-sm btn-primary" disabled={starting} onClick={() => start(r.task)}><PlayCircle size={15} /> Start</button>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="lg:col-span-2">
          <h2 className="section-title mb-3 flex items-center gap-2"><AlertTriangle size={18} className="text-warning" /> Repeated mistakes</h2>
          {mistakes.length === 0 ? <p className="text-sm text-muted">No question has been missed twice yet.</p> : (
            <ul className="flex flex-col gap-2">
              {mistakes.map((m) => {
                const q = mq?.get(m.questionId);
                if (!q) return null;
                return (
                  <li key={m.questionId} className="glass-soft p-3 text-sm">
                    <div className="font-medium">{q.stem}</div>
                    <div className="mt-1 text-xs text-muted">Missed {m.wrong}× of {m.seen} · Answer: <b className="text-ink">{q.choices[q.answer]}</b></div>
                    <Link className="link-tap mt-1 text-xs font-semibold text-accent" to={`/himmel?question=${q.id}`}>Ask HIMMEL why</Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
