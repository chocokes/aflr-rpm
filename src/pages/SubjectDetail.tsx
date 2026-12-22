import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { BookOpen, CheckCircle2, ClipboardCheck, Search, Users } from 'lucide-react';
import { db } from '@/db/db';
import { SUBJECT_MAP } from '@/data/subjects';
import { Card, EmptyState, PageHeader, Tabs, useToast } from '@/components/ui';
import { createAttempt } from '@/lib/exam/service';
import { defaultConfig } from '@/lib/exam/generator';
import { useApp } from '@/state/AppState';
import type { SubjectId } from '@/types';
import NotFound from './NotFound';

type Tab = 'lessons' | 'theories' | 'definitions' | 'researchers' | 'examples';

export default function SubjectDetail() {
  const { subjectId } = useParams<{ subjectId: SubjectId }>();
  const subject = subjectId ? SUBJECT_MAP[subjectId] : undefined;
  const [tab, setTab] = useState<Tab>('lessons');
  const [q, setQ] = useState('');
  const navigate = useNavigate();
  const toast = useToast();
  const { settings } = useApp();
  const data = useLiveQuery(async () => subject ? {
    lessons: (await db.lessons.where('subject').equals(subject.id).toArray()).sort((a, b) => a.order - b.order),
    progress: await db.lessonProgress.where('subject').equals(subject.id).toArray(),
    topicCounts: Object.fromEntries(await Promise.all(subject.topics.map(async (t) => [t.name, await db.questions.where('[subject+topic]').equals([subject.id, t.name]).count()] as const))),
  } : null, [subject?.id]);

  const filter = (s: string) => !q.trim() || s.toLowerCase().includes(q.trim().toLowerCase());
  const terms = useMemo(() => data?.lessons.flatMap((l) => l.keyTerms.map((t) => ({ ...t, lesson: l }))) ?? [], [data]);
  const people = useMemo(() => data?.lessons.flatMap((l) => l.theorists.map((t) => ({ ...t, lesson: l }))) ?? [], [data]);
  const examples = useMemo(() => data?.lessons.flatMap((l) => l.examples.map((e) => ({ text: e, lesson: l }))) ?? [], [data]);

  if (!subject) return <NotFound />;
  if (!data) return null;
  const done = new Set(data.progress.filter((p) => p.completedAt).map((p) => p.lessonId));

  async function practiceTopic(topic: string) {
    const cfg = { ...defaultConfig('topic'), subjects: [subject!.id], topics: [topic], count: 15, timeLimitMinutes: 20, title: `${topic} drill`, instantFeedback: true, shuffleChoices: settings.shuffleChoices };
    const { attempt, warnings } = await createAttempt(cfg);
    warnings.forEach((w) => toast(w));
    if (attempt) navigate(`/exams/take/${attempt.id}`);
  }

  return (
    <>
      <PageHeader eyebrow={`${subject.prcWeight}% of the PRC exam`} title={subject.name} subtitle={subject.description}
        actions={<Link className="btn btn-primary" to={`/exams?mode=subject&subject=${subject.id}`}><ClipboardCheck size={16} /> Subject exam</Link>} />
      <Tabs label="Subject sections" value={tab} onChange={setTab} tabs={[
        { id: 'lessons', label: 'Lessons' }, { id: 'theories', label: 'Topics & theories' }, { id: 'definitions', label: 'Definitions' },
        { id: 'researchers', label: 'Researchers' }, { id: 'examples', label: 'Examples' },
      ]} />
      {tab !== 'lessons' && tab !== 'theories' && (
        <label className="relative mb-4 block">
          <span className="sr-only">Search</span>
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" aria-hidden />
          <input className="input pl-9" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      )}

      {tab === 'lessons' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {data.lessons.map((l) => (
            <Link key={l.id} to={`/lessons/${l.id}`} className="glass flex items-start gap-3 p-4 hover:shadow-[var(--shadow-glow)]">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-soft font-bold text-accent-on-bg">{l.order}</div>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold">{l.title}</div>
                  {done.has(l.id) && <CheckCircle2 size={18} className="shrink-0 text-success" aria-label="Completed" />}
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-muted">{l.summary}</p>
                <div className="mt-2 text-xs text-faint">{l.readingMinutes} min · {l.keyTerms.length} terms · {l.theorists.length} researchers</div>
              </div>
            </Link>
          ))}
          {!data.lessons.length && <EmptyState icon={<BookOpen />} title="No lessons yet" />}
        </div>
      )}

      {tab === 'theories' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {subject.topics.map((t) => {
            const lessons = data.lessons.filter((l) => l.topics.includes(t.name));
            return (
              <Card key={t.name} className="flex flex-col gap-2">
                <div className="font-semibold">{t.name}</div>
                <div className="text-xs text-muted">{data.topicCounts[t.name] ?? 0} practice questions</div>
                <div className="flex flex-wrap gap-1.5">
                  {lessons.map((l) => <Link key={l.id} to={`/lessons/${l.id}`} className="chip chip-wrap hover:opacity-80">{l.title}</Link>)}
                </div>
                <button className="btn btn-sm mt-1 self-start" onClick={() => practiceTopic(t.name)}>Practice this topic</button>
              </Card>
            );
          })}
        </div>
      )}

      {tab === 'definitions' && (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {terms.filter((t) => filter(t.term + t.definition)).map((t, i) => (
            <Card key={i} as="div" className="p-4">
              <div className="font-semibold">{t.term}</div>
              <p className="mt-1 text-sm text-muted">{t.definition}</p>
              <Link to={`/lessons/${t.lesson.id}`} className="mt-2 inline-block text-xs font-semibold text-accent">{t.lesson.title}</Link>
            </Card>
          ))}
        </div>
      )}

      {tab === 'researchers' && (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {people.filter((t) => filter(t.name + t.contribution)).map((t, i) => (
            <Card key={i} as="div" className="flex gap-3 p-4">
              <Users size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden />
              <div>
                <div className="font-semibold">{t.name}</div>
                <p className="mt-1 text-sm text-muted">{t.contribution}</p>
                <Link to={`/lessons/${t.lesson.id}`} className="mt-2 inline-block text-xs font-semibold text-accent">{t.lesson.title}</Link>
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === 'examples' && (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {examples.filter((e) => filter(e.text)).map((e, i) => (
            <Card key={i} as="div" className="p-4">
              <p className="text-sm">{e.text}</p>
              <Link to={`/lessons/${e.lesson.id}`} className="mt-2 inline-block text-xs font-semibold text-accent">{e.lesson.title}</Link>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
