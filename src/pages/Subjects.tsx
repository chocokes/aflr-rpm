import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRight } from 'lucide-react';
import { db } from '@/db/db';
import { SUBJECTS } from '@/data/subjects';
import { PageHeader, ProgressBar } from '@/components/ui';
import { pct } from '@/lib/utils';

export default function Subjects() {
  const data = useLiveQuery(async () => ({
    lessons: await db.lessons.toArray(),
    progress: await db.lessonProgress.toArray(),
    counts: await Promise.all(SUBJECTS.map((s) => db.questions.where('subject').equals(s.id).count())),
  }), []);
  if (!data) return null;
  const done = new Set(data.progress.filter((p) => p.completedAt).map((p) => p.lessonId));
  return (
    <>
      <PageHeader eyebrow="Board coverage" title="Subjects & Lessons" subtitle="The four subjects of the PRC Psychometricians Licensure Examination, weighted as in the official exam program." />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {SUBJECTS.map((s, idx) => {
          const lessons = data.lessons.filter((l) => l.subject === s.id);
          const completed = lessons.filter((l) => done.has(l.id)).length;
          return (
            <Link key={s.id} to={`/subjects/${s.id}`} className="glass group flex flex-col gap-3 p-5 hover:shadow-[var(--shadow-glow)]">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-subject" style={{ '--subject': s.color } as CSSProperties}>Subject {idx + 1} · {s.prcWeight}% of the exam</div>
                  <h2 className="mt-1 font-display text-xl font-bold">{s.name}</h2>
                </div>
                <ArrowRight className="mt-1 shrink-0 text-muted transition-transform group-hover:translate-x-1" aria-hidden />
              </div>
              <p className="text-sm text-muted">{s.description}</p>
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="chip chip-muted">{lessons.length} lessons</span>
                <span className="chip chip-muted">{s.topics.length} topics</span>
                <span className="chip chip-muted">{data.counts[idx]} practice questions</span>
              </div>
              <div>
                <div className="mb-1 flex justify-between text-xs text-muted"><span>Lessons completed</span><span>{completed}/{lessons.length}</span></div>
                <ProgressBar value={pct(completed, lessons.length)} label={`${s.name} progress`} />
              </div>
            </Link>
          );
        })}
      </div>
    </>
  );
}
