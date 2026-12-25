import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, Play, RotateCcw, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { getMeta, setMeta } from '@/db/db';
import { useApp } from '@/state/AppState';
import { KyleAvatar } from '@/components/ui';
import { APP } from '@/db/defaults';
import { cx, useMediaQuery } from '@/lib/utils';
import { speechSupported } from '@/lib/voice';
import { kyleSpeech, type Segment, type SpeechSnapshot } from '@/kyle/speech/controller';
import { useKyleSpeech } from '@/kyle/speech/useKyleSpeech';
import { KyleSpeechStatus, KyleVoiceControls, splitByWord } from '@/kyle/KylePanel';
import { HimmelAvatar3D } from '@/kyle/avatar/HimmelAvatar3D';
import { INTRO_VERSION, introCue, introMessages, introParagraphs, introText, isVerseParagraph } from './introText';

/** Saved on this device only (IndexedDB "meta" table, key "onboarding"). */
export interface OnboardingState {
  /** When the introduction was first completed (listened to the end, or skipped). */
  introCompletedAt?: string;
  /** Which official introduction was last shown (INTRO_VERSION); missing for the earlier one. */
  introVersion?: number;
  /** The last showing was skipped before the end. */
  introSkipped?: boolean;
  introLastShownAt?: string;
  tourCompletedAt?: string;
  tourSkipped?: boolean;
}
export const ONBOARDING_META_KEY = 'onboarding';
const META_KEY = ONBOARDING_META_KEY;

/** Replays from Settings → HIMMEL AI, Settings → Profile or Help. */
export function replayIntro() { window.dispatchEvent(new CustomEvent('aflr:onboarding', { detail: 'intro' })); }
export function replayTour() { window.dispatchEvent(new CustomEvent('aflr:onboarding', { detail: 'tour' })); }

/* ------------------------------------------------------------------ */
/* Walkthrough steps: each targets real UI via data-tour attributes.   */
/* The first *visible* match is used, so the same step works with the  */
/* sidebar (desktop), rail (tablet) and bottom bar (phone).            */
/* ------------------------------------------------------------------ */
interface TourStep { targets: string[]; title: string; body: string; route?: string }
const STEPS: TourStep[] = [
  { route: '/', targets: ['dashboard-hero'], title: 'Your Dashboard', body: 'This is home base. Your goal headline, today\'s progress and your study streak live here.' },
  { route: '/', targets: ['countdown'], title: 'Exam countdown', body: 'Set your board exam date in the Planner and I\'ll count down the days with you.' },
  { route: '/', targets: ['dashboard-stats'], title: 'Progress at a glance', body: 'Questions answered, accuracy, study time and flashcards due — all calculated from your own results on this device.' },
  { route: '/', targets: ['quick-actions'], title: 'Quick actions', body: 'Jump straight into a mock board exam, a quick quiz, flashcards or a chat with me.' },
  { targets: ['nav-subjects'], title: 'Subjects & lessons', body: 'Developmental, Abnormal, Industrial-Organizational Psychology and Psychological Assessment — with lessons, theories, definitions and researchers.' },
  { targets: ['nav-exams'], title: 'Examinations', body: 'Eight exam modes, from a 200-item mock board exam with PRC weighting to weakness-based drills. Progress autosaves, even offline.' },
  { targets: ['nav-flashcards'], title: 'Smart Flashcards', body: 'Questions you miss become cards by themselves, and each card comes back on the day you are about to forget it.' },
  { targets: ['nav-kyle'], title: 'Ask HIMMEL', body: 'Ask me anything in English, Filipino or Taglish. I check the app\'s lessons first and tell you which sources I used.' },
  { targets: ['kyle-status', 'nav-kyle'], title: 'My connection status', body: 'Shows whether I\'m online (Groq or Gemini) or running offline on your device. If one service is busy I switch automatically.' },
  { targets: ['nav-analytics', 'nav-more'], title: 'Statistics & more', body: 'Your study planner, statistics, weakness analysis, achievements, notes, reviewer import and PDF reports are here.' },
  { targets: ['theme-toggle'], title: 'Light, dark or system', body: 'Switch themes any time. Your choice is remembered on this device.' },
  { targets: ['nav-settings', 'nav-more'], title: 'Settings & backups', body: 'Edit your profile, install my offline AI model, and back up your data. Each device keeps its own data, so export a backup regularly.' },
];

function findTarget(ids: string[]): HTMLElement | null {
  for (const id of ids) {
    const els = document.querySelectorAll<HTMLElement>(`[data-tour="${id}"]`);
    for (const el of els) {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && style.display !== 'none') return el;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */

export function Onboarding() {
  const [phase, setPhase] = useState<'none' | 'intro' | 'tour'>('none');
  const [replay, setReplay] = useState(false);
  const [state, setState] = useState<OnboardingState | null>(null);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // The page the app was opened on, for example a shared link to Subjects.
  const [openedOn] = useState(pathname);

  useEffect(() => {
    let alive = true;
    getMeta<OnboardingState>(META_KEY).then((s) => {
      if (!alive) return;
      const st = s ?? {};
      setState(st);
      // First launch: the introduction, then the walkthrough.
      if (!st.introCompletedAt) setPhase('intro');
      else if (!st.tourCompletedAt) setPhase('tour');
    });
    const onReplay = (e: Event) => {
      const tour = (e as CustomEvent).detail === 'tour';
      setReplay(!tour);
      setPhase(tour ? 'tour' : 'intro');
    };
    window.addEventListener('aflr:onboarding', onReplay);
    return () => { alive = false; window.removeEventListener('aflr:onboarding', onReplay); };
  }, []);

  // Someone who was welcomed before the official introduction existed sees it once, the first
  // time they open HIMMEL's chat (not on whatever page the app happens to open on).
  useEffect(() => {
    if (state?.introCompletedAt && (state.introVersion ?? 0) < INTRO_VERSION && phase === 'none' && pathname === '/himmel') {
      setReplay(false);
      setPhase('intro');
    }
  }, [state, phase, pathname]);

  const save = useCallback(async (patch: OnboardingState) => {
    const next = { ...(await getMeta<OnboardingState>(META_KEY)), ...patch };
    await setMeta(META_KEY, next);
    setState(next);
  }, []);

  if (!state) return null;
  return (
    <>
      {phase === 'intro' && (
        <IntroOverlay
          autoplay={replay}
          onDone={async (skipped) => {
            const first = !state.introCompletedAt;
            const now = new Date().toISOString();
            await save({ introCompletedAt: state.introCompletedAt ?? now, introVersion: INTRO_VERSION, introSkipped: skipped, introLastShownAt: now });
            setReplay(false);
            setPhase(first && !state.tourCompletedAt ? 'tour' : 'none');
          }}
        />
      )}
      {phase === 'tour' && (
        <Walkthrough
          onDone={async (skipped) => {
            // The walkthrough visits the Dashboard. The first one gives back the page the user came for.
            const first = !state.tourCompletedAt;
            await save({ tourCompletedAt: new Date().toISOString(), tourSkipped: skipped });
            setPhase('none');
            if (first && openedOn !== '/') navigate(openedOn, { replace: true });
          }}
        />
      )}
    </>
  );
}

/* ------------------------------ Intro ------------------------------ */

/** How the subtitles follow the voice right now, said plainly (estimated timing is labelled as such). */
function subtitleSync(snap: SpeechSnapshot, started: boolean): { label: string; detail: string; estimated: boolean } | null {
  if (!started) return null;
  if (snap.engine === 'text') return { label: 'Voice off · timed to reading speed', detail: 'Subtitles only: each sentence is shown for an estimated reading time.', estimated: true };
  if (snap.engine === 'cloud') return { label: 'Sentence timing from the audio', detail: 'Each sentence is highlighted while its audio plays.', estimated: false };
  if (snap.lipSync === 'text-estimated') return { label: 'Estimated word timing', detail: 'This voice reports no word timing: sentences follow the voice, words are not highlighted.', estimated: true };
  if (snap.lipSync === 'text-timed') return { label: 'Word timing from the voice', detail: 'Each word is highlighted when the voice reports it.', estimated: false };
  return null;
}

/**
 * HIMMEL's official introduction. The whole text is on screen from the start, as a chat from
 * HIMMEL, so it can be read with or without sound; while he speaks, the sentence he is saying
 * is highlighted and kept in view. The words always come from the fixed official text
 * (introText.ts), never from an AI model.
 */
function IntroOverlay({ onDone, autoplay }: { onDone: (skipped: boolean) => void; autoplay: boolean }) {
  const { profile, settings, updateSettings } = useApp();
  const text = useMemo(() => introText(profile.nickname?.trim() || profile.fullName.trim().split(/\s+/)[0]), [profile.nickname, profile.fullName]);
  const paragraphs = useMemo(() => introParagraphs(text), [text]);
  const messages = useMemo(() => introMessages(paragraphs.length), [paragraphs.length]);
  const messageOf = useMemo(() => { const m: number[] = []; messages.forEach((ps, mi) => ps.forEach((p) => { m[p] = mi; })); return m; }, [messages]);
  const snap = useKyleSpeech();
  const reduceMotion = useReducedMotion();
  const [started, setStarted] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [reachedEnd, setReachedEnd] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLSpanElement>(null);
  const userScrolledAt = useRef(0);
  const supported = speechSupported();
  const isPhone = useMediaQuery('(max-width: 639px)');
  const isShort = useMediaQuery('(max-height: 600px)');
  const compact = isPhone || isShort;

  // Spoken through the shared controller (the configured voice), so the avatar's mouth, face and
  // gestures follow each sentence. The face and gesture for each sentence are hand-set cues.
  useEffect(() => {
    kyleSpeech.load(text, { sourceId: 'intro', intent: 'greeting', idleExpression: 'friendly', cueFor: (s) => introCue(s) });
    setStarted(false);
    // Browsers allow sound only after the person has interacted with the page. A replay follows
    // a button press (and so does opening the chat), so HIMMEL starts straight away; on the very
    // first launch the Play button starts him.
    const activated = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive === true;
    if (autoplay || activated) { setStarted(true); kyleSpeech.play(0); }
    return () => kyleSpeech.stop();
  }, [text, autoplay]);

  const mine = snap.sourceId === 'intro';
  const segments = mine ? snap.segments : [];
  const index = mine ? snap.index : 0;
  const running = mine && (snap.state === 'speaking' || snap.state === 'preparing' || snap.state === 'resuming' || snap.state === 'paused');
  const ended = mine && started && snap.state === 'idle' && segments.length > 0 && index === segments.length - 1;
  const currentMessage = running ? messageOf[segments[index]?.paragraph ?? 0] ?? 0 : -1;
  const sync = subtitleSync(snap, started && running);

  // Keep the sentence being spoken in view, unless the reader has just scrolled to read elsewhere.
  useEffect(() => {
    const box = scrollRef.current;
    const el = activeRef.current;
    if (!box || !el || !running || Date.now() - userScrolledAt.current < 4000) return;
    const b = box.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (r.top < b.top + 8 || r.bottom > b.bottom - 8) {
      box.scrollTo({ top: Math.max(0, box.scrollTop + (r.top - b.top) - b.height / 3), behavior: reduceMotion ? 'auto' : 'smooth' });
    }
  }, [index, running, reduceMotion]);

  // Has the reader seen the end (the signature)? Then closing is not "skipping".
  const checkEnd = useCallback(() => {
    const box = scrollRef.current;
    if (box && box.scrollTop + box.clientHeight >= box.scrollHeight - 12) setReachedEnd(true);
  }, []);
  useEffect(() => { checkEnd(); }, [checkEnd, expanded]);
  const markUserScroll = () => { userScrolledAt.current = Date.now(); };

  const start = () => { setStarted(true); kyleSpeech.play(0); };
  const finish = () => { kyleSpeech.stop(); onDone(!(ended || reachedEnd)); };

  // Sentences of each paragraph, with their index in the speech, for highlighting.
  const segsByParagraph = useMemo(() => {
    const out: { seg: Segment; i: number }[][] = [];
    segments.forEach((seg, i) => { (out[seg.paragraph] ??= []).push({ seg, i }); });
    return out;
  }, [segments]);

  /** A paragraph rendered from the official text itself; spoken sentences are wrapped for highlighting. */
  const renderParagraph = (para: string, pi: number) => {
    const parts: React.ReactNode[] = [];
    let at = 0;
    for (const { seg, i } of segsByParagraph[pi] ?? []) {
      const pos = para.indexOf(seg.text, at);
      if (pos < 0) break;
      if (pos > at) parts.push(<Fragment key={`g${i}`}>{para.slice(at, pos)}</Fragment>);
      const current = started && running && i === index;
      const split = current && snap.word && snap.state === 'speaking' ? splitByWord(seg.text, seg.spoken, snap.word) : null;
      parts.push(
        <span key={i} ref={current ? activeRef : undefined} data-current={current || undefined} data-sentence={i}
          className={cx('rounded transition-colors', current && 'bg-accent-soft text-ink')}>
          {split ? <>{split[0]}<mark className="rounded bg-[var(--accent)] px-0.5 text-white">{split[1]}</mark>{split[2]}</> : seg.text}
        </span>,
      );
      at = pos + seg.text.length;
    }
    if (at < para.length) parts.push(<Fragment key="tail">{para.slice(at)}</Fragment>);
    const verse = isVerseParagraph(para);
    const signature = pi === paragraphs.length - 1 && para.startsWith('—');
    return (
      <p key={pi} data-testid="intro-paragraph" data-verse={verse || undefined}
        className={cx(verse && 'border-l-[3px] border-[var(--accent)] pl-3 font-semibold', signature && 'text-right font-display font-bold')}>
        {parts}
      </p>
    );
  };

  return createPortal(
    <motion.div className="intro-backdrop fixed inset-0 z-[100] flex items-stretch justify-center bg-black/55 backdrop-blur-md"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} role="dialog" aria-modal="true" aria-labelledby="kyle-intro-title" aria-describedby="kyle-intro-note" data-testid="kyle-intro">
      <motion.div initial={reduceMotion ? false : { y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.1 }}
        className="glass-strong intro-panel relative flex w-full max-w-4xl flex-col overflow-hidden" data-testid="intro-panel">
        {/* A. Compact header */}
        <div className={cx('safe-top shrink-0 border-b border-line px-4 pb-2 pt-2.5 sm:px-5', compact ? 'flex flex-wrap items-baseline gap-x-3' : 'sm:py-3')}>
          <h2 id="kyle-intro-title" className="font-display text-lg font-extrabold leading-tight sm:text-xl">Meet {APP.tutor}</h2>
          <p className="text-xs text-muted sm:text-sm">{APP.tutorDescription}</p>
          <p id="kyle-intro-note" className="mt-0.5 text-[0.72rem] text-muted sm:text-xs">{compact ? `An AI tutor created by ${APP.creator} — not a real person.` : `HIMMEL is an AI tutor created by ${APP.creator} — not a real person.`}</p>
        </div>

        <div className="intro-body min-h-0 flex-1">
          {/* B. Avatar: compact by default, larger on request */}
          <div className="intro-avatar relative shrink-0" data-expanded={expanded || undefined} data-testid="intro-avatar">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,var(--accent-soft),transparent_70%)]" aria-hidden />
            <HimmelAvatar3D size="fill" round={false} framing="upper" bindSpeech expression="friendly" allowConsentPrompt debugId="intro" />
            <button className="glass-soft absolute right-1.5 top-1.5 z-10 grid h-9 w-9 place-items-center rounded-full text-muted hover:text-ink" onClick={() => setExpanded((e) => !e)}
              aria-pressed={expanded} aria-label={expanded ? 'Make HIMMEL smaller' : 'Show HIMMEL larger'} title={expanded ? 'Smaller' : 'Larger'} data-testid="intro-avatar-expand">
              {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
          </div>

          {/* C. The whole introduction, as HIMMEL's chat messages; the sentence he is saying is highlighted. */}
          <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-labelledby="intro-transcript-title">
            <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-line px-4 py-1.5 text-[0.72rem] text-muted sm:border-b-0 sm:pt-3">
              <span id="intro-transcript-title" className="font-semibold text-ink">What HIMMEL is saying</span>
              {sync && (
                <span className={cx('chip !py-0 text-[0.68rem]', sync.estimated ? 'chip-warning' : 'chip-muted')} title={sync.detail} data-testid="intro-sync" data-estimated={sync.estimated || undefined}>
                  {sync.label}<span className="sr-only">. {sync.detail}</span>
                </span>
              )}
            </div>
            <div ref={scrollRef} className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4 pt-2 sm:px-4" data-testid="intro-chat"
              onScroll={checkEnd} onWheel={markUserScroll} onTouchMove={markUserScroll} onKeyDown={markUserScroll} tabIndex={0} aria-label="Introduction transcript">
              <ol className="flex flex-col gap-2.5 text-[0.98rem] leading-relaxed text-ink" data-testid="intro-transcript" data-current-message={currentMessage}>
                {messages.map((ps, mi) => (
                  <motion.li key={mi} initial={reduceMotion ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, delay: Math.min(mi, 6) * 0.04 }}
                    className="flex items-end gap-2" data-testid="intro-message">
                    <span className={cx('shrink-0 max-[379px]:hidden', mi !== messages.length - 1 && 'invisible')} aria-hidden><KyleAvatar size={28} ring={false} /></span>
                    <div className={cx('glass-soft min-w-0 max-w-full flex-1 space-y-3 break-words rounded-2xl rounded-bl-md px-3.5 py-2.5 sm:flex-initial sm:px-4', mi === currentMessage && 'ring-1 ring-[var(--accent)]')}>
                      {ps.map((pi) => renderParagraph(paragraphs[pi], pi))}
                    </div>
                  </motion.li>
                ))}
              </ol>
            </div>
          </section>
        </div>
        {/* Read out by screen readers only when HIMMEL's voice is off (otherwise the voice is already speaking). */}
        <div className="sr-only" aria-live="polite">{running && snap.engine === 'text' && snap.state !== 'paused' ? segments[index]?.text : ''}</div>

        {/* D. Playback controls: one row where there is room, two on narrow phones. */}
        <div className={cx('safe-bottom shrink-0 border-t border-line px-3 py-2 sm:px-4', !compact && 'sm:py-3', compact && 'intro-controls')}>
          {!supported && <p className="mb-1.5 text-xs text-muted">Voice playback isn’t available in this browser, so the introduction is shown as text.</p>}
          {supported && settings.voiceEnabled && !compact && <p className="mb-1.5 text-xs text-muted">Voice: {snap.engine === 'cloud' ? 'HIMMEL cloud voice' : 'this device’s voice'} — voices differ between devices.</p>}
          {started && !compact && <KyleSpeechStatus snap={snap} className="mb-1.5" />}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            {!started && <button className="btn btn-primary" onClick={start} data-autofocus data-testid="intro-play"><Play size={16} /> Play introduction</button>}
            {started && <KyleVoiceControls snap={snap} size={compact ? 'sm' : 'md'} />}
            {!started && (
              <button className="btn btn-ghost btn-icon" onClick={() => void updateSettings({ voiceEnabled: !settings.voiceEnabled })} aria-pressed={!settings.voiceEnabled}
                aria-label={settings.voiceEnabled ? 'Turn voice off (subtitles only)' : 'Turn voice on'} title={settings.voiceEnabled ? 'Voice on' : 'Subtitles only'}>
                {settings.voiceEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
              </button>
            )}
            <div className="ml-auto flex min-w-0 items-center gap-2">
              {started && compact && <KyleSpeechStatus snap={snap} compact />}
              {ended
                ? <button className="btn btn-primary" onClick={finish} data-testid="intro-continue">Let’s go! <ChevronRight size={16} /></button>
                : <button className={cx('btn btn-ghost whitespace-nowrap', compact && 'btn-sm')} onClick={finish} data-testid="intro-skip"><SkipForward size={16} /> {reachedEnd && !running ? 'Close introduction' : 'Skip introduction'}</button>}
            </div>
          </div>
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}

/* --------------------------- Walkthrough --------------------------- */

function Walkthrough({ onDone }: { onDone: (skipped: boolean) => void }) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const cardRef = useRef<HTMLDivElement>(null);
  const step = STEPS[i];

  useEffect(() => {
    if (step.route && location.pathname !== step.route) navigate(step.route);
  }, [step, location.pathname, navigate]);

  // Locate and track the target element (it may render after navigation).
  useLayoutEffect(() => {
    let raf = 0;
    let tries = 0;
    let el: HTMLElement | null = null;
    const measure = () => {
      el ??= findTarget(step.targets);
      if (!el && tries++ < 30) { raf = requestAnimationFrame(measure); return; }
      setRect(el ? el.getBoundingClientRect() : null);
    };
    const locate = () => {
      el = findTarget(step.targets);
      if (el) {
        const r = el.getBoundingClientRect();
        if (r.top < 70 || r.bottom > window.innerHeight - 90) el.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
      }
      measure();
    };
    const t = setTimeout(locate, 60);
    const onChange = () => { el = null; measure(); };
    window.addEventListener('resize', onChange);
    window.addEventListener('scroll', onChange, true);
    return () => { clearTimeout(t); cancelAnimationFrame(raf); window.removeEventListener('resize', onChange); window.removeEventListener('scroll', onChange, true); };
  }, [step, location.pathname]);

  useEffect(() => { cardRef.current?.focus(); }, [i]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDone(true);
      if (e.key === 'ArrowRight') next();
      if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const next = () => (i + 1 < STEPS.length ? setI(i + 1) : onDone(false));
  const pad = 8;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const cardW = Math.min(360, vw - 24);
  let cardStyle: React.CSSProperties = { width: cardW, left: (vw - cardW) / 2, top: vh / 2 - 110 };
  if (rect) {
    const below = rect.bottom + pad + 12;
    const placeBelow = below + 230 < vh || rect.top < 240;
    const left = Math.min(Math.max(12, rect.left + rect.width / 2 - cardW / 2), vw - cardW - 12);
    cardStyle = placeBelow ? { width: cardW, left, top: Math.min(below, vh - 250) } : { width: cardW, left, bottom: vh - rect.top + pad + 12 };
  }

  return createPortal(
    <div className="fixed inset-0 z-[95]" data-testid="walkthrough">
      {rect ? (
        <motion.div aria-hidden className="pointer-events-none fixed rounded-2xl ring-2 ring-[var(--accent)]"
          animate={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }}
          transition={{ type: 'spring', stiffness: 300, damping: 32 }}
          style={{ boxShadow: '0 0 0 9999px rgba(3, 6, 20, 0.62)' }} />
      ) : <div aria-hidden className="fixed inset-0 bg-[rgba(3,6,20,0.62)]" />}
      {/* Block clicks on the page while the tour runs */}
      <div className="fixed inset-0" onClick={(e) => e.stopPropagation()} />
      <AnimatePresence mode="wait">
        <motion.div key={i} ref={cardRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body"
          initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
          className="glass-strong fixed p-4 outline-none" style={cardStyle}>
          <div className="mb-2 flex items-center gap-2">
            <KyleAvatar size={34} />
            <div className="text-xs font-semibold text-muted">Step {i + 1} of {STEPS.length}</div>
          </div>
          <h3 id="tour-title" className="font-display text-lg font-bold">{step.title}</h3>
          <p id="tour-body" className="mt-1 text-sm text-muted">{step.body}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button className="btn btn-sm btn-ghost" onClick={() => onDone(true)} data-testid="tour-skip">Skip</button>
            <button className="btn btn-sm btn-ghost" onClick={() => setI(0)} aria-label="Replay walkthrough from the start"><RotateCcw size={14} /> Replay</button>
            <div className="ml-auto flex gap-2">
              <button className="btn btn-sm" onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0}><ChevronLeft size={14} /> Previous</button>
              <button className="btn btn-sm btn-primary" onClick={next} data-testid="tour-next">{i + 1 === STEPS.length ? 'Finish' : 'Next'} {i + 1 < STEPS.length && <ChevronRight size={14} />}</button>
            </div>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>,
    document.body,
  );
}
