import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Bookmark as BookmarkIcon, BookOpen, History, Layers, NotebookPen, Plus, Search, Trash2, X } from 'lucide-react';
import { db } from '@/db/db';
import { getQuestionsByIds } from '@/db/content';
import { SUBJECT_MAP } from '@/data/subjects';
import { Card, Dialog, EmptyState, PageHeader, Tabs, useConfirm, useToast } from '@/components/ui';
import { saveNote, toggleBookmark } from '@/lib/userdata';
import { createAttemptFromIds } from '@/lib/exam/service';
import { defaultConfig } from '@/lib/exam/generator';
import { newCard } from '@/lib/srs';
import { formatDate } from '@/lib/utils';
import { useApp } from '@/state/AppState';
import type { Note } from '@/types';

type Tab = 'notes' | 'bookmarks' | 'mistakes';

export default function Notes() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'notes';
  return (
    <>
      <PageHeader eyebrow="Your study materials" title="Notes & Bookmarks" />
      <Tabs label="Sections" value={tab} onChange={(t) => setParams({ tab: t }, { replace: true })}
        tabs={[{ id: 'notes', label: <><NotebookPen size={14} className="mr-1 inline" />Notes</> }, { id: 'bookmarks', label: <><BookmarkIcon size={14} className="mr-1 inline" />Bookmarks</> }, { id: 'mistakes', label: <><History size={14} className="mr-1 inline" />Mistake history</> }]} />
      {tab === 'notes' && <NotesTab />}
      {tab === 'bookmarks' && <BookmarksTab />}
      {tab === 'mistakes' && <MistakesTab />}
    </>
  );
}

function NotesTab() {
  const notes = useLiveQuery(() => db.notes.orderBy('updatedAt').reverse().toArray(), []);
  const lessons = useLiveQuery(() => db.lessons.toArray(), []);
  const [q, setQ] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [editing, setEditingNote] = useState<Partial<Note> | null>(null);
  /** The tags as typed: splitting them while typing would swallow each comma. */
  const [tagText, setTagText] = useState('');
  const setEditing = (n: Partial<Note> | null) => { setEditingNote(n); if (n?.id !== editing?.id || !n || !editing) setTagText((n?.tags ?? []).join(', ')); };
  const { confirm, confirmNode } = useConfirm();
  const lessonTitle = useMemo(() => new Map((lessons ?? []).map((l) => [l.id, l.title])), [lessons]);
  const tags = useMemo(() => [...new Set((notes ?? []).flatMap((n) => n.tags))].sort(), [notes]);
  const filtered = (notes ?? []).filter((n) => (!tag || n.tags.includes(tag)) && (!q || `${n.title} ${n.body}`.toLowerCase().includes(q.toLowerCase())));

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <input className="input pl-9" placeholder="Search notes" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search notes" />
        </div>
        <button className="btn btn-primary" onClick={() => setEditing({ title: '', body: '', tags: [] })}><Plus size={16} /> New note</button>
      </div>
      {tags.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {tags.map((t) => <button key={t} className={tag === t ? 'chip bg-brand text-white' : 'chip'} onClick={() => setTag(tag === t ? null : t)} aria-pressed={tag === t}>#{t}</button>)}
        </div>
      )}
      {!notes ? null : filtered.length === 0 ? (
        <EmptyState icon={<NotebookPen size={30} />} title={notes.length ? 'No matching notes' : 'No notes yet'} body="Write notes here or from any lesson. They stay on this device and are included in backups." />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((n) => (
            <Card key={n.id} as="article" className="flex flex-col">
              <button className="text-left" onClick={() => setEditing(n)}>
                <h3 className="font-semibold">{n.title}</h3>
                <p className="mt-1 line-clamp-4 whitespace-pre-line text-sm text-muted">{n.body}</p>
              </button>
              <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-3 text-xs text-faint">
                {n.tags.map((t) => <span key={t} className="chip">#{t}</span>)}
                {n.linkedType === 'lesson' && n.linkedId && <Link className="chip" to={`/lessons/${n.linkedId}`}><BookOpen size={12} /> {lessonTitle.get(n.linkedId) ?? 'Lesson'}</Link>}
                <span className="ml-auto">{formatDate(n.updatedAt)}</span>
              </div>
            </Card>
          ))}
        </div>
      )}
      <Dialog open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? 'Edit note' : 'New note'} size="lg"
        footer={<>
          {editing?.id && <button className="btn btn-danger mr-auto" onClick={async () => {
            if (await confirm({ title: 'Delete note?', body: 'This cannot be undone.', danger: true, confirmLabel: 'Delete' })) { await db.notes.delete(editing.id!); setEditing(null); }
          }}><Trash2 size={16} /> Delete</button>}
          <button className="btn" onClick={() => setEditing(null)}>Cancel</button>
          <button className="btn btn-primary" disabled={!editing?.title?.trim() && !editing?.body?.trim()} onClick={async () => { await saveNote({ ...editing!, title: editing!.title ?? '', body: editing!.body ?? '', tags: [...new Set(tagText.split(',').map((t) => t.trim()).filter(Boolean))] }); setEditing(null); }}>Save</button>
        </>}>
        {editing && (
          <div className="flex flex-col gap-3">
            <label><span className="label">Title</span><input className="input" value={editing.title ?? ''} onChange={(e) => setEditing({ ...editing, title: e.target.value })} data-autofocus /></label>
            <label><span className="label">Note</span><textarea className="textarea min-h-56" value={editing.body ?? ''} onChange={(e) => setEditing({ ...editing, body: e.target.value })} /></label>
            <label><span className="label">Tags (comma-separated)</span><input className="input" value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="e.g. erikson, mnemonic" /></label>
          </div>
        )}
      </Dialog>
      {confirmNode}
    </>
  );
}

function BookmarksTab() {
  const data = useLiveQuery(async () => {
    const bms = await db.bookmarks.orderBy('createdAt').reverse().toArray();
    const lessons = await db.lessons.bulkGet(bms.filter((b) => b.type === 'lesson').map((b) => b.refId));
    const questions = await getQuestionsByIds(bms.filter((b) => b.type === 'question').map((b) => b.refId));
    const cards = await db.flashcards.bulkGet(bms.filter((b) => b.type === 'flashcard').map((b) => b.refId));
    return { bms, cards: new Map(cards.filter(Boolean).map((c) => [c!.id, c!])), lessons: new Map(lessons.filter(Boolean).map((l) => [l!.id, l!])), questions: new Map(questions.map((q) => [q.id, q])) };
  }, []);
  if (!data) return null;
  if (!data.bms.length) return <EmptyState icon={<BookmarkIcon size={30} />} title="No bookmarks yet" body="Bookmark lessons, exam questions and flashcards to find them quickly here." />;
  return (
    <ul className="flex flex-col gap-2">
      {data.bms.map((b) => {
        const lesson = b.type === 'lesson' ? data.lessons.get(b.refId) : undefined;
        const q = b.type === 'question' ? data.questions.get(b.refId) : undefined;
        const card = b.type === 'flashcard' ? data.cards.get(b.refId) : undefined;
        if (!lesson && !q && !card) return null;
        return (
          <li key={b.id} className="glass-soft flex items-start gap-3 p-3">
            <div className="min-w-0 flex-1 text-sm">
              {lesson ? (
                <Link to={`/lessons/${lesson.id}`} className="font-semibold hover:text-accent">{lesson.title}<div className="text-xs font-normal text-muted">Lesson · {SUBJECT_MAP[lesson.subject].name}</div></Link>
              ) : card ? (
                <details>
                  <summary className="cursor-pointer font-medium">{card.front}<span className="block text-xs font-normal text-muted">Flashcard{card.subject ? ` · ${SUBJECT_MAP[card.subject].name}` : ''}</span></summary>
                  <p className="mt-1 whitespace-pre-wrap text-xs text-muted">{card.back}</p>
                </details>
              ) : q && (
                <details>
                  <summary className="cursor-pointer font-medium">{q.stem}</summary>
                  <div className="mt-2 text-xs text-muted">Answer: <b className="text-ink">{q.choices[q.answer]}</b><p className="mt-1">{q.explanation}</p></div>
                  <Link className="mt-1 inline-block text-xs font-semibold text-accent" to={`/himmel?question=${q.id}`}>Ask HIMMEL about this</Link>
                </details>
              )}
            </div>
            <button className="btn btn-ghost btn-icon" onClick={() => toggleBookmark(b.type, b.refId)} aria-label="Remove bookmark"><X size={16} /></button>
          </li>
        );
      })}
    </ul>
  );
}

function MistakesTab() {
  const navigate = useNavigate();
  const toast = useToast();
  const { settings } = useApp();
  const data = useLiveQuery(async () => {
    const stats = (await db.questionStats.filter((s) => s.wrong > 0).toArray()).sort((a, b) => b.lastAnsweredAt.localeCompare(a.lastAnsweredAt));
    const qs = await getQuestionsByIds(stats.map((s) => s.questionId));
    return { stats, qs: new Map(qs.map((q) => [q.id, q])) };
  }, []);
  const [filter, setFilter] = useState<'all' | 'still-wrong'>('still-wrong');
  if (!data) return null;
  const list = data.stats.filter((s) => filter === 'all' || !s.lastCorrect).filter((s) => data.qs.has(s.questionId));
  if (!data.stats.length) return <EmptyState icon={<History size={30} />} title="No mistakes recorded" body="Questions you answer incorrectly in exams appear here so you can review them." />;

  async function retake() {
    const ids = list.slice(0, 100).map((s) => s.questionId);
    const a = await createAttemptFromIds(ids, { ...defaultConfig('custom'), title: 'Mistake review', timeLimitMinutes: null, instantFeedback: true, shuffleChoices: settings.shuffleChoices });
    if (a) navigate(`/exams/take/${a.id}`);
  }
  async function toCards() {
    const cards = list.slice(0, 100).map((s) => {
      const q = data!.qs.get(s.questionId)!;
      return newCard({ id: `mq-${q.id}`, front: q.stem, back: `${q.choices[q.answer]}\n\n${q.explanation}`, source: 'custom', subject: q.subject, topic: q.topic });
    });
    const existing = new Set((await db.flashcards.bulkGet(cards.map((c) => c.id))).filter(Boolean).map((c) => c!.id));
    const fresh = cards.filter((c) => !existing.has(c.id));
    await db.flashcards.bulkPut(fresh);
    toast(`${fresh.length} new flashcards added${existing.size ? ` (${existing.size} already existed)` : ''}.`, 'success');
  }

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select className="select !w-auto max-w-full" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Filter mistakes">
          <option value="still-wrong">Still wrong on last attempt</option>
          <option value="all">All questions ever missed</option>
        </select>
        <span className="text-sm text-muted">{list.length} questions</span>
        <div className="ml-auto flex gap-2">
          <button className="btn" onClick={toCards} disabled={!list.length}><Layers size={16} /> Make flashcards</button>
          <button className="btn btn-primary" onClick={retake} disabled={!list.length}>Practice these</button>
        </div>
      </div>
      <ul className="flex flex-col gap-2">
        {list.slice(0, 200).map((s) => {
          const q = data.qs.get(s.questionId)!;
          return (
            <li key={s.questionId} className="glass-soft p-3 text-sm">
              <details>
                <summary className="cursor-pointer">
                  <span className="font-medium">{q.stem}</span>
                  <span className="mt-1 block text-xs text-muted">{SUBJECT_MAP[q.subject].short} · {q.topic} · wrong {s.wrong}× of {s.seen} · last {formatDate(s.lastAnsweredAt)} {s.lastCorrect ? '· now correct ✓' : ''}</span>
                </summary>
                <div className="mt-2 text-xs text-muted">Answer: <b className="text-ink">{q.choices[q.answer]}</b><p className="mt-1">{q.explanation}</p></div>
                <Link className="mt-1 inline-block text-xs font-semibold text-accent" to={`/himmel?question=${q.id}`}>Ask HIMMEL to explain</Link>
              </details>
            </li>
          );
        })}
      </ul>
    </>
  );
}
