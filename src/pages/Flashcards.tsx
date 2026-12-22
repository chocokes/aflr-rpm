import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, Layers, Pencil, Plus, RotateCcw, Search, Sparkles, Trash2 } from 'lucide-react';
import { db } from '@/db/db';
import { SUBJECTS, SUBJECT_MAP } from '@/data/subjects';
import { Card, Dialog, EmptyState, PageHeader, Spinner, Stat, Tabs, useConfirm, useToast } from '@/components/ui';
import { confidenceScore, isDue, newCard, RATING_LABEL, review, type Rating } from '@/lib/srs';
import { logStudy } from '@/lib/studyTimer';
import { toggleBookmark } from '@/lib/userdata';
import { cx, uid } from '@/lib/utils';
import type { Flashcard, SubjectId } from '@/types';

type Tab = 'review' | 'browse' | 'create';

function intervalPreview(card: Flashcard, r: Rating): string {
  const next = review(card, r);
  const ms = new Date(next.due).getTime() - Date.now();
  if (ms < 3_600_000) return `${Math.max(1, Math.round(ms / 60_000))}m`;
  const d = Math.round(ms / 86_400_000);
  return d >= 30 ? `${Math.round(d / 30)}mo` : `${d}d`;
}

export default function Flashcards() {
  const [tab, setTab] = useState<Tab>('review');
  const [subject, setSubject] = useState<SubjectId | 'all'>('all');
  const cards = useLiveQuery(() => db.flashcards.toArray(), [], undefined);
  const marked = useLiveQuery(async () => new Set((await db.bookmarks.where('type').equals('flashcard').toArray()).map((b) => b.refId)), [], new Set<string>());
  if (!cards) return null;
  const scoped = cards.filter((c) => subject === 'all' || c.subject === subject);
  const due = scoped.filter((c) => isDue(c));
  const learned = scoped.filter((c) => c.reps >= 2).length;

  return (
    <>
      <PageHeader eyebrow="Spaced repetition" title="Flashcards" subtitle="Cards you find hard come back sooner; easy ones are spaced further apart (SM-2 algorithm)." />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Due now" value={due.length} icon={<RotateCcw size={18} />} tone="warning" />
        <Stat label="Total cards" value={scoped.length} icon={<Layers size={18} />} />
        <Stat label="Learned" value={learned} hint="Reviewed successfully 2+ times" icon={<Sparkles size={18} />} tone="success" />
        <div className="glass p-4">
          <label className="label" htmlFor="fc-subject">Deck</label>
          <select id="fc-subject" className="select" value={subject} onChange={(e) => setSubject(e.target.value as SubjectId | 'all')}>
            <option value="all">All subjects</option>
            {SUBJECTS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>
      <Tabs label="Flashcard sections" value={tab} onChange={setTab} tabs={[{ id: 'review', label: `Review (${due.length})` }, { id: 'browse', label: 'Browse' }, { id: 'create', label: 'Create' }]} />
      {tab === 'review' && <ReviewSession key={subject} due={due} marked={marked} />}
      {tab === 'browse' && <Browse cards={scoped} marked={marked} />}
      {tab === 'create' && <Create />}
    </>
  );
}

function BookmarkButton({ id, on, className }: { id: string; on: boolean; className?: string }) {
  return (
    <button className={cx('btn btn-ghost btn-sm btn-icon', className)} aria-pressed={on} aria-label={on ? 'Remove bookmark' : 'Bookmark this card'} onClick={() => void toggleBookmark('flashcard', id)}>
      {on ? <BookmarkCheck size={16} className="text-accent" /> : <Bookmark size={16} />}
    </button>
  );
}

function ReviewSession({ due, marked }: { due: Flashcard[]; marked: Set<string> }) {
  const [queue, setQueue] = useState<Flashcard[]>(() => due.slice().sort((a, b) => a.due.localeCompare(b.due)));
  const [flipped, setFlipped] = useState(false);
  const [done, setDone] = useState(0);
  const [at, setAt] = useState(0);
  const pos = Math.min(at, Math.max(0, queue.length - 1));
  const card = queue[pos];
  /** Look at another card of this session without rating this one. */
  const move = (step: number) => { setAt(Math.max(0, Math.min(queue.length - 1, pos + step))); setFlipped(false); };

  useEffect(() => {
    // Pick up newly-due cards only when the session is empty (avoids reshuffling mid-review).
    if (!queue.length && due.length) setQueue(due.slice().sort((a, b) => a.due.localeCompare(b.due)));
  }, [due, queue.length]);

  async function rate(r: Rating) {
    if (!card) return;
    const updated = review(card, r);
    await db.flashcards.put(updated);
    setDone((n) => n + 1);
    setFlipped(false);
    setQueue((q) => {
      const rest = q.filter((_, i) => i !== pos);
      return r === 0 ? [...rest, updated] : rest; // "Again" cards come back in this session
    });
    void logStudy('flashcards', 0, 1);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || t.closest('input, textarea, select, [role=dialog]')) return;
      // Space and Enter belong to the focused button or link (the card itself is one).
      if ((e.key === ' ' || e.key === 'Enter') && !t.closest('button, a')) { e.preventDefault(); setFlipped((f) => !f); }
      if (e.key === 'ArrowRight') move(1);
      if (e.key === 'ArrowLeft') move(-1);
      if (flipped && ['1', '2', '3', '4'].includes(e.key)) void rate((Number(e.key) - 1) as Rating);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!card) {
    return <EmptyState icon={<Sparkles size={32} />} title={done ? `Session complete — ${done} reviews!` : 'No cards due right now'} body="Come back later, or create new cards from lessons, your mistakes, or with HIMMEL." />;
  }
  const conf = confidenceScore(card);
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <div className="flex items-center justify-between gap-2 text-sm text-muted">
        <span>{queue.length} left in this session</span>
        <span className="flex items-center gap-2">{done} reviewed <BookmarkButton id={card.id} on={marked.has(card.id)} /></span>
      </div>
      <div className="flip-scene">
        <button className={cx('flip-card block h-72 w-full sm:h-80', flipped && 'is-flipped')} onClick={() => setFlipped((f) => !f)} aria-label={flipped ? 'Show question side' : 'Reveal answer'} aria-live="polite">
          <div className="flip-face glass flex flex-col items-center justify-center gap-3 p-6 text-center">
            <span className="chip chip-muted">{card.subject ? SUBJECT_MAP[card.subject].short : 'General'} · {card.source === 'ai' ? 'AI-generated' : card.source === 'glossary' ? 'Glossary' : 'My card'}</span>
            <div className="max-h-48 overflow-y-auto text-lg font-semibold sm:text-xl">{card.front}</div>
            <span className="text-xs text-faint">Tap or press Space to flip</span>
          </div>
          <div className="flip-face flip-back glass-strong flex flex-col items-center justify-center gap-3 p-6 text-center">
            <div className="max-h-56 overflow-y-auto whitespace-pre-wrap text-base">{card.back}</div>
            {card.source === 'ai' && <span className="chip chip-warning">AI-generated — verify with your lessons</span>}
          </div>
        </button>
      </div>
      {flipped ? (
        <div className="grid grid-cols-4 gap-2">
          {([0, 1, 2, 3] as Rating[]).map((r) => (
            <button key={r} className={cx('btn flex-col gap-0.5 py-2', r === 0 && 'btn-danger', r === 2 && 'btn-primary')} onClick={() => rate(r)}>
              <span>{RATING_LABEL[r]}</span><span className="text-[0.7rem] font-normal opacity-80">{intervalPreview(card, r)}</span>
            </button>
          ))}
        </div>
      ) : (
        <button className="btn btn-primary" onClick={() => setFlipped(true)}>Show answer</button>
      )}
      <div className="flex items-center justify-between gap-2">
        <button className="btn btn-sm" onClick={() => move(-1)} disabled={pos === 0}><ChevronLeft size={15} /> Previous</button>
        <p className="text-center text-xs text-faint">Card {pos + 1} of {queue.length} · Confidence: {conf == null ? 'new' : `${conf}%`}<span className="hidden sm:inline"> · Keys 1–4 rate after flipping, ← → move</span></p>
        <button className="btn btn-sm" onClick={() => move(1)} disabled={pos >= queue.length - 1}>Next <ChevronRight size={15} /></button>
      </div>
    </div>
  );
}

function Browse({ cards, marked }: { cards: Flashcard[]; marked: Set<string> }) {
  const [q, setQ] = useState('');
  const [onlyMarked, setOnlyMarked] = useState(false);
  const [editing, setEditing] = useState<Flashcard | null>(null);
  const { confirm, confirmNode } = useConfirm();
  const matches = useMemo(() => cards.filter((c) => (!onlyMarked || marked.has(c.id)) && (!q || (c.front + c.back).toLowerCase().includes(q.toLowerCase()))), [cards, q, onlyMarked, marked]);
  const filtered = matches.slice(0, 300);
  return (
    <>
      <label className="relative mb-3 block">
        <span className="sr-only">Search cards</span>
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" aria-hidden />
        <input className="input pl-9" placeholder="Search cards…" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <label className="mb-3 flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={onlyMarked} onChange={(e) => setOnlyMarked(e.target.checked)} /> Bookmarked only ({cards.filter((c) => marked.has(c.id)).length})</label>
      {matches.length === 0 && <p className="text-sm text-muted">{onlyMarked ? 'No bookmarked cards here yet. Tap the bookmark on a card to keep it.' : 'No cards match.'}</p>}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {filtered.map((c) => {
          const conf = confidenceScore(c);
          return (
            <Card key={c.id} as="div" className="flex flex-col gap-1 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 font-semibold">{c.front}</div>
                <div className="-mr-2 -mt-1 flex shrink-0">
                  <BookmarkButton id={c.id} on={marked.has(c.id)} />
                  {c.source !== 'glossary' && (<>
                    <button className="btn btn-ghost btn-sm btn-icon" aria-label="Edit card" onClick={() => setEditing(c)}><Pencil size={15} /></button>
                    <button className="btn btn-ghost btn-sm btn-icon" aria-label="Delete card" onClick={async () => { if (await confirm({ title: 'Delete this card?', body: c.front, confirmLabel: 'Delete', danger: true })) { await db.flashcards.delete(c.id); await db.bookmarks.delete(`flashcard:${c.id}`); } }}><Trash2 size={15} /></button>
                  </>)}
                </div>
              </div>
              <div className="line-clamp-3 whitespace-pre-wrap text-sm text-muted">{c.back}</div>
              <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                <span className="chip chip-muted">{c.source === 'ai' ? 'AI-generated' : c.source}</span>
                <span className="chip chip-muted">Due {new Date(c.due).toLocaleDateString()}</span>
                <span className="chip chip-muted">Confidence {conf == null ? '—' : `${conf}%`}</span>
              </div>
            </Card>
          );
        })}
      </div>
      {matches.length > 300 && <p className="mt-3 text-center text-xs text-muted">Showing the first 300 of {matches.length} — search to narrow down.</p>}
      <EditCard card={editing} onClose={() => setEditing(null)} />
      {confirmNode}
    </>
  );
}

/** Edits the text of a card the student made; its review schedule stays as it is. */
function EditCard({ card, onClose }: { card: Flashcard | null; onClose: () => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState<Pick<Flashcard, 'front' | 'back' | 'subject'>>({ front: '', back: '' });
  useEffect(() => { if (card) setDraft({ front: card.front, back: card.back, subject: card.subject }); }, [card]);
  return (
    <Dialog open={!!card} onClose={onClose} title="Edit card"
      footer={<>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={!draft.front.trim() || !draft.back.trim()} onClick={async () => {
          await db.flashcards.update(card!.id, { front: draft.front.trim(), back: draft.back.trim(), subject: draft.subject });
          toast('Card updated', 'success');
          onClose();
        }}>Save</button>
      </>}>
      <div className="flex flex-col gap-3">
        <label><span className="label">Front (question / term)</span><textarea className="textarea" rows={3} maxLength={600} value={draft.front} onChange={(e) => setDraft({ ...draft, front: e.target.value })} data-autofocus /></label>
        <label><span className="label">Back (answer / definition)</span><textarea className="textarea" rows={5} maxLength={1500} value={draft.back} onChange={(e) => setDraft({ ...draft, back: e.target.value })} /></label>
        <label><span className="label">Subject</span><select className="select" value={draft.subject ?? ''} onChange={(e) => setDraft({ ...draft, subject: (e.target.value || undefined) as SubjectId | undefined })}><option value="">General</option>{SUBJECTS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      </div>
    </Dialog>
  );
}

function Create() {
  const toast = useToast();
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [subject, setSubject] = useState<SubjectId | ''>('');
  const [aiTopic, setAiTopic] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiCards, setAiCards] = useState<{ front: string; back: string; keep: boolean }[]>([]);
  const [aiMeta, setAiMeta] = useState('');

  async function addCustom() {
    await db.flashcards.put(newCard({ id: uid('fc'), front: front.trim(), back: back.trim(), source: 'custom', subject: subject || undefined }));
    setFront(''); setBack('');
    toast('Card added', 'success');
  }

  async function generate() {
    setAiBusy(true);
    setAiCards([]);
    try {
      const { generateFlashcards } = await import('@/ai/tasks');
      const res = await generateFlashcards(aiTopic, subject || undefined);
      setAiCards(res.cards.map((c) => ({ ...c, keep: true })));
      setAiMeta(`${res.provider}${res.model ? ` · ${res.model}` : ''}`);
      if (!res.cards.length) toast('HIMMEL could not produce usable cards for that topic. Try rephrasing.', 'error');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setAiBusy(false);
    }
  }

  async function saveAi() {
    const keep = aiCards.filter((c) => c.keep);
    await db.flashcards.bulkPut(keep.map((c) => newCard({ id: uid('ai'), front: c.front, back: c.back, source: 'ai', subject: subject || undefined, topic: aiTopic })));
    toast(`${keep.length} AI-generated cards added`, 'success');
    setAiCards([]);
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card className="flex flex-col gap-3">
        <h2 className="section-title flex items-center gap-2"><Plus size={18} /> Custom card</h2>
        <div><label className="label" htmlFor="fc-front">Front (question / term)</label><textarea id="fc-front" className="textarea" rows={3} value={front} onChange={(e) => setFront(e.target.value)} maxLength={600} /></div>
        <div><label className="label" htmlFor="fc-back">Back (answer / definition)</label><textarea id="fc-back" className="textarea" rows={4} value={back} onChange={(e) => setBack(e.target.value)} maxLength={1500} /></div>
        <div><label className="label" htmlFor="fc-sub">Subject</label>
          <select id="fc-sub" className="select" value={subject} onChange={(e) => setSubject(e.target.value as SubjectId)}><option value="">General</option>{SUBJECTS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </div>
        <button className="btn btn-primary" disabled={!front.trim() || !back.trim()} onClick={addCustom}>Add card</button>
      </Card>
      <Card className="flex flex-col gap-3">
        <h2 className="section-title flex items-center gap-2"><Sparkles size={18} className="text-accent" /> Generate with HIMMEL</h2>
        <p className="text-sm text-muted">HIMMEL drafts cards from your verified lessons. AI-generated cards are labelled and should be checked against your materials.</p>
        <div><label className="label" htmlFor="fc-ai">Topic</label><input id="fc-ai" className="input" value={aiTopic} onChange={(e) => setAiTopic(e.target.value)} placeholder="e.g. Types of reliability" maxLength={120} /></div>
        <button className="btn btn-primary" disabled={!aiTopic.trim() || aiBusy} onClick={generate}>{aiBusy ? <><Spinner /> Generating…</> : 'Generate cards'}</button>
        {aiCards.length > 0 && (
          <>
            <div className="text-xs text-muted">Generated by {aiMeta}</div>
            <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto">
              {aiCards.map((c, i) => (
                <li key={i} className="glass-soft flex gap-2 p-3 text-sm">
                  <input type="checkbox" checked={c.keep} aria-label="Keep this card" onChange={() => setAiCards((a) => a.map((x, j) => (j === i ? { ...x, keep: !x.keep } : x)))} className="mt-1" />
                  <div><div className="font-semibold">{c.front}</div><div className="text-muted">{c.back}</div></div>
                </li>
              ))}
            </ul>
            <button className="btn" onClick={saveAi}>Save {aiCards.filter((c) => c.keep).length} cards</button>
          </>
        )}
      </Card>
    </div>
  );
}
