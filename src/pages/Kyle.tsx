import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowDown, ArrowLeft, BookMarked, Cpu, Download, History, Maximize2, MessageSquarePlus, Minimize2, Pause, Play, RotateCcw, Send, Settings2, ShieldCheck, SlidersHorizontal, Square, Trash2, Volume2 } from 'lucide-react';
import { db } from '@/db/db';
import { useApp } from '@/state/AppState';
import { Dialog, KyleAvatar, Spinner, Toggle, useConfirm, useToast } from '@/components/ui';
import { Markdown } from '@/components/Markdown';
import { KyleStatusChip } from '@/components/layout/AppShell';
import { isLessonVetted, KIND_LABEL, type Hit } from '@/ai/rag';
import { AiError } from '@/ai/router';
import { finishedPart, joinAnswer } from '@/ai/continueAnswer';
import { getQuestionsByIds } from '@/db/content';
import { cx, LETTERS, nowIso, uid, useMediaQuery } from '@/lib/utils';
import { kyleSpeech } from '@/kyle/speech/controller';
import { useKyleSpeech } from '@/kyle/speech/useKyleSpeech';
import { markdownToSpeech } from '@/kyle/speech/plainText';
import { KylePanel, KyleSpeechStatus, KyleSubtitles, KyleVoiceControls, useSubtitlesPref } from '@/kyle/KylePanel';
import { HimmelAvatar3D } from '@/kyle/avatar/HimmelAvatar3D';
import { VerseNotes } from '@/components/chat/VerseNotes';
import { introCue, introParagraphs, introText, isIntroReplayRequest, isVerseParagraph } from '@/components/onboarding/introText';
import type { ChatMessage, TutorLanguage } from '@/types';

const QUICK = [
  'Explain reliability vs. validity with a simple example.',
  "Compare Piaget's and Vygotsky's theories in a table.",
  'What is the difference between MMPI-2 and MMPI-2-RF?',
  'Quiz me with 3 questions on Kohlberg.',
  'Give me memory tips for the DSM-5-TR personality disorder clusters.',
  'Ipaliwanag ang Herzberg two-factor theory sa Taglish.',
];

/** HIMMEL's presentation view (large 3D avatar): remembered on this device. */
const STAGE_KEY = 'aflr-himmel-stage';
/** Within this many pixels of the end, the conversation counts as "at the latest message". */
const NEAR_END_PX = 96;

interface UiMessage extends ChatMessage { streaming?: boolean; continuing?: boolean; errorCode?: string; sourceHits?: Hit[]; needsProgress?: boolean }

function readStagePref(): boolean | null {
  try { const v = localStorage.getItem(STAGE_KEY); return v === '1' ? true : v === '0' ? false : null; } catch { return null; }
}

/**
 * Ask HIMMEL: a full-screen chat. The app's top bar and phone navigation step aside on this page
 * (AppShell), so the conversation gets the screen: one compact header, the messages (the only
 * part that scrolls), and the composer at the bottom, above the on-screen keyboard.
 */
export default function Kyle() {
  const { settings, profile, updateSettings, online } = useApp();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { confirm, confirmNode } = useConfirm();
  const toast = useToast();
  const saveFailed = useRef(false);
  const [threadId, setThreadId] = useState<string | null>(null);
  // The open conversation is noted in this page's history entry, which survives a refresh (and
  // Back): the same saved conversation then opens again. A question sent here from a lesson starts its own.
  const [returnTo] = useState(() => (params.get('lesson') || params.get('question') ? undefined : (location.state as { thread?: string } | null)?.thread));
  const [returning, setReturning] = useState(!!returnTo);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [extra, setExtra] = useState<Hit[] | undefined>();
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const isPhone = useMediaQuery('(max-width: 639px)');
  // On touch keyboards Enter makes a new line; the Send button sends.
  const isTouch = useMediaQuery('(pointer: coarse)');
  // Where the presentation view goes: beside the conversation on wide or short (landscape)
  // screens, above it otherwise.
  const stageBeside = useMediaQuery('(min-width: 1024px), (orientation: landscape) and (max-height: 600px)');
  const wide = useMediaQuery('(min-width: 1280px)');
  const historyBeside = useMediaQuery('(min-width: 1536px)');
  const [stagePref, setStagePref] = useState(readStagePref);
  const stageOpen = stagePref ?? wide;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const threads = useLiveQuery(() => db.chats.orderBy('updatedAt').reverse().limit(50).toArray(), [], []);
  const speech = useKyleSpeech();
  const [subs, setSubs] = useSubtitlesPref();
  // Follow new messages only while the reader is at the latest one.
  const followRef = useRef(true);
  // Size of the list the last time its position was known (an auto-scroll or a scroll event).
  const seenRef = useRef({ height: 0, client: 0 });
  // Set when the app itself returns to the latest message (sending, opening a chat): no check.
  const forceFollowRef = useRef(false);
  const [atEnd, setAtEnd] = useState(true);

  // HIMMEL listens while a message is being written, and thinks while a reply is being prepared.
  const writing = !busy && input.trim() !== '';
  useEffect(() => { kyleSpeech.setIdleExpression(busy ? 'thinking' : writing ? 'listening' : 'friendly'); }, [busy, writing]);
  useEffect(() => () => kyleSpeech.setIdleExpression('friendly'), []);

  function setStage(open: boolean) {
    setStagePref(open);
    try { localStorage.setItem(STAGE_KEY, open ? '1' : '0'); } catch { /* private mode: not remembered */ }
  }

  function listen(m: UiMessage) {
    // The official introduction is read exactly as written, with its hand-set face and gesture cues.
    if (m.official === 'intro') kyleSpeech.load(m.content, { sourceId: m.id, autoplay: true, intent: 'greeting', idleExpression: 'friendly', cueFor: (s) => introCue(s) });
    else kyleSpeech.load(markdownToSpeech(m.content), { sourceId: m.id, autoplay: true, idleExpression: 'friendly' });
  }
  const installed = useLiveQuery(() => db.aiModels.where('status').equals('installed').count(), [], 0);

  // Prefill from lesson / question context.
  useEffect(() => {
    const lessonId = params.get('lesson');
    const questionId = params.get('question');
    (async () => {
      if (lessonId) {
        const l = await db.lessons.get(lessonId);
        if (l) {
          setInput(`Explain the key ideas of "${l.title}" in simple terms, with an example I can remember for the board exam.`);
          setExtra([{ id: `lesson:${l.id}`, title: l.title, text: `${l.summary} ${l.sections.map((s) => s.body).join(' ').slice(0, 1200)}`, kind: 'lesson', verified: isLessonVetted(l), score: 99, link: `/lessons/${l.id}` }]);
        }
      } else if (questionId) {
        const [q] = await getQuestionsByIds([questionId]);
        if (q) {
          const chosen = params.get('chosen');
          const opts = q.choices.map((c, i) => `${LETTERS[i]}. ${c}`).join('\n');
          const chosenText = chosen != null && q.choices[Number(chosen)] ? `I chose: ${q.choices[Number(chosen)]}.` : 'I left it blank.';
          setInput(`Please explain this practice question.\n\n${q.stem}\n${opts}\n\n${chosenText} The answer key says: ${q.choices[q.answer]}.${q.source !== 'bank' && q.status !== 'VERIFIED' ? ' (This answer key comes from my imported reviewer and has not been verified, so tell me if it looks wrong.)' : ''} Why is that correct, and why are the other options wrong?`);
          setExtra([{ id: `question:${q.id}`, title: `${q.topic}: ${q.subtopic}`, text: `${q.stem} Answer: ${q.choices[q.answer]}. ${q.explanation} ${q.distractorRationale ?? ''}`, kind: 'question', verified: q.status === 'VERIFIED' || q.status === 'AI_GENERATED', score: 99 }]);
        }
      }
      if (lessonId || questionId) { setParams({}, { replace: true }); setTimeout(() => inputRef.current?.focus(), 50); }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------------- Scrolling: follow the conversation, never fight the reader ---------------- */
  const toEnd = useCallback((smooth = false) => {
    const el = listRef.current;
    if (!el) return;
    followRef.current = true;
    setAtEnd(true);
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    seenRef.current = { height: el.scrollHeight, client: el.clientHeight };
  }, []);
  function onListScroll() {
    const el = listRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_END_PX;
    followRef.current = near;
    seenRef.current = { height: el.scrollHeight, client: el.clientHeight };
    setAtEnd(near);
  }
  /**
   * Keeps the latest message in view while the reader follows the conversation. The reader may
   * have scrolled away a moment ago without the scroll event having arrived yet, so where they are
   * is judged now, against the list's size before this change (content growing, or the list
   * shrinking for the keyboard) or after it (the list growing when the keyboard closes).
   */
  const follow = useCallback(() => {
    const el = listRef.current;
    if (!el || !followRef.current) return;
    const forced = forceFollowRef.current;
    forceFollowRef.current = false;
    const seen = seenRef.current;
    const gapBefore = (seen.height || el.scrollHeight) - el.scrollTop - (seen.client || el.clientHeight);
    const gapNow = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (!forced && Math.min(gapBefore, gapNow) > NEAR_END_PX) {
      followRef.current = false;
      setAtEnd(false);
      return;
    }
    el.scrollTop = el.scrollHeight;
    seenRef.current = { height: el.scrollHeight, client: el.clientHeight };
  }, []);
  // New messages and streamed words: stay at the latest message if the reader is there.
  useLayoutEffect(() => { follow(); }, [messages, follow]);
  // The list changes size (keyboard, a status row, the presentation view): keep the place.
  useEffect(() => {
    const el = listRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => follow());
    ro.observe(el);
    return () => ro.disconnect();
  }, [follow]);

  // The composer grows with its text, up to about a quarter of the screen, then scrolls.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const max = Math.max(56, Math.min(Math.round(window.innerHeight * 0.25), 160));
    el.style.height = `${Math.min(el.scrollHeight + 2, max)}px`;
    el.style.overflowY = el.scrollHeight + 2 > max ? 'auto' : 'hidden';
  }, [input]);

  /** Notes which saved conversation is open, for a refresh. The address does not change. */
  function noteThread(id: string | null) {
    const { pathname, search, hash } = window.location;
    navigate({ pathname, search, hash }, { replace: true, state: id ? { thread: id } : null });
  }

  async function openThread(id: string) {
    const msgs = await db.chatMessages.where('threadId').equals(id).sortBy('createdAt');
    followRef.current = true;
    forceFollowRef.current = true;
    setThreadId(id);
    setMessages(msgs);
    setHistoryOpen(false);
    noteThread(id);
  }

  // Back to the conversation that was open before the refresh.
  useEffect(() => {
    if (!returnTo) return;
    let alive = true;
    void (async () => {
      const msgs = await db.chatMessages.where('threadId').equals(returnTo).sortBy('createdAt');
      if (!alive) return;
      const last = msgs[msgs.length - 1];
      if (!last) { noteThread(null); return; } // deleted since
      // Only finished answers are saved. One that a refresh (or Stop) cut off is said to be missing, with the usual retry.
      const cutOff = last.role === 'user' && Date.parse(last.createdAt) < performance.timeOrigin;
      followRef.current = true;
      forceFollowRef.current = true;
      setThreadId(returnTo);
      setMessages(cutOff ? [...msgs, { id: uid('m'), threadId: returnTo, role: 'assistant', content: 'This question has no saved answer. It was stopped, or the page was refreshed or closed, before I finished.', createdAt: nowIso(), error: true }] : msgs);
    })().catch((e) => console.warn('Could not reopen the conversation', e)).finally(() => { if (alive) setReturning(false); });
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function newChat() {
    abortRef.current?.abort();
    followRef.current = true;
    forceFollowRef.current = true;
    setThreadId(null);
    setMessages([]);
    setExtra(undefined);
    setHistoryOpen(false);
    noteThread(null);
  }

  function goBack() {
    // Back where the student came from (a lesson, a result); the dashboard if they opened HIMMEL directly.
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate('/');
  }

  /** Saves a message. If the device refuses (storage full), the conversation goes on and the student is told once. */
  const persist = (msg: ChatMessage, title: string) => save(msg, title).catch((e) => {
    console.error('Chat message not saved', e);
    if (!saveFailed.current) toast('This chat could not be saved: the device may be out of storage. You can keep chatting.', 'error');
    saveFailed.current = true;
  });
  async function save(msg: ChatMessage, title: string) {
    if (!settings.saveChatHistory) return;
    const now = nowIso();
    const tid = msg.threadId;
    const existing = await db.chats.get(tid);
    await db.transaction('rw', db.chats, db.chatMessages, async () => {
      await db.chats.put({ id: tid, title: existing?.title ?? title.slice(0, 70), createdAt: existing?.createdAt ?? now, updatedAt: now });
      await db.chatMessages.put(msg);
    });
  }

  /** Asks again after a failed answer: the same question, once in the chat. */
  function retry(failed: UiMessage) {
    const asked = messages[messages.findIndex((m) => m.id === failed.id) - 1];
    if (asked?.role !== 'user') return;
    // The new answer replaces this one in the saved chat too.
    void db.chatMessages.delete(failed.id).catch(() => undefined);
    void send(asked.content, { asked, failed });
  }

  async function send(textArg?: string, again?: { asked: UiMessage; failed: UiMessage }) {
    const text = (textArg ?? input).trim();
    if (!text || busy || returning) return;
    const tid = threadId ?? uid('chat');
    if (!threadId) {
      setThreadId(tid);
      if (settings.saveChatHistory) noteThread(tid);
    }
    // Sending always brings the conversation to the newest message.
    followRef.current = true;
    forceFollowRef.current = true;
    setAtEnd(true);
    const userMsg: UiMessage = again?.asked ?? { id: uid('m'), threadId: tid, role: 'user', content: text, createdAt: nowIso() };
    // "Introduce yourself": answered with the official introduction itself, the same with every
    // provider and offline, never with a version written by a model.
    if (isIntroReplayRequest(text)) {
      const intro: UiMessage = { id: uid('m'), threadId: tid, role: 'assistant', content: introText(profile.nickname?.trim() || profile.fullName.trim().split(/\s+/)[0]), createdAt: nowIso(), official: 'intro' };
      setMessages((m) => [...m, userMsg, intro]);
      setInput('');
      void persist(userMsg, text).then(() => persist(intro, text));
      if (settings.kyleAutoSpeak) listen(intro);
      return;
    }
    const pendingId = uid('m');
    const before = again ? messages.filter((m) => m.id !== again.asked.id && m.id !== again.failed.id) : messages;
    const history = before.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content }));
    setMessages([...before, userMsg, { id: pendingId, threadId: tid, role: 'assistant', content: '', createdAt: nowIso(), streaming: true }]);
    if (!again) setInput('');
    setBusy(true);
    void persist(userMsg, text);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const { askKyle } = await import('@/ai/tasks');
      const res = await askKyle({
        history, userText: text, signal: ac.signal, extraContext: extra, retry: !!again,
        onToken: (t) => setMessages((m) => m.map((x) => (x.id === pendingId ? { ...x, content: x.content + t } : x))),
      });
      setExtra(undefined);
      const done: UiMessage = {
        id: pendingId, threadId: tid, role: 'assistant', content: res.content, createdAt: nowIso(), provider: res.provider, model: res.model, truncated: res.truncated || undefined,
        sources: res.sources.map((s) => ({ id: s.id, title: s.title, kind: s.kind, verified: s.verified })), sourceHits: res.sources,
      };
      setMessages((m) => m.map((x) => (x.id === pendingId ? { ...done, needsProgress: res.needsProgress } : x)));
      void persist(done, text);
      if (settings.kyleAutoSpeak) listen(done);
    } catch (e) {
      const err = e as AiError;
      const content = err.code === 'ABORTED' ? '_Stopped._' : err.message || 'Something went wrong.';
      setMessages((m) => m.map((x) => (x.id === pendingId ? { ...x, content: x.content ? `${x.content}\n\n_(stopped)_` : content, streaming: false, error: err.code !== 'ABORTED', errorCode: err.code } : x)));
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }

  /** Goes on with an answer that stopped at the length limit: the rest joins the same message. */
  async function goOn(m: UiMessage) {
    const at = messages.findIndex((x) => x.id === m.id);
    const asked = messages[at - 1];
    if (busy || asked?.role !== 'user') return;
    const first = finishedPart(m.content);
    const show = (patch: Partial<UiMessage>) => setMessages((list) => list.map((x) => (x.id === m.id ? { ...x, ...patch } : x)));
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true);
    show({ continuing: true });
    let written = '';
    try {
      const { continueKyle } = await import('@/ai/tasks');
      const res = await continueKyle({
        history: messages.slice(0, at - 1).filter((x) => !x.error).map((x) => ({ role: x.role, content: x.content })),
        question: asked.content, answer: first.text, sources: m.sourceHits, signal: ac.signal,
        onToken: (t) => { written += t; show({ content: joinAnswer(first, written) }); },
      });
      const whole: UiMessage = { ...m, content: joinAnswer(first, res.content), truncated: res.truncated || undefined, model: res.model && res.model !== m.model ? [m.model, res.model].filter(Boolean).join(' + ') : m.model };
      setMessages((list) => list.map((x) => (x.id === m.id ? whole : x)));
      void persist(whole, asked.content);
      // Only the new part is read aloud: the first part has been heard already.
      if (settings.kyleAutoSpeak) kyleSpeech.load(markdownToSpeech(res.content), { sourceId: m.id, autoplay: true, idleExpression: 'friendly' });
    } catch (e) {
      // What was already there stays, and Continue can be tried again.
      show({ content: m.content, continuing: undefined });
      if ((e as AiError).code !== 'ABORTED') toast(e instanceof Error && e.message ? e.message : 'HIMMEL could not go on right now. Please try again.', 'error');
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }

  const empty = messages.length === 0 && !returning;
  const langLabel: Record<TutorLanguage, string> = { en: 'English', fil: 'Filipino', taglish: 'Taglish' };
  const localOnly = settings.aiMode === 'local-only';
  const talking = speech.state === 'speaking' || speech.state === 'preparing' || speech.state === 'resuming' || speech.state === 'paused';
  const nickname = profile.nickname || 'there';

  const ThreadList = (
    <div className="flex flex-col gap-1">
      <button className="btn btn-primary mb-2" onClick={newChat}><MessageSquarePlus size={16} /> New chat</button>
      {!settings.saveChatHistory && <p className="text-xs text-muted">Chat history saving is off (Settings → HIMMEL AI).</p>}
      {threads.map((t) => (
        <div key={t.id} className={cx('group flex items-center gap-1 rounded-xl', t.id === threadId && 'bg-accent-soft')}>
          <button className="min-w-0 flex-1 truncate px-3 py-2 text-left text-sm" onClick={() => openThread(t.id)}>{t.title}</button>
          <button className="btn btn-ghost btn-sm btn-icon opacity-60 group-hover:opacity-100" aria-label={`Delete chat ${t.title}`} onClick={async () => {
            if (!(await confirm({ title: 'Delete this chat?', body: t.title, confirmLabel: 'Delete', danger: true }))) return;
            await db.transaction('rw', db.chats, db.chatMessages, async () => { await db.chatMessages.where('threadId').equals(t.id).delete(); await db.chats.delete(t.id); });
            if (t.id === threadId) newChat();
          }}><Trash2 size={14} /></button>
        </div>
      ))}
    </div>
  );

  const langSelect = (
    <>
      <label className="sr-only" htmlFor="kyle-lang">Reply language</label>
      <select id="kyle-lang" className="select !min-h-8 !w-auto !py-0.5 !pl-2.5 text-sm" value={settings.language} onChange={(e) => updateSettings({ language: e.target.value as TutorLanguage })}>
        {(['en', 'fil', 'taglish'] as TutorLanguage[]).map((l) => <option key={l} value={l}>{langLabel[l]}</option>)}
      </select>
    </>
  );
  // HIMMEL's status, shown once: it says "Local AI Only" itself when that mode is on.
  const status = <KyleStatusChip compact />;

  const stage = stageOpen && (
    <KylePanel variant="stage" debugId="chat" tight={isPhone}
      hint="Press Listen under any answer to hear it, or turn on “Read replies aloud” in chat settings."
      actions={<button className="btn btn-ghost btn-icon btn-sm shrink-0" onClick={() => setStage(false)} aria-label="Close HIMMEL’s 3D view" title="Close the 3D view" data-testid="chat-stage-close"><Minimize2 size={15} /></button>} />
  );

  return (
    <div className="chat-screen" data-testid="chat-page" data-stage={stageOpen ? (stageBeside ? 'beside' : 'above') : undefined}>
      <h1 className="sr-only">Ask HIMMEL</h1>

      {/* ---------------- Header: one compact bar (two short rows on phones) ---------------- */}
      <header className="chat-bar chat-head shrink-0" data-testid="chat-header">
        <div className="flex items-center gap-1.5 sm:gap-2.5">
          <button className="btn btn-ghost btn-icon !min-h-10 !w-10 shrink-0 md:hidden" onClick={goBack} aria-label="Back" title="Back" data-testid="chat-back"><ArrowLeft size={19} /></button>
          {/* The small avatar opens HIMMEL's 3D presentation view. */}
          <button className="chat-head__avatar" onClick={() => setStage(!stageOpen)} aria-pressed={stageOpen}
            aria-label={stageOpen ? 'Close HIMMEL’s 3D view' : 'Show HIMMEL in 3D'} title={stageOpen ? 'Close the 3D view' : 'Show HIMMEL in 3D'} data-testid="chat-stage-toggle">
            {stageOpen ? <KyleAvatar size={40} ring={false} /> : <HimmelAvatar3D size={40} framing="portrait" bindSpeech debugId="chat-compact" />}
            <span className="chat-head__badge" aria-hidden>{stageOpen ? <Minimize2 size={9} /> : <Maximize2 size={9} />}</span>
          </button>
          <div className="min-w-0 flex-1">
            <div className="font-display text-[1.02rem] font-bold leading-tight">HIMMEL</div>
            <div className="truncate text-xs text-muted" title="Your Personal AI Psychology Study Companion · AI created by Kyle Pontipedra">Your Personal AI Psychology Study Companion</div>
          </div>
          {!isPhone && <div className="flex min-w-0 shrink items-center gap-1.5">{status}{langSelect}</div>}
          {!historyBeside && (
            <button className="btn btn-ghost btn-icon !min-h-10 !w-10 shrink-0" onClick={() => setHistoryOpen(true)} aria-label="Chat history" title="Chat history" data-testid="chat-history-toggle"><History size={18} /></button>
          )}
          <button className={cx('btn btn-ghost btn-icon !min-h-10 !w-10 shrink-0', optionsOpen && 'bg-accent-soft')} onClick={() => setOptionsOpen((o) => !o)}
            aria-expanded={optionsOpen} aria-controls="chat-options" aria-label="Chat settings" title="Chat settings" data-testid="chat-options-toggle"><SlidersHorizontal size={18} /></button>
        </div>
        {isPhone && <div className="mt-1 flex min-w-0 items-center gap-1.5 pl-1">{status}<span className="ml-auto" />{langSelect}</div>}
      </header>

      {/* ---------------- Chat settings (collapsible) ---------------- */}
      {optionsOpen && (
        <div id="chat-options" className="chat-bar chat-options hide-with-keyboard shrink-0 overflow-y-auto" data-testid="chat-options">
          <div className="mx-auto w-full max-w-3xl">
            <div className="grid gap-x-6 sm:grid-cols-2">
              <Toggle label="Local AI Only" description={localOnly ? 'Nothing leaves this device.' : 'Auto: Groq → Gemini → other → offline model.'}
                checked={localOnly} onChange={(v) => updateSettings({ aiMode: v ? 'local-only' : 'auto' })} />
              <Toggle label="Read replies aloud" description={settings.voiceEnabled ? 'HIMMEL speaks each new answer.' : 'Voice is off — subtitles only.'}
                checked={!!settings.kyleAutoSpeak} onChange={(v) => updateSettings({ kyleAutoSpeak: v })} />
            </div>
            <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
              <span className="font-semibold text-ink">Voice</span>
              <KyleVoiceControls snap={speech} subtitles={subs} onSubtitles={setSubs} size="sm" />
            </div>
            <div className="mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs" data-testid="chat-offline-model">
              <Cpu size={14} className="shrink-0 text-accent" />
              <span className="min-w-0 flex-1">{installed ? 'Offline AI model installed — HIMMEL can answer without internet.' : 'No offline AI model yet. HIMMEL needs internet until you download one.'}</span>
              <Link className="btn btn-sm !min-h-8" to="/settings#kyle-ai">{installed ? 'Manage' : <><Download size={13} /> Download</>}</Link>
            </div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <span>HIMMEL is an AI tutor created by Kyle Pontipedra — not a real person.</span>
              <Link className="link-tap font-semibold text-accent" to="/settings#kyle-ai"><Settings2 size={12} className="mr-1 inline" />All HIMMEL settings</Link>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- Speaking / thinking: one slim row (the 3D view shows it instead) ---------------- */}
      {!stageOpen && (talking || busy || speech.state === 'error') && (
        <div className="chat-bar chat-speaking shrink-0" data-testid="chat-speaking">
          {talking || speech.state === 'error' ? (
            <>
              <KyleSpeechStatus snap={speech} stateOnly className={cx('min-w-0', talking ? 'shrink-0 flex-nowrap' : 'flex-1')} />
              {subs && talking ? <KyleSubtitles snap={speech} lines={1} className="min-w-0 flex-1 !text-[0.82rem]" /> : talking && <span className="flex-1" />}
              <KyleVoiceControls snap={speech} size="sm" minimal className="shrink-0 flex-nowrap !gap-0" />
            </>
          ) : (
            <span className="chip chip-muted" data-testid="chat-thinking"><Spinner size={12} /> Thinking…</span>
          )}
        </div>
      )}

      {/* ---------------- 3D presentation view above the conversation (phones, portrait tablets) ---------------- */}
      {stageOpen && !stageBeside && <div className="chat-stage-wrap hide-with-keyboard shrink-0">{stage}</div>}

      <div className="chat-body">
        {historyBeside && <aside className="chat-history scrollbar-thin" aria-label="Chat history">{ThreadList}</aside>}

        <section className="chat-main" aria-label="Chat with HIMMEL">
          <div className="chat-scroll-wrap">
          <div ref={listRef} onScroll={onListScroll} className="chat-scroll scrollbar-thin" aria-live="polite" aria-busy={busy} data-testid="chat-messages">
            {empty ? (
              <div className="mx-auto flex max-w-xl flex-col items-center gap-3 px-3 py-4 text-center sm:gap-4 sm:py-8">
                <KyleAvatar size={isPhone ? 56 : 88} />
                <div>
                  <div className="font-display text-lg font-bold sm:text-xl">Hi {nickname}! What shall we study today?</div>
                  <p className="mt-1 text-sm text-muted">I'll use your built-in lessons and question bank first, and tell you when I'm going beyond them.</p>
                  <p className="mt-1 text-xs text-faint">HIMMEL is an AI created by Kyle Pontipedra.</p>
                </div>
                {!online && !installed && (
                  <div className="glass-soft flex items-start gap-2 p-3 text-left text-sm"><Download size={16} className="mt-0.5 shrink-0 text-warning" />
                    <span>You're offline and no offline model is installed. <Link className="font-semibold text-accent" to="/settings#kyle-ai">Download one</Link> to chat without internet.</span></div>
                )}
                <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                  {QUICK.map((q) => <button key={q} className="glass-soft px-3 py-2 text-left text-sm hover:bg-accent-soft sm:py-2.5" onClick={() => send(q)}>{q}</button>)}
                </div>
              </div>
            ) : (
              <ol className="chat-thread">
                {messages.map((m) => (
                  <li key={m.id} className={cx('chat-row', m.role === 'user' && 'chat-row--user')}>
                    {m.role === 'assistant' && <KyleAvatar size={28} ring={false} className="chat-row__avatar" />}
                    <div className={cx('chat-bubble', m.role === 'user' ? 'chat-bubble--user bg-brand text-white' : m.error ? 'chat-bubble--assistant bg-danger-soft' : 'chat-bubble--assistant glass-soft')}>
                      {m.role === 'user' ? <div className="whitespace-pre-wrap">{m.content}</div> : m.streaming && !m.content ? (
                        <div className="flex items-center gap-2 text-sm text-muted"><Spinner size={14} /> HIMMEL is thinking…</div>
                      ) : (
                        <>
                          {m.official === 'intro' ? (
                            <div className="space-y-3 leading-relaxed" data-testid="chat-official-intro">
                              {introParagraphs(m.content).map((p, i, all) => (
                                <p key={i} className={cx(isVerseParagraph(p) && 'border-l-[3px] border-[var(--accent)] pl-3 font-semibold', i === all.length - 1 && p.startsWith('—') && 'text-right font-display font-bold')}>{p}</p>
                              ))}
                            </div>
                          ) : <Markdown text={m.content} />}
                          {!m.error && !m.streaming && !m.official && <VerseNotes text={m.content} />}
                          {m.truncated && !m.error && !m.streaming && (
                            <div className="glass-soft mt-2 flex flex-wrap items-center gap-2 p-3 text-sm" data-testid="chat-truncated">
                              {m.continuing ? <span className="flex items-center gap-2 text-muted"><Spinner size={14} /> HIMMEL is writing the rest…</span> : (
                                <>
                                  <span className="min-w-40 flex-1">This answer reached the length limit and is not finished.</span>
                                  {m.id === messages[messages.length - 1].id && !busy && <button className="btn btn-sm btn-primary" onClick={() => void goOn(m)}>Continue</button>}
                                </>
                              )}
                            </div>
                          )}
                          {m.errorCode === 'LOCAL_MODEL_REQUIRED' && <Link className="btn btn-sm mt-2 mr-2" to="/settings#kyle-ai"><Download size={14} /> Get the offline model</Link>}
                          {m.needsProgress && !m.streaming && m.id === messages[messages.length - 1].id && !busy && (
                            <div className="glass-soft mt-2 p-3 text-sm" data-testid="share-progress">
                              <p>HIMMEL cannot see your results in online chat unless you allow it. A short summary (scores by subject and topic, readiness, streak and today’s plan) would then go to the online AI with your messages.</p>
                              <div className="mt-2 flex flex-wrap gap-2">
                                <button className="btn btn-sm btn-primary" onClick={async () => { await updateSettings({ shareProgress: true }); retry(m); }}>Allow and answer again</button>
                                <Link className="btn btn-sm" to="/weakness">Open Weakness Analysis</Link>
                              </div>
                              <p className="mt-2 text-xs text-muted">You can turn this off any time in Settings, Himmel Preferences.</p>
                            </div>
                          )}
                          {m.error && m.id === messages[messages.length - 1].id && !busy && <button className="btn btn-sm mt-2" onClick={() => retry(m)}><RotateCcw size={14} /> Try again</button>}
                          {!m.error && !m.streaming && (m.provider || m.official) && (
                            <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line pt-2 text-[0.7rem] text-muted">
                              <ListenButton m={m} speechSource={speech.sourceId} speechState={speech.state} onListen={() => listen(m)} />
                              {m.official ? (
                                <span className="chip chip-muted" data-testid="chat-official-chip">HIMMEL’s official introduction · fixed text, not AI-generated</span>
                              ) : (
                                <>
                                  <span className="chip chip-muted">{m.provider === 'local' ? <Cpu size={11} /> : null}{m.provider === 'local' ? 'On-device' : `Online · ${m.provider}`}{m.model ? ` · ${m.model}` : ''}</span>
                                  <span>AI-generated — double-check important facts.</span>
                                </>
                              )}
                            </div>
                          )}
                          {!!m.sources?.length && !m.streaming && (
                            <details className="mt-2 text-xs">
                              <summary className="cursor-pointer font-semibold text-accent"><BookMarked size={12} className="mr-1 inline" />Sources used ({m.sources.length})</summary>
                              <ol className="mt-1.5 flex flex-col gap-1">
                                {m.sources.map((s, i) => (
                                  <li key={s.id} className="flex items-start gap-1.5">
                                    <span className="font-semibold">[{i + 1}]</span>
                                    <span className="min-w-0 flex-1">{s.title} <span className="text-faint">· {KIND_LABEL[s.kind as keyof typeof KIND_LABEL] ?? s.kind}</span></span>
                                    {s.verified ? <span className="chip chip-success shrink-0"><ShieldCheck size={10} /> App content</span> : <span className="chip chip-warning shrink-0">Unverified</span>}
                                  </li>
                                ))}
                              </ol>
                            </details>
                          )}
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {!atEnd && !empty && (
            <button className="chat-jump btn btn-sm" onClick={() => toEnd(true)} data-testid="chat-jump"><ArrowDown size={14} /> Latest</button>
          )}
          </div>

          {/* ---------------- Composer ---------------- */}
          <form className="chat-bar chat-composer shrink-0" onSubmit={(e) => { e.preventDefault(); void send(); }} data-testid="chat-composer">
            <div className="mx-auto w-full max-w-3xl">
              {extra && <div className="mb-2 text-xs text-muted">Context attached: <b>{extra[0]?.title}</b> <button type="button" className="text-accent" onClick={() => setExtra(undefined)}>remove</button></div>}
              <div className="flex items-end gap-2">
                <label className="sr-only" htmlFor="kyle-input">Message HIMMEL</label>
                <textarea id="kyle-input" ref={inputRef} className="textarea !min-h-11 min-w-0 flex-1 resize-none !py-2.5 leading-snug" rows={1} value={input} maxLength={4000}
                  placeholder="Ask HIMMEL anything about psychology…" onChange={(e) => setInput(e.target.value)}
                  onFocus={() => setTimeout(follow, 350)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !isTouch) { e.preventDefault(); void send(); } }} />
                {busy
                  ? <button type="button" className="btn btn-danger btn-icon shrink-0" onClick={() => abortRef.current?.abort()} aria-label="Stop generating"><Square size={18} /></button>
                  : <button type="submit" className="btn btn-primary btn-icon shrink-0" disabled={!input.trim()} aria-label="Send message"><Send size={18} /></button>}
              </div>
            </div>
          </form>
        </section>

        {/* ---------------- 3D presentation view beside the conversation (desktop, landscape) ---------------- */}
        {stageOpen && stageBeside && <aside className="chat-stage-side scrollbar-thin" aria-label="HIMMEL">{stage}</aside>}
      </div>

      <Dialog open={historyOpen} onClose={() => setHistoryOpen(false)} title="Your chats">{ThreadList}</Dialog>
      {confirmNode}
    </div>
  );
}

function ListenButton({ m, speechSource, speechState, onListen }: { m: UiMessage; speechSource: string | null; speechState: string; onListen: () => void }) {
  const mine = speechSource === m.id;
  const playing = mine && (speechState === 'speaking' || speechState === 'preparing' || speechState === 'resuming');
  if (playing) {
    return (
      <span className="inline-flex gap-1">
        <button className="btn btn-sm !min-h-7 !px-2" onClick={() => kyleSpeech.pause()} aria-label="Pause reading"><Pause size={12} /> Pause</button>
        <button className="btn btn-sm !min-h-7 !px-2" onClick={() => kyleSpeech.stop()} aria-label="Stop reading"><Square size={11} /> Stop</button>
      </span>
    );
  }
  if (mine && speechState === 'paused') {
    return <button className="btn btn-sm !min-h-7 !px-2" onClick={() => kyleSpeech.resume()} aria-label="Resume reading"><Play size={12} /> Resume</button>;
  }
  return <button className="btn btn-sm !min-h-7 !px-2" onClick={onListen} aria-label="Listen to this answer" data-testid="kyle-listen"><Volume2 size={12} /> Listen</button>;
}
