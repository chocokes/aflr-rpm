import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Layers, Plus, RotateCcw, Search, Sparkles, Trash2 } from 'lucide-react';
import { db } from '@/db/db';
import { SUBJECTS, SUBJECT_MAP } from '@/data/subjects';
import { Card, EmptyState, PageHeader, Spinner, Stat, Tabs, useConfirm, useToast } from '@/components/ui';
import { confidenceScore, isDue, newCard, RATING_LABEL, review, type Rating } from '@/lib/srs';
import { logStudy } from '@/lib/studyTimer';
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
      {tab === 'review' && <ReviewSession due={due} />}
      {tab === 'browse' && <Browse cards={scoped} />}
      {tab === 'create' && <Create />}
    </>
  );
}

function ReviewSession({ due }: { due: Flashcard[] }) {
  const [queue, setQueue] = useState<Flashcard[]>(() => due.slice().sort((a, b) => a.due.localeCompare(b.due)));
  const [flipped, setFlipped] = useState(false);
  const [done, setDone] = useState(0);
  const card = queue[0];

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
      const rest = q.slice(1);
      return r === 0 ? [...rest, updated] : rest; // "Again" cards come back in this session
    });
    if ((done + 1) % 10 === 0) void logStudy('flashcards', 0, 10);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setFlipped((f) => !f); }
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
      <div className="flex justify-between text-sm text-muted"><span>{queue.length} left in this session</span><span>{done} reviewed</span></div>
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
      <p className="text-center text-xs text-faint">Confidence on this card: {conf == null ? 'new' : `${conf}%`} · Keys 1–4 rate after flipping</p>
    </div>
  );
}

function Browse({ cards }: { cards: Flashcard[] }) {
  const [q, setQ] = useState('');
  const { confirm, confirmNode } = useConfirm();
  const filtered = useMemo(() => cards.filter((c) => !q || (c.front + c.back).toLowerCase().includes(q.toLowerCase())).slice(0, 300), [cards, q]);
  return (
    <>
      <label className="relative mb-3 block">
        <span className="sr-only">Search cards</span>
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" aria-hidden />
        <input className="input pl-9" placeholder="Search cards…" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {filtered.map((c) => {
          const conf = confidenceScore(c);
          return (
            <Card key={c.id} as="div" className="flex flex-col gap-1 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold">{c.front}</div>
                {c.source !== 'glossary' && (
                  <button className="btn btn-ghost btn-sm btn-icon -mr-2 -mt-1" aria-label="Delete card" onClick={async () => { if (await confirm({ title: 'Delete this card?', body: c.front, confirmLabel: 'Delete', danger: true })) await db.flashcards.delete(c.id); }}><Trash2 size={15} /></button>
                )}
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
      {cards.length > 300 && <p className="mt-3 text-center text-xs text-muted">Showing the first 300 matches — search to narrow down.</p>}
      {confirmNode}
    </>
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
