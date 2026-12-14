import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { BookMarked, Cpu, Download, History, MessageSquarePlus, Pause, Play, Send, ShieldCheck, Square, Trash2, Volume2 } from 'lucide-react';
import { db } from '@/db/db';
import { useApp } from '@/state/AppState';
import { Dialog, KyleAvatar, Spinner, Toggle, useConfirm } from '@/components/ui';
import { Markdown } from '@/components/Markdown';
import { KyleStatusChip } from '@/components/layout/AppShell';
import { isLessonVetted, KIND_LABEL, type Hit } from '@/ai/rag';
import { AiError } from '@/ai/router';
import { getQuestionsByIds } from '@/db/content';
import { cx, LETTERS, nowIso, uid, useMediaQuery } from '@/lib/utils';
import { kyleSpeech } from '@/kyle/speech/controller';
import { useKyleSpeech } from '@/kyle/speech/useKyleSpeech';
import { markdownToSpeech } from '@/kyle/speech/plainText';
import { KylePanel } from '@/kyle/KylePanel';
import type { ChatMessage, TutorLanguage } from '@/types';

const QUICK = [
  'Explain reliability vs. validity with a simple example.',
  "Compare Piaget's and Vygotsky's theories in a table.",
  'What is the difference between MMPI-2 and MMPI-2-RF?',
  'Quiz me with 3 questions on Kohlberg.',
  'Give me memory tips for the DSM-5-TR personality disorder clusters.',
  'Ipaliwanag ang Herzberg two-factor theory sa Taglish.',
];

interface UiMessage extends ChatMessage { streaming?: boolean; errorCode?: string; sourceHits?: Hit[] }

export default function Kyle() {
  const { settings, profile, updateSettings, online } = useApp();
  const [params, setParams] = useSearchParams();
  const { confirm, confirmNode } = useConfirm();
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [extra, setExtra] = useState<Hit[] | undefined>();
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const threads = useLiveQuery(() => db.chats.orderBy('updatedAt').reverse().limit(50).toArray(), [], []);
  const wide = useMediaQuery('(min-width: 1280px)');
  const speech = useKyleSpeech();

  // HIMMEL thinks (pose and face) while a reply is being prepared.
  useEffect(() => { kyleSpeech.setIdleExpression(busy ? 'thinking' : 'friendly'); }, [busy]);
  useEffect(() => () => kyleSpeech.setIdleExpression('friendly'), []);

  function listen(m: UiMessage) {
    kyleSpeech.load(markdownToSpeech(m.content), { sourceId: m.id, autoplay: true, idleExpression: 'friendly' });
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
          setInput(`Please explain this practice question.\n\n${q.stem}\n${opts}\n\n${chosenText} The answer key says: ${q.choices[q.answer]}. Why is that correct, and why are the other options wrong?`);
          setExtra([{ id: `question:${q.id}`, title: `${q.topic}: ${q.subtopic}`, text: `${q.stem} Answer: ${q.choices[q.answer]}. ${q.explanation} ${q.distractorRationale ?? ''}`, kind: 'question', verified: q.status === 'VERIFIED' || q.status === 'AI_GENERATED', score: 99 }]);
        }
      }
      if (lessonId || questionId) { setParams({}, { replace: true }); setTimeout(() => inputRef.current?.focus(), 50); }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages]);

  async function openThread(id: string) {
    const msgs = await db.chatMessages.where('threadId').equals(id).sortBy('createdAt');
    setThreadId(id);
    setMessages(msgs);
    setHistoryOpen(false);
  }

  function newChat() {
    abortRef.current?.abort();
    setThreadId(null);
    setMessages([]);
    setExtra(undefined);
    setHistoryOpen(false);
  }

  async function persist(msg: ChatMessage, title: string) {
    if (!settings.saveChatHistory) return;
    const now = nowIso();
    const tid = msg.threadId;
    const existing = await db.chats.get(tid);
    await db.transaction('rw', db.chats, db.chatMessages, async () => {
      await db.chats.put({ id: tid, title: existing?.title ?? title.slice(0, 70), createdAt: existing?.createdAt ?? now, updatedAt: now });
      await db.chatMessages.put(msg);
    });
  }

  async function send(textArg?: string) {
    const text = (textArg ?? input).trim();
    if (!text || busy) return;
    const tid = threadId ?? uid('chat');
    if (!threadId) setThreadId(tid);
    const userMsg: UiMessage = { id: uid('m'), threadId: tid, role: 'user', content: text, createdAt: nowIso() };
    const pendingId = uid('m');
    const history = messages.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content }));
    setMessages((m) => [...m, userMsg, { id: pendingId, threadId: tid, role: 'assistant', content: '', createdAt: nowIso(), streaming: true }]);
    setInput('');
    setBusy(true);
    void persist(userMsg, text);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const { askKyle } = await import('@/ai/tasks');
      const res = await askKyle({
        history, userText: text, signal: ac.signal, extraContext: extra,
        onToken: (t) => setMessages((m) => m.map((x) => (x.id === pendingId ? { ...x, content: x.content + t } : x))),
      });
      setExtra(undefined);
      const done: UiMessage = {
        id: pendingId, threadId: tid, role: 'assistant', content: res.content, createdAt: nowIso(), provider: res.provider, model: res.model,
        sources: res.sources.map((s) => ({ id: s.id, title: s.title, kind: s.kind, verified: s.verified })), sourceHits: res.sources,
      };
      setMessages((m) => m.map((x) => (x.id === pendingId ? done : x)));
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

  const empty = messages.length === 0;
  const langLabel: Record<TutorLanguage, string> = { en: 'English', fil: 'Filipino', taglish: 'Taglish' };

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

  return (
    <div className="grid h-[calc(100dvh-11rem)] min-h-[28rem] gap-4 md:h-[calc(100dvh-8.5rem)] lg:grid-cols-[16rem_1fr] xl:grid-cols-[15rem_1fr_17rem]">
      <h1 className="sr-only">Ask HIMMEL</h1>
      <aside className="glass hidden flex-col overflow-y-auto p-3 lg:flex" aria-label="Chat history">{ThreadList}</aside>

      <section className="glass flex min-h-0 flex-col overflow-hidden" aria-label="Chat with HIMMEL">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <KyleAvatar size={40} />
            <div className="min-w-0">
              <div className="font-display font-bold">HIMMEL</div>
              <div className="truncate text-xs text-muted">Your Personal AI Psychology Study Companion · AI created by Kyle Pontipedra</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <KyleStatusChip compact />
            <label className="sr-only" htmlFor="kyle-lang">Reply language</label>
            <select id="kyle-lang" className="select !min-h-9 !w-auto !py-1 text-sm" value={settings.language} onChange={(e) => updateSettings({ language: e.target.value as TutorLanguage })}>
              {(['en', 'fil', 'taglish'] as TutorLanguage[]).map((l) => <option key={l} value={l}>{langLabel[l]}</option>)}
            </select>
            <button className="btn btn-sm lg:hidden" onClick={() => setHistoryOpen(true)} aria-label="Chat history"><History size={15} /></button>
          </div>
        </header>

        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line px-4 py-1.5">
          <Toggle label="Local AI Only" description={settings.aiMode === 'local-only' ? 'Nothing leaves this device.' : 'Auto: Groq → Gemini → other → offline model.'}
            checked={settings.aiMode === 'local-only'} onChange={(v) => updateSettings({ aiMode: v ? 'local-only' : 'auto' })} />
          <Toggle label="Read replies aloud" description={settings.voiceEnabled ? 'HIMMEL speaks each new answer.' : 'Voice is off — subtitles only.'}
            checked={!!settings.kyleAutoSpeak} onChange={(v) => updateSettings({ kyleAutoSpeak: v })} />
        </div>
        {!wide && (
          <div className="border-b border-line px-3 py-2">
            <KylePanel variant="compact" minimizable debugId="chat-compact" hint="Press Listen under an answer to hear it." />
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5" aria-live="polite">
          {empty ? (
            <div className="mx-auto flex max-w-xl flex-col items-center gap-4 py-6 text-center">
              <KyleAvatar size={96} />
              <div>
                <div className="font-display text-xl font-bold">Hi {profile.nickname || 'there'}! What shall we study today?</div>
                <p className="mt-1 text-sm text-muted">I'll use your built-in lessons and question bank first, and tell you when I'm going beyond them.</p>
              </div>
              {!online && !installed && (
                <div className="glass-soft flex items-start gap-2 p-3 text-left text-sm"><Download size={16} className="mt-0.5 shrink-0 text-warning" />
                  <span>You're offline and no offline model is installed. <Link className="font-semibold text-accent" to="/settings#kyle-ai">Download one</Link> to chat without internet.</span></div>
              )}
              <div className="grid grid-cols-1 w-full gap-2 sm:grid-cols-2">
                {QUICK.map((q) => <button key={q} className="glass-soft px-3 py-2.5 text-left text-sm hover:bg-accent-soft" onClick={() => send(q)}>{q}</button>)}
              </div>
            </div>
          ) : (
            <ol className="mx-auto flex max-w-3xl flex-col gap-4">
              {messages.map((m) => (
                <li key={m.id} className={cx('flex gap-2.5', m.role === 'user' && 'flex-row-reverse')}>
                  {m.role === 'assistant' && <KyleAvatar size={32} ring={false} className="mt-1" />}
                  <div className={cx('min-w-0 max-w-[85%] rounded-2xl px-4 py-3 text-[0.95rem]', m.role === 'user' ? 'bg-brand text-white' : m.error ? 'bg-danger-soft' : 'glass-soft')}>
                    {m.role === 'user' ? <div className="whitespace-pre-wrap break-words">{m.content}</div> : m.streaming && !m.content ? (
                      <div className="flex items-center gap-2 text-sm text-muted"><Spinner size={14} /> HIMMEL is thinking…</div>
                    ) : (
                      <>
                        <Markdown text={m.content} />
                        {m.errorCode === 'LOCAL_MODEL_REQUIRED' && <Link className="btn btn-sm mt-2" to="/settings#kyle-ai"><Download size={14} /> Get the offline model</Link>}
                        {!m.error && !m.streaming && m.provider && (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line pt-2 text-[0.7rem] text-muted">
                            <ListenButton m={m} speechSource={speech.sourceId} speechState={speech.state} onListen={() => listen(m)} />
                            <span className="chip chip-muted">{m.provider === 'local' ? <Cpu size={11} /> : null}{m.provider === 'local' ? 'On-device' : `Online · ${m.provider}`}{m.model ? ` · ${m.model}` : ''}</span>
                            <span>AI-generated — double-check important facts.</span>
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
              <div ref={endRef} />
            </ol>
          )}
        </div>

        <form className="border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          {extra && <div className="mb-2 text-xs text-muted">Context attached: <b>{extra[0]?.title}</b> <button type="button" className="text-accent" onClick={() => setExtra(undefined)}>remove</button></div>}
          <div className="flex items-end gap-2">
            <label className="sr-only" htmlFor="kyle-input">Message HIMMEL</label>
            <textarea id="kyle-input" ref={inputRef} className="textarea !min-h-12 max-h-40 flex-1" rows={1} value={input} maxLength={4000}
              placeholder="Ask HIMMEL anything about psychology…" onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} />
            {busy
              ? <button type="button" className="btn btn-danger btn-icon" onClick={() => abortRef.current?.abort()} aria-label="Stop generating"><Square size={18} /></button>
              : <button type="submit" className="btn btn-primary btn-icon" disabled={!input.trim()} aria-label="Send message"><Send size={18} /></button>}
          </div>
        </form>
      </section>

      {wide && (
        <aside className="flex min-h-0 flex-col gap-3 overflow-y-auto" aria-label="HIMMEL">
          <KylePanel variant="large" title="HIMMEL" debugId="chat"
            hint="Press Listen under any answer to hear it, or turn on “Read replies aloud”." />
        </aside>
      )}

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
