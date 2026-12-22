import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Bookmark, BookmarkCheck, Bot, CheckCircle2, ChevronLeft, ChevronRight, Circle, ClipboardCheck, Lightbulb, NotebookPen, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { db } from '@/db/db';
import { SUBJECT_MAP } from '@/data/subjects';
import { Card, Dialog, useToast } from '@/components/ui';
import { Markdown } from '@/components/Markdown';
import { saveNote, setLessonComplete, toggleBookmark, touchLesson } from '@/lib/userdata';
import { createAttempt } from '@/lib/exam/service';
import { defaultConfig } from '@/lib/exam/generator';
import { useApp } from '@/state/AppState';
import type { Lesson } from '@/types';
import NotFound from './NotFound';

const LESSON_STATUS_NOTE: Partial<Record<NonNullable<Lesson['status']>, string>> = {
  VERIFIED: 'This lesson is original study material for AFLR RPm, written with AI assistance from the cited textbooks and reviewed by the human expert named above.',
  AI_GENERATED: 'This lesson is original study material for AFLR RPm, written with AI assistance from the cited textbooks. Independent AI models from other families checked it for factual errors, but no human expert has reviewed it yet.',
  REVIEW_REQUIRED: 'This lesson is original study material for AFLR RPm, written with AI assistance from the cited textbooks. It has not yet passed independent review, so double-check anything important against your textbook.',
};

function LessonStatusChip({ status = 'REVIEW_REQUIRED', reviewer }: { status?: Lesson['status']; reviewer?: string }) {
  if (status === 'VERIFIED') return <span data-testid="lesson-status" className="chip chip-success" title={reviewer ? `Reviewed by ${reviewer}` : undefined}><ShieldCheck size={12} /> Expert-reviewed</span>;
  if (status === 'AI_GENERATED') return <span data-testid="lesson-status" className="chip" title="Checked by independent AI models; not yet reviewed by a human expert"><ShieldCheck size={12} /> AI-checked · expert review pending</span>;
  return <span data-testid="lesson-status" className="chip chip-warning" title="Not yet independently reviewed"><ShieldAlert size={12} /> Review pending</span>;
}

export default function LessonView() {
  const { lessonId = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { settings } = useApp();
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteBody, setNoteBody] = useState('');
  const data = useLiveQuery(async () => {
    const lesson = await db.lessons.get(lessonId);
    if (!lesson) return { lesson: null };
    const siblings = (await db.lessons.where('subject').equals(lesson.subject).toArray()).sort((a, b) => a.order - b.order);
    return {
      lesson, siblings,
      progress: await db.lessonProgress.get(lessonId),
      bookmarked: !!(await db.bookmarks.get(`lesson:${lessonId}`)),
      notes: await db.notes.where('linkedId').equals(lessonId).toArray(),
    };
  }, [lessonId]);

  useEffect(() => {
    if (data?.lesson) void touchLesson(data.lesson.id, data.lesson.subject);
  }, [data?.lesson?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return null;
  if (!data.lesson) return <NotFound />;
  const { lesson, siblings = [], progress, bookmarked, notes = [] } = data;
  const subject = SUBJECT_MAP[lesson.subject];
  const idx = siblings.findIndex((l) => l.id === lesson.id);
  const prev = siblings[idx - 1];
  const next = siblings[idx + 1];
  const completed = !!progress?.completedAt;

  async function practice() {
    const cfg = { ...defaultConfig('topic'), subjects: [lesson.subject], topics: lesson.topics, count: 15, timeLimitMinutes: 20, title: `${lesson.title} — practice`, instantFeedback: true, shuffleChoices: settings.shuffleChoices };
    const { attempt, warnings } = await createAttempt(cfg);
    warnings.forEach((w) => toast(w));
    if (attempt) navigate(`/exams/take/${attempt.id}`);
  }

  return (
    <article className="mx-auto flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link to={`/subjects/${lesson.subject}`} className="link-tap gap-1 font-semibold text-accent-on-bg"><ChevronLeft size={16} /> {subject.name}</Link>
        <span className="text-faint">· Lesson {lesson.order} of {siblings.length} · {lesson.readingMinutes} min read</span>
      </div>
      <header className="glass p-5 sm:p-7">
        <h1 className="page-title">{lesson.title}</h1>
        <p className="mt-2 text-muted">{lesson.summary}</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <LessonStatusChip status={lesson.status} reviewer={lesson.reviewer} />
          {lesson.topics.map((t) => <span key={t} className="chip chip-wrap">{t}</span>)}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className={completed ? 'btn' : 'btn btn-primary'} onClick={async () => { await setLessonComplete(lesson.id, lesson.subject, !completed); toast(completed ? 'Marked as not complete' : 'Lesson completed — nice work!', 'success'); }}>
            {completed ? <CheckCircle2 size={16} className="text-success" /> : <Circle size={16} />} {completed ? 'Completed' : 'Mark complete'}
          </button>
          <button className="btn" onClick={async () => { const on = await toggleBookmark('lesson', lesson.id); toast(on ? 'Lesson bookmarked' : 'Bookmark removed'); }} aria-pressed={bookmarked}>
            {bookmarked ? <BookmarkCheck size={16} className="text-accent" /> : <Bookmark size={16} />} {bookmarked ? 'Bookmarked' : 'Bookmark'}
          </button>
          <button className="btn" onClick={() => setNoteOpen(true)}><NotebookPen size={16} /> Add note</button>
          <Link className="btn" to={`/himmel?lesson=${lesson.id}`}><Bot size={16} /> Ask HIMMEL</Link>
          <button className="btn" onClick={practice}><ClipboardCheck size={16} /> Practice</button>
        </div>
      </header>

      {lesson.sections.map((s) => (
        <Card key={s.heading}>
          <h2 className="section-title mb-1">{s.heading}</h2>
          <Markdown text={s.body} />
        </Card>
      ))}

      {lesson.keyTerms.length > 0 && (
        <Card>
          <h2 className="section-title mb-3">Key definitions</h2>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {lesson.keyTerms.map((t) => (
              <div key={t.term} className="glass-soft p-3">
                <dt className="font-semibold">{t.term}</dt>
                <dd className="mt-1 text-sm text-muted">{t.definition}</dd>
              </div>
            ))}
          </dl>
        </Card>
      )}

      {lesson.theorists.length > 0 && (
        <Card>
          <h2 className="section-title mb-3 flex items-center gap-2"><Users size={18} className="text-accent" /> Researchers & theorists</h2>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {lesson.theorists.map((t) => (
              <li key={t.name} className="glass-soft p-3"><div className="font-semibold">{t.name}</div><div className="mt-1 text-sm text-muted">{t.contribution}</div></li>
            ))}
          </ul>
        </Card>
      )}

      {lesson.examples.length > 0 && (
        <Card>
          <h2 className="section-title mb-3 flex items-center gap-2"><Lightbulb size={18} className="text-warning" /> Practical examples</h2>
          <ul className="flex flex-col gap-2">{lesson.examples.map((e, i) => <li key={i} className="glass-soft p-3 text-sm">{e}</li>)}</ul>
        </Card>
      )}

      {notes.length > 0 && (
        <Card>
          <h2 className="section-title mb-2">Your notes</h2>
          <ul className="flex flex-col gap-2">{notes.map((n) => <li key={n.id} className="glass-soft whitespace-pre-wrap p-3 text-sm">{n.body}</li>)}</ul>
        </Card>
      )}

      <Card as="div" className="text-xs text-muted">
        <div className="mb-1 font-semibold text-ink">References</div>
        <ul className="list-disc pl-5">{lesson.references.map((r) => <li key={r}>{r}</li>)}</ul>
        <p className="mt-2">{LESSON_STATUS_NOTE[lesson.status ?? 'REVIEW_REQUIRED'] ?? LESSON_STATUS_NOTE.REVIEW_REQUIRED} Always check your school's syllabus and the latest PRC Table of Specifications.</p>
      </Card>

      <nav className="flex justify-between gap-2" aria-label="Lesson navigation">
        {prev ? <Link className="btn" to={`/lessons/${prev.id}`}><ChevronLeft size={16} /> <span className="hidden sm:inline">{prev.title}</span><span className="sm:hidden">Previous</span></Link> : <span />}
        {next ? <Link className="btn btn-primary" to={`/lessons/${next.id}`}><span className="hidden sm:inline">{next.title}</span><span className="sm:hidden">Next</span> <ChevronRight size={16} /></Link> : <span />}
      </nav>

      <Dialog open={noteOpen} onClose={() => setNoteOpen(false)} title={`Note on “${lesson.title}”`}
        footer={<><button className="btn" onClick={() => setNoteOpen(false)}>Cancel</button><button className="btn btn-primary" disabled={!noteBody.trim()} onClick={async () => {
          await saveNote({ title: lesson.title, body: noteBody, tags: [subject.short], linkedType: 'lesson', linkedId: lesson.id });
          setNoteBody(''); setNoteOpen(false); toast('Note saved', 'success');
        }}>Save note</button></>}>
        <label className="label" htmlFor="lesson-note">Your note</label>
        <textarea id="lesson-note" className="textarea" rows={6} value={noteBody} onChange={(e) => setNoteBody(e.target.value)} placeholder="Write what you want to remember…" />
      </Dialog>
    </article>
  );
}
