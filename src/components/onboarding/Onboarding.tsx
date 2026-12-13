import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Play, RotateCcw, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { getMeta, setMeta } from '@/db/db';
import { useApp } from '@/state/AppState';
import { KyleAvatar } from '@/components/ui';
import { APP } from '@/db/defaults';
import { cx } from '@/lib/utils';
import { speechSupported } from '@/lib/voice';
import { kyleSpeech } from '@/kyle/speech/controller';
import { useKyleSpeech } from '@/kyle/speech/useKyleSpeech';
import { KyleSpeechStatus, KyleVoiceControls, splitByWord } from '@/kyle/KylePanel';
import { KyleAvatar3D } from '@/kyle/avatar/KyleAvatar3D';

/* ------------------------------------------------------------------ */
/* Intro text (supplied by the project owner — keep verbatim).         */
/* The name is the profile nickname so other examinees are greeted     */
/* by their own name; for the default profile it reads exactly "Anne". */
/* ------------------------------------------------------------------ */
export function introText(name: string): string {
  return `Hi, ${name}! It's nice to finally meet you! 😊

I'm Kyle, your personal AI Psychology Study Companion here in AFLR RPm.

I was created by Kyle Pontipedra to help you prepare for your journey toward becoming a Registered Psychometrician.

From learning Psychology concepts and understanding difficult theories to answering practice questions and preparing for your board examination, I'll be here to guide you every step of the way.

You don't have to figure everything out on your own. Whenever you have questions, need explanations, or simply need a little encouragement, you can always talk to me.

I'll help you learn at your own pace, understand your mistakes, recognize your progress, and become more confident in yourself.

Remember, ${name}, every expert was once a beginner. Don't be afraid to make mistakes. What matters is that we keep learning and moving forward.

So, are you ready?

Let's make that RPm dream a reality!

— Kyle 💙`;
}

interface OnboardingState { introCompletedAt?: string; tourCompletedAt?: string; tourSkipped?: boolean }
const META_KEY = 'onboarding';

/** Replays from Settings → Profile or Help. */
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
  { targets: ['nav-flashcards'], title: 'Flashcards', body: 'Spaced repetition schedules each card for the day you are about to forget it.' },
  { targets: ['nav-kyle'], title: 'Ask KYLE', body: 'Ask me anything in English, Filipino or Taglish. I check the app\'s lessons first and tell you which sources I used.' },
  { targets: ['kyle-status', 'nav-kyle'], title: 'My connection status', body: 'Shows whether I\'m online (Groq or Gemini) or running offline on your device. If one service is busy I switch automatically.' },
  { targets: ['nav-analytics', 'nav-more'], title: 'Analytics & more', body: 'Analytics, weakness analysis, the study planner, notes, reviewer import and PDF reports are here.' },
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
  const [state, setState] = useState<OnboardingState | null>(null);

  useEffect(() => {
    let alive = true;
    getMeta<OnboardingState>(META_KEY).then((s) => {
      if (!alive) return;
      const st = s ?? {};
      setState(st);
      if (!st.introCompletedAt) setPhase('intro');
      else if (!st.tourCompletedAt) setPhase('tour');
    });
    const onReplay = (e: Event) => setPhase((e as CustomEvent).detail === 'tour' ? 'tour' : 'intro');
    window.addEventListener('aflr:onboarding', onReplay);
    return () => { alive = false; window.removeEventListener('aflr:onboarding', onReplay); };
  }, []);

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
          onDone={async () => {
            const first = !state.introCompletedAt;
            await save({ introCompletedAt: new Date().toISOString() });
            setPhase(first && !state.tourCompletedAt ? 'tour' : 'none');
          }}
        />
      )}
      {phase === 'tour' && (
        <Walkthrough
          onDone={async (skipped) => {
            await save({ tourCompletedAt: new Date().toISOString(), tourSkipped: skipped });
            setPhase('none');
          }}
        />
      )}
    </>
  );
}

/* ------------------------------ Intro ------------------------------ */

function IntroOverlay({ onDone }: { onDone: () => void }) {
  const { profile, settings, updateSettings } = useApp();
  const text = useMemo(() => introText(profile.nickname?.trim() || profile.fullName.split(' ')[0] || 'there'), [profile.nickname, profile.fullName]);
  const snap = useKyleSpeech();
  const [started, setStarted] = useState(false);
  const activeRef = useRef<HTMLSpanElement>(null);
  const supported = speechSupported();

  // The intro is spoken through the shared controller, so the avatar's mouth follows it.
  useEffect(() => {
    kyleSpeech.load(text, { sourceId: 'intro', intent: 'greeting', idleExpression: 'friendly' });
    setStarted(false);
    return () => kyleSpeech.stop();
  }, [text]);

  const mine = snap.sourceId === 'intro';
  const segments = mine ? snap.segments : [];
  const index = mine ? snap.index : 0;
  const running = mine && (snap.state === 'speaking' || snap.state === 'preparing' || snap.state === 'resuming' || snap.state === 'paused');
  const ended = mine && started && snap.state === 'idle' && index === segments.length - 1;

  useEffect(() => { activeRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [index]);

  const start = () => { setStarted(true); kyleSpeech.play(0); };
  const finish = () => { kyleSpeech.stop(); onDone(); };

  const paragraphs = useMemo(() => {
    const out: { seg: (typeof segments)[number]; i: number }[][] = [];
    segments.forEach((seg, i) => { (out[seg.paragraph] ??= []).push({ seg, i }); });
    return out;
  }, [segments]);

  return createPortal(
    <motion.div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/55 p-0 backdrop-blur-md sm:items-center sm:p-4"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} role="dialog" aria-modal="true" aria-labelledby="kyle-intro-title" data-testid="kyle-intro">
      <motion.div initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.1 }}
        className="glass-strong relative flex max-h-[94dvh] w-full max-w-3xl flex-col overflow-hidden rounded-b-none sm:rounded-b-[1.25rem]">
        <div className="border-b border-line px-4 py-3 sm:px-5">
          <h2 id="kyle-intro-title" className="font-display text-xl font-extrabold">Meet {APP.tutor}</h2>
          <p className="text-sm text-muted">{APP.tutorDescription}</p>
          <p className="mt-0.5 text-xs text-faint">KYLE is an AI tutor created by {APP.creator} — not a real person.</p>
        </div>

        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          {/* Large animated KYLE */}
          <div className="relative mx-auto h-[min(34dvh,17rem)] w-full max-w-[15rem] shrink-0 sm:my-auto sm:h-[24rem] sm:w-60 sm:max-w-none">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,var(--accent-soft),transparent_70%)]" aria-hidden />
            <KyleAvatar3D size="fill" round={false} framing="upper" bindSpeech expression="friendly" allowConsentPrompt debugId="intro" />
          </div>

          {/* Synchronized subtitles: the sentence being spoken is highlighted, and the word when the voice reports it. */}
          <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-5 py-4 text-[0.98rem] leading-relaxed" aria-live="off" data-testid="intro-transcript">
            {paragraphs.map((p, pi) => (
              <p key={pi} className="mb-3">
                {p.map(({ seg, i }) => {
                  const current = started && i === index && (running || ended);
                  const parts = current && snap.word && snap.state === 'speaking' ? splitByWord(seg.text, seg.spoken, snap.word) : null;
                  return (
                    <span key={i} ref={i === index ? activeRef : undefined}
                      className={cx('rounded px-0.5 transition-colors', current ? 'bg-accent-soft text-ink' : started && !ended && i > index ? 'text-muted' : '')}>
                      {parts ? <>{parts[0]}<mark className="rounded bg-[var(--accent)] px-0.5 text-white">{parts[1]}</mark>{parts[2]}</> : seg.text}{' '}
                    </span>
                  );
                })}
              </p>
            ))}
          </div>
        </div>
        <div className="sr-only" aria-live="polite">{running && snap.state !== 'paused' ? segments[index]?.text : ''}</div>

        <div className="safe-bottom border-t border-line p-3 sm:p-4">
          {!supported && <p className="mb-2 text-xs text-muted">Voice playback isn’t available in this browser, so the introduction is shown as text.</p>}
          {supported && settings.voiceEnabled && <p className="mb-2 text-xs text-faint">Voice: {snap.engine === 'cloud' ? 'KYLE cloud voice' : 'this device’s voice'} — voices differ between devices.</p>}
          {started && <KyleSpeechStatus snap={snap} className="mb-2" />}
          <div className="flex flex-wrap items-center gap-2">
            {!started && <button className="btn btn-primary" onClick={start} data-autofocus data-testid="intro-play"><Play size={16} /> Play introduction</button>}
            {started && <KyleVoiceControls snap={snap} />}
            {!started && (
              <button className="btn btn-ghost btn-icon" onClick={() => void updateSettings({ voiceEnabled: !settings.voiceEnabled })} aria-pressed={!settings.voiceEnabled}
                aria-label={settings.voiceEnabled ? 'Turn voice off (subtitles only)' : 'Turn voice on'} title={settings.voiceEnabled ? 'Voice on' : 'Subtitles only'}>
                {settings.voiceEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
              </button>
            )}
            <div className="ml-auto flex gap-2">
              {ended
                ? <button className="btn btn-primary" onClick={finish} data-testid="intro-continue">Let’s go! <ChevronRight size={16} /></button>
                : <button className="btn btn-ghost" onClick={finish} data-testid="intro-skip"><SkipForward size={16} /> Skip introduction</button>}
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
