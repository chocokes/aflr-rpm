import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, CircleAlert, Clock, History, Layers, ListChecks, Pencil, Plus, RotateCcw, Search, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react';
import { db } from '@/db/db';
import { SUBJECTS, SUBJECT_MAP } from '@/data/subjects';
import { Card, Dialog, EmptyState, KyleAvatar, PageHeader, Spinner, Stat, Tabs, useConfirm, useToast } from '@/components/ui';
import { CardHelp, CardHistory, mistakeNote, NoteField } from '@/components/flashcards/CardHelp';
import { cardStatus, isRepeatedMistake } from '@/lib/learning/cards';
import { addEarlierMistakes, earlierMistakes } from '@/lib/learning/cardStore';
import { overdueCards, waitingCards } from '@/lib/learning/data';
import { confidenceScore, isDue, isMistakeCard, newCard, RATING_LABEL, review, type Rating } from '@/lib/srs';
import { logStudy } from '@/lib/studyTimer';
import { deleteCard, rateCard, toggleBookmark } from '@/lib/userdata';
import { cx, formatDate, uid } from '@/lib/utils';
import type { Difficulty, Flashcard, SubjectId } from '@/types';

type Tab = 'review' | 'browse' | 'create';
type Source = 'all' | 'mistake' | 'glossary' | 'custom' | 'ai';
type Show = 'all' | 'due' | 'new' | 'learning' | 'learned' | 'repeated' | 'bookmarked';
interface Filters { subject: SubjectId | 'all'; topic: string; difficulty: Difficulty | 'all'; source: Source; show: Show }
const SOURCE_LABEL: Record<Source, string> = { all: 'All cards', mistake: 'My mistakes', glossary: 'Glossary', custom: 'My own cards', ai: 'AI-generated' };
const SHOW_LABEL: Record<Show, string> = { all: 'Any status', due: 'Waiting for review', new: 'New', learning: 'Learning', learned: 'Learned', repeated: 'Missed again and again', bookmarked: 'Bookmarked' };
const sourceOf = (c: Flashcard): Source => (isMistakeCard(c) ? 'mistake' : (c.source as Source));

function matches(c: Flashcard, f: Filters, marked: Set<string>): boolean {
  return (f.subject === 'all' || c.subject === f.subject) && (!f.topic || c.topic === f.topic) && (f.difficulty === 'all' || c.difficulty === f.difficulty)
    && (f.source === 'all' || sourceOf(c) === f.source)
    && (f.show === 'all' || (f.show === 'bookmarked' ? marked.has(c.id) : f.show === 'repeated' ? isRepeatedMistake(c) : f.show === 'due' ? waitingCards([c]).length > 0 : cardStatus(c) === f.show));
}
/** What to review first: cards already being learned and mistakes, the longest waiting first; then new cards. */
const reviewOrder = (cards: Flashcard[]) => {
  const waiting = waitingCards(cards).sort((a, b) => a.due.localeCompare(b.due));
  const ids = new Set(waiting.map((c) => c.id));
  return [...waiting, ...cards.filter((c) => isDue(c) && !ids.has(c.id))];
};

function intervalPreview(card: Flashcard, r: Rating): string {
  const next = review(card, r);
  const ms = new Date(next.due).getTime() - Date.now();
  if (ms < 3_600_000) return `${Math.max(1, Math.round(ms / 60_000))}m`;
  const d = Math.round(ms / 86_400_000);
  return d >= 30 ? `${Math.round(d / 30)}mo` : `${d}d`;
}

export default function Flashcards() {
  const [params] = useSearchParams();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('review');
  const [showFilters, setShowFilters] = useState(false); // phones only; larger screens always show them
  const [filters, setFilters] = useState<Filters>(() => ({
    subject: SUBJECTS.some((s) => s.id === params.get('subject')) ? (params.get('subject') as SubjectId) : 'all', topic: params.get('topic') ?? '', difficulty: 'all',
    source: (['mistake', 'glossary', 'custom', 'ai'] as const).find((x) => x === params.get('source')) ?? 'all', show: 'all',
  }));
  const cards = useLiveQuery(() => db.flashcards.toArray(), [], undefined);
  const earlier = useLiveQuery(async () => (await earlierMistakes()).length, [], 0);
  const marked = useLiveQuery(async () => new Set((await db.bookmarks.where('type').equals('flashcard').toArray()).map((b) => b.refId)), [], new Set<string>());
  const [adding, setAdding] = useState(false);
  if (!cards) return null;
  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const scoped = cards.filter((c) => matches(c, filters, marked));
  const queue = reviewOrder(scoped);
  const waiting = waitingCards(scoped).length;
  const overdue = overdueCards(cards).length;
  const topics = filters.subject === 'all' ? [] : [...new Set(cards.filter((c) => c.subject === filters.subject && c.topic).map((c) => c.topic!))].sort();
  const filtered = JSON.stringify({ ...filters }) !== JSON.stringify({ subject: 'all', topic: '', difficulty: 'all', source: 'all', show: 'all' });

  async function addEarlier() {
    setAdding(true);
    try { const n = await addEarlierMistakes(); toast(`${n} ${n === 1 ? 'card' : 'cards'} made from your earlier mistakes.`, 'success'); } catch { toast('The cards could not be saved. This device’s storage may be full.', 'error'); } finally { setAdding(false); }
  }

  return (
    <>
      <PageHeader eyebrow="Spaced repetition" title="Smart Flashcards" subtitle="Questions you get wrong become cards by themselves. Hard cards come back sooner, easy ones later." />
      {overdue >= 5 && tab === 'review' && (
        <div className="glass mb-4 flex items-center gap-3 p-3.5 text-sm" role="note" data-testid="cards-overdue">
          <KyleAvatar size={40} />
          <p className="min-w-0"><b>{overdue} cards have been waiting since before today.</b> You don’t have to finish them all. Ten good minutes already helps you remember.</p>
        </div>
      )}
      {earlier > 0 && (
        <div className="glass mb-4 flex flex-wrap items-center gap-3 p-3.5 text-sm" role="note" data-testid="cards-earlier">
          <CircleAlert size={18} className="shrink-0 text-accent" aria-hidden />
          <p className="min-w-0 flex-[1_1_14rem]">{earlier} {earlier === 1 ? 'question you missed has' : 'questions you missed have'} no card yet.</p>
          <button className="btn btn-sm btn-primary" disabled={adding} onClick={addEarlier}>{adding ? <Spinner size={14} /> : <Plus size={15} />} Make {earlier === 1 ? 'the card' : 'these cards'}</button>
        </div>
      )}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Waiting for review" value={waiting} icon={<RotateCcw size={18} />} tone="warning" />
        <Stat label="From my mistakes" value={scoped.filter(isMistakeCard).length} icon={<ListChecks size={18} />} tone="danger" />
        <Stat label="New cards" value={scoped.filter((c) => cardStatus(c) === 'new').length} hint={`of ${scoped.length} cards`} icon={<Layers size={18} />} />
        <Stat label="Learned" value={scoped.filter((c) => c.reps >= 2).length} hint="Reviewed well 2+ times" icon={<Sparkles size={18} />} tone="success" />
      </div>
      <Card className="mb-4" aria-label="Filter cards">
        <button className="btn btn-sm w-full sm:hidden" aria-expanded={showFilters} aria-controls="card-filters" onClick={() => setShowFilters((v) => !v)}><SlidersHorizontal size={15} /> {filtered ? 'Filters (on)' : 'Filters'}</button>
        <div id="card-filters" className={cx('grid-cols-1 gap-3 min-[420px]:grid-cols-2 sm:grid lg:grid-cols-5', showFilters ? 'mt-3 grid sm:mt-0' : 'hidden')}>
          <label><span className="label">Subject</span><select className="select" value={filters.subject} onChange={(e) => set({ subject: e.target.value as Filters['subject'], topic: '' })}><option value="all">All subjects</option>{SUBJECTS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label><span className="label">Topic</span><select className="select" value={filters.topic} disabled={filters.subject === 'all'} onChange={(e) => set({ topic: e.target.value })}><option value="">{filters.subject === 'all' ? 'Choose a subject first' : 'All topics'}</option>{topics.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
          <label><span className="label">Difficulty</span><select className="select" value={filters.difficulty} onChange={(e) => set({ difficulty: e.target.value as Filters['difficulty'] })}><option value="all">Any difficulty</option><option value="easy">Easy</option><option value="moderate">Moderate</option><option value="difficult">Difficult</option></select></label>
          <label><span className="label">Made from</span><select className="select" value={filters.source} onChange={(e) => set({ source: e.target.value as Source })}>{(Object.keys(SOURCE_LABEL) as Source[]).map((x) => <option key={x} value={x}>{SOURCE_LABEL[x]}</option>)}</select></label>
          <label><span className="label">Status</span><select className="select" value={filters.show} onChange={(e) => set({ show: e.target.value as Show })}>{(Object.keys(SHOW_LABEL) as Show[]).map((x) => <option key={x} value={x}>{SHOW_LABEL[x]}</option>)}</select></label>
        </div>
        {filtered && <button className="btn btn-sm mt-3" onClick={() => setFilters({ subject: 'all', topic: '', difficulty: 'all', source: 'all', show: 'all' })}>Clear filters</button>}
      </Card>
      <Tabs label="Flashcard sections" value={tab} onChange={setTab} tabs={[{ id: 'review', label: `Review (${queue.length})` }, { id: 'browse', label: `Browse (${scoped.length})` }, { id: 'create', label: 'Create' }]} />
      {tab === 'review' && <ReviewSession key={JSON.stringify(filters)} due={queue} all={cards} marked={marked} />}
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

function ReviewSession({ due, all, marked }: { due: Flashcard[]; all: Flashcard[]; marked: Set<string> }) {
  const [queue, setQueue] = useState<Flashcard[]>(due);
  const [flipped, setFlipped] = useState(false);
  const [choices, setChoices] = useState(false);
  const [done, setDone] = useState(0);
  const [at, setAt] = useState(0);
  const pos = Math.min(at, Math.max(0, queue.length - 1));
  // The stored card, so a note written a moment ago is there when coming back to it.
  const card = all.find((c) => c.id === queue[pos]?.id) ?? queue[pos];
  /** Look at another card of this session without rating this one. */
  const move = (step: number) => { setAt(Math.max(0, Math.min(queue.length - 1, pos + step))); setFlipped(false); setChoices(false); };
  /** A related card: bring it to the front of this session, whether or not it is due. */
  const openCard = (c: Flashcard) => { setQueue((q) => [c, ...q.filter((x) => x.id !== c.id)]); setAt(0); setFlipped(false); setChoices(false); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  useEffect(() => {
    // Pick up newly-due cards only when the session is empty (avoids reshuffling mid-review).
    if (!queue.length && due.length) setQueue(due);
  }, [due, queue.length]);

  async function rate(r: Rating) {
    if (!card) return;
    const updated = await rateCard(card, r);
    setDone((n) => n + 1);
    setFlipped(false);
    setChoices(false);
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
    return <EmptyState icon={<Sparkles size={32} />} title={done ? `Session complete: ${done} ${done === 1 ? 'review' : 'reviews'}!` : 'No cards to review here'} body={done ? 'Well done. The cards come back on the day you are about to forget them.' : 'Nothing is waiting with these filters. Take an exam, and the questions you miss will appear here.'} />;
  }
  const conf = confidenceScore(card);
  const mistake = isMistakeCard(card);
  const note = mistake ? mistakeNote(card) : null;
  const late = overdueCards([card]).length > 0;
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <div className="flex items-center justify-between gap-2 text-sm text-muted">
        <span>{queue.length} left in this session</span>
        <span className="flex items-center gap-2">{done} reviewed <BookmarkButton id={card.id} on={marked.has(card.id)} /></span>
      </div>
      <div className="flip-scene">
        <button className={cx('flip-card block h-80 w-full sm:h-[22rem]', flipped && 'is-flipped')} onClick={() => setFlipped((f) => !f)} aria-label={flipped ? 'Show question side' : 'Reveal answer'} aria-live="polite">
          <div className="flip-face glass flex flex-col items-center justify-center gap-3 p-5 text-center sm:p-6">
            <span className="flex max-w-full flex-wrap justify-center gap-1.5">
              <span className="chip chip-wrap chip-muted">{card.subject ? SUBJECT_MAP[card.subject].short : 'General'}{mistake && card.topic ? ` · ${card.topic}` : ''}</span>
              <span className={cx('chip', mistake ? 'chip-danger' : 'chip-muted')}>{mistake ? 'From a mistake' : card.source === 'ai' ? 'AI-generated' : card.source === 'glossary' ? 'Glossary' : 'My card'}</span>
              {late && <span className="chip chip-warning"><Clock size={12} aria-hidden /> Overdue</span>}
            </span>
            <span className="max-h-52 overflow-y-auto text-base font-semibold sm:text-lg">{card.front}</span>
            <span className="text-xs text-muted">Tap or press Space to flip</span>
          </div>
          <div className="flip-face flip-back glass-strong flex flex-col items-center justify-center gap-3 p-5 text-center sm:p-6">
            {mistake && card.correctAnswer ? (
              <span className="flex max-h-full flex-col gap-2 overflow-y-auto text-left text-sm sm:text-base" data-testid="card-answer">
                <span className="rounded-xl bg-success-soft px-3 py-2"><b>Answer:</b> {card.correctAnswer}</span>
                {card.wrongAnswers?.length ? <span className="rounded-xl bg-danger-soft px-3 py-2"><b>You answered:</b> {card.wrongAnswers.join('; ')}</span> : null}
                {card.explanation && <span>{card.explanation}</span>}
                {card.concept && <span className="text-sm text-muted"><b>Key concept:</b> {card.concept}</span>}
              </span>
            ) : <span className="max-h-60 overflow-y-auto whitespace-pre-wrap text-base">{card.back}</span>}
            {card.source === 'ai' && <span className="chip chip-warning">AI-generated: check with your lessons</span>}
          </div>
        </button>
      </div>
      {!flipped && card.choices && (choices
        ? <ul className="grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2" aria-label="Choices">{card.choices.map((c) => <li key={c} className="glass-soft px-3 py-2">{c}</li>)}</ul>
        : <button className="btn btn-sm self-center" onClick={() => setChoices(true)}>Show the choices</button>)}
      {flipped ? (
        <div className="grid grid-cols-4 gap-2">
          {([0, 1, 2, 3] as Rating[]).map((r) => (
            <button key={r} className={cx('btn flex-col gap-0.5 px-1 py-2', r === 0 && 'btn-danger', r === 2 && 'btn-primary')} onClick={() => rate(r)}>
              <span>{RATING_LABEL[r]}</span><span className="text-[0.7rem] font-normal">{intervalPreview(card, r)}</span>
            </button>
          ))}
        </div>
      ) : (
        <button className="btn btn-primary" onClick={() => setFlipped(true)}>Show answer</button>
      )}
      <div className="flex items-center justify-between gap-2">
        <button className="btn btn-sm" onClick={() => move(-1)} disabled={pos === 0}><ChevronLeft size={15} /> Previous</button>
        <p className="text-center text-xs text-muted">Card {pos + 1} of {queue.length} · Confidence: {conf == null ? 'new' : `${conf}%`}<span className="hidden sm:inline"> · Keys 1–4 rate after flipping, ← → move</span></p>
        <button className="btn btn-sm" onClick={() => move(1)} disabled={pos >= queue.length - 1}>Next <ChevronRight size={15} /></button>
      </div>
      {flipped && note && (
        <div className="glass flex items-start gap-3 p-3.5 text-sm" role="note" data-testid="mistake-note"><KyleAvatar size={34} /><p className="min-w-0">{note}</p></div>
      )}
      {flipped && <CardHelp card={card} all={all} onOpenCard={openCard} />}
    </div>
  );
}

function Browse({ cards, marked }: { cards: Flashcard[]; marked: Set<string> }) {
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Flashcard | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [history, setHistory] = useState<Flashcard | null>(null);
  const { confirm, confirmNode } = useConfirm();
  const found = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return cards.filter((c) => { const text = [c.front, c.back, c.topic, c.concept, c.note].join(' ').toLowerCase(); return words.every((w) => text.includes(w)); });
  }, [cards, q]);
  const shown = found.slice(0, 200);
  const opened = cards.find((c) => c.id === open) ?? null;
  return (
    <>
      <label className="relative mb-3 block">
        <span className="sr-only">Search cards</span>
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" aria-hidden />
        <input className="input pl-9" placeholder="Search questions, answers, topics and notes…" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {found.length === 0 && <p className="text-sm text-muted">No cards match.</p>}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {shown.map((c) => {
          const conf = confidenceScore(c);
          const own = sourceOf(c) === 'custom' || c.source === 'ai';
          return (
            <Card key={c.id} as="div" className="flex min-w-0 flex-col gap-1 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 break-words font-semibold">{c.front}</div>
                <div className="-mr-2 -mt-1 flex shrink-0">
                  <BookmarkButton id={c.id} on={marked.has(c.id)} />
                  {own && <button className="btn btn-ghost btn-sm btn-icon" aria-label="Edit card" onClick={() => setEditing(c)}><Pencil size={15} /></button>}
                  {c.source !== 'glossary' && <button className="btn btn-ghost btn-sm btn-icon" aria-label="Delete card" onClick={async () => { if (await confirm({ title: 'Delete this card?', body: isMistakeCard(c) ? `${c.front} (It is made again if you miss the question in another exam.)` : c.front, confirmLabel: 'Delete', danger: true })) await deleteCard(c.id); }}><Trash2 size={15} /></button>}
                </div>
              </div>
              <div className="line-clamp-3 whitespace-pre-wrap text-sm text-muted">{c.back}</div>
              {c.note && <div className="line-clamp-2 text-sm"><b>My note:</b> {c.note}</div>}
              <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                <span className={cx('chip', isMistakeCard(c) ? 'chip-danger' : 'chip-muted')}>{isMistakeCard(c) ? `Missed ${c.timesMissed ?? 0}×` : SOURCE_LABEL[sourceOf(c)]}</span>
                {c.topic && c.source !== 'ai' && <span className="chip chip-wrap chip-muted">{c.topic}</span>}
                {c.difficulty && <span className="chip chip-muted">{c.difficulty}</span>}
                <span className="chip chip-muted">{cardStatus(c) === 'new' ? 'New' : `Due ${formatDate(c.due, { month: 'short', day: 'numeric' })}`}</span>
                {conf != null && <span className="chip chip-muted">Confidence {conf}%</span>}
              </div>
              <div className="mt-auto flex flex-wrap gap-1.5 pt-2">
                <button className="btn btn-sm" onClick={() => setOpen(c.id)}>Open and add a note</button>
                <button className="btn btn-sm btn-ghost" onClick={() => setHistory(c)}><History size={15} /> History</button>
              </div>
            </Card>
          );
        })}
      </div>
      {found.length > 200 && <p className="mt-3 text-center text-xs text-muted">Showing the first 200 of {found.length}. Search or filter to narrow them down.</p>}
      <Dialog open={!!opened} onClose={() => setOpen(null)} title="Flashcard">
        {opened && (
          <div className="flex flex-col gap-3 text-sm">
            <p className="text-base font-semibold">{opened.front}</p>
            {opened.choices && <ul className="flex flex-col gap-1.5">{opened.choices.map((c) => <li key={c} className={cx('rounded-xl px-3 py-2', c === opened.correctAnswer ? 'bg-success-soft' : opened.wrongAnswers?.includes(c) ? 'bg-danger-soft' : 'bg-surface-soft')}>{c}{c === opened.correctAnswer ? <b className="text-success"> · Correct</b> : opened.wrongAnswers?.includes(c) ? <b className="text-danger"> · You answered this</b> : null}</li>)}</ul>}
            <p className="whitespace-pre-wrap">{opened.choices ? opened.explanation : opened.back}</p>
            {opened.concept && <p className="text-muted"><b>Key concept:</b> {opened.concept}</p>}
            {isMistakeCard(opened) && <p className="text-xs text-muted">Card made {formatDate(opened.createdAt)}.</p>}
            <NoteField card={opened} />
          </div>
        )}
      </Dialog>
      <CardHistory card={history} onClose={() => setHistory(null)} />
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
