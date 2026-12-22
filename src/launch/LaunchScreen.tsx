/**
 * Drives the launch screen that index.html paints before any app code runs (#aflr-launch).
 *
 * The sky, clouds, castle, butterflies, title and progress panel are static HTML and CSS, so
 * React never re-creates them. This component:
 *  - writes the real start-up progress into the panel (database, study materials; nothing is faked),
 *  - keeps the screen up for at least 10 seconds on the first launch on this device and 5 seconds
 *    on every launch after it, and in any case until start-up has really finished,
 *  - shows start-up errors with a retry button (no waiting on an error),
 *  - draws the magical Psychology book: the 3D scene where the device can run it, otherwise the
 *    CSS book, or the still open book when reduce motion is on,
 *  - records the first launch as completed once it has played to its end (never the HIMMEL
 *    introduction, which has its own record),
 *  - bursts and fades into the already-rendered app, then removes itself.
 */
import { Component, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '@/state/AppState';
import { detectWebGL, isHandheld, networkCost, prefersReducedMotion } from '@/kyle/avatar/capabilities';
import { launchMinMs, launchStartedAt, progressPercent, remainingMs, STUCK_AFTER_MS } from './launchTiming';
import { markFirstLaunchComplete } from './firstLaunch';
import { chooseBookRenderer, cssSequenceVars, sceneDeadline, sceneTier, type BookRenderer, type SceneTier } from './bookMode';
import { fitSequence, FULL_SEQUENCE, SHORT_SEQUENCE } from './book/bookTimeline';

const loadScene = () => import('./book/StartupScene');
const StartupScene = lazy(loadScene);

type Phase = 'shown' | 'leaving' | 'gone';
type Book = { mode: 'pending' } | { mode: BookRenderer; tier?: SceneTier };

/** The 3D book is only started with at least this much of the minimum time left. */
const SCENE_MIN_LEFT_MS = 1500;
/** How long the burst and fade into the app may take before the launch screen is removed regardless. */
const FADE_TIMEOUT_MS = 1500;

export function LaunchScreen({ onOpen }: { onOpen: () => void }) {
  const { ready, bootError, bootProgress, retryBoot, settings, firstLaunch } = useApp();
  const [el] = useState(() => document.getElementById('aflr-launch'));
  const [phase, setPhase] = useState<Phase>('shown');
  const [book, setBook] = useState<Book>({ mode: 'pending' });
  const [sceneShown, setSceneShown] = useState(false);
  const requested = useRef(0);
  const shownRef = useRef(false);
  shownRef.current = sceneShown;
  // If the 3D book stops after it was seen (lost graphics context), show the still open book
  // rather than closing and reopening it.
  const fallBack = () => setBook({ mode: shownRef.current ? 'static' : 'css' });
  // Until the database says otherwise (or cannot be read), treat this as a later launch.
  const first = firstLaunch === true;
  const known = firstLaunch !== null;
  const [debug] = useState(() => {
    try { return localStorage.getItem('aflr-debug-launch') === '1' || import.meta.env.DEV; } catch { return false; }
  });

  // Choose how to draw the book (once). Reduce motion needs no wait; the rest waits for the
  // first-launch record so the right sequence (full or short) plays.
  useEffect(() => {
    if (book.mode !== 'pending' || !el) return;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    const reduced = prefersReducedMotion(settings.reduceMotion);
    const renderer = chooseBookRenderer({ reducedMotion: reduced, webgl: !reduced && !!detectWebGL(), deviceMemory: memory });
    // Not worth starting the 3D book for a launch screen about to leave (only automated tests
    // shorten the minimum that far): the CSS book is used instead.
    const worth3d = (end: number) => end - performance.now() >= SCENE_MIN_LEFT_MS;
    // Start fetching the 3D chunk straight away, while the database opens.
    if (renderer === '3d' && worth3d(launchStartedAt() + launchMinMs(false))) void loadScene().catch(() => { /* reported when it mounts */ });
    if (renderer !== 'static' && !known && !bootError) return;
    if (renderer === '3d' && !worth3d(launchStartedAt() + launchMinMs(firstLaunch === true))) setBook({ mode: 'css' });
    else if (renderer === '3d') {
      requested.current = performance.now();
      setBook({ mode: '3d', tier: sceneTier({ deviceMemory: memory, cores: navigator.hardwareConcurrency, saveData: networkCost().saveData, handheld: isHandheld() }) });
    } else setBook({ mode: renderer });
  }, [book.mode, el, known, bootError, settings.reduceMotion, firstLaunch]);

  // Start-up that stops moving (a download or a database that never answers) must not wait for ever.
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    setStuck(false);
    if (ready || bootError) return;
    const t = window.setTimeout(() => setStuck(true), STUCK_AFTER_MS);
    return () => window.clearTimeout(t);
  }, [bootProgress.label, bootProgress.value, ready, bootError]);

  const launchEnd = launchStartedAt() + launchMinMs(first);

  // The book's mode → the markup (CSS shows the right book). The CSS book is timed to fit.
  useLayoutEffect(() => {
    if (!el) return;
    el.dataset.firstLaunch = known ? String(first) : 'unknown';
    el.dataset.book = book.mode === '3d' ? (sceneShown ? '3d' : 'pending') : book.mode;
    if (book.mode === 'css' && !el.dataset.bookSequence) {
      const seq = fitSequence(first ? FULL_SEQUENCE : SHORT_SEQUENCE, (launchEnd - performance.now()) / 1000);
      for (const [k, v] of Object.entries(cssSequenceVars(seq))) el.style.setProperty(k, v);
      el.dataset.bookSequence = seq.name;
    }
  }, [el, book.mode, sceneShown, first, known, launchEnd]);

  // The 3D book must draw in time, or the CSS book takes over (and the 3D scene is unloaded).
  useEffect(() => {
    if (book.mode !== '3d' || sceneShown) return;
    const wait = Math.max(0, sceneDeadline(launchStartedAt(), requested.current, first) - performance.now());
    const t = window.setTimeout(() => setBook({ mode: 'css' }), wait);
    return () => window.clearTimeout(t);
  }, [book.mode, sceneShown, first]);

  // Real progress → the static markup.
  useLayoutEffect(() => {
    if (!el || phase === 'gone') return;
    const track = el.querySelector<HTMLElement>('.launch__track');
    const bar = el.querySelector<HTMLElement>('[data-launch="bar"]');
    const status = el.querySelector<HTMLElement>('.launch__status');
    const pct = progressPercent(bootProgress.value);
    if (track) {
      track.setAttribute('aria-valuemin', '0');
      track.setAttribute('aria-valuemax', '100');
      track.setAttribute('aria-valuenow', String(pct));
    }
    if (bar) {
      bar.classList.remove('is-busy');
      bar.style.width = `${pct}%`;
    }
    if (status && status.textContent !== bootProgress.label) status.textContent = bootProgress.label;
    el.dataset.state = bootError ? 'error' : ready ? 'ready' : 'loading';
  }, [el, phase, bootProgress, bootError, ready]);

  // Leave once start-up has finished and the minimum time for this launch has passed.
  useEffect(() => {
    if (phase !== 'shown' || !ready || !known) return;
    const t = window.setTimeout(() => setPhase('leaving'), remainingMs(performance.now(), launchStartedAt(), launchMinMs(first)));
    return () => window.clearTimeout(t);
  }, [phase, ready, known, first]);

  // Burst and fade into the app (already rendered underneath), then remove the launch screen.
  useEffect(() => {
    if (phase !== 'leaving') return;
    if (first) void markFirstLaunchComplete();
    document.getElementById('root')?.removeAttribute('inert');
    onOpen();
    if (!el) { setPhase('gone'); return; }
    el.classList.add('launch--out');
    el.setAttribute('aria-hidden', 'true');
    const done = () => setPhase('gone');
    const onEnd = (e: TransitionEvent) => { if (e.target === el && e.propertyName === 'opacity') done(); };
    el.addEventListener('transitionend', onEnd);
    const t = window.setTimeout(done, FADE_TIMEOUT_MS);
    return () => { el.removeEventListener('transitionend', onEnd); window.clearTimeout(t); };
  }, [phase, el, onOpen, first]);

  useEffect(() => { if (phase === 'gone') el?.remove(); }, [phase, el]);

  if (!el || phase === 'gone') return null;
  const errorSlot = el.querySelector('#aflr-launch-error');
  const slot3d = el.querySelector('#aflr-launch-3d');
  return (
    <>
      {bootError && errorSlot && createPortal(
        <>
          <p className="launch__error" role="alert">We couldn't finish setting up: {bootError}</p>
          <p className="launch__note">The first launch needs an internet connection to download the study materials. After that, AFLR RPm works offline.</p>
          <button type="button" className="launch__retry" onClick={retryBoot}>Try again</button>
        </>,
        errorSlot,
      )}
      {stuck && !ready && !bootError && errorSlot && createPortal(
        <>
          <p className="launch__error" role="alert">This is taking longer than usual.</p>
          <p className="launch__note">Check your internet connection and close other tabs of AFLR RPm, then try again. Your saved records are safe.</p>
          <button type="button" className="launch__retry" onClick={() => location.reload()}>Try again</button>
        </>,
        errorSlot,
      )}
      {book.mode === '3d' && book.tier && slot3d && createPortal(
        <Quiet onError={fallBack}>
          <Suspense fallback={null}>
            <StartupScene
              sequence={first ? FULL_SEQUENCE : SHORT_SEQUENCE}
              launchEnd={launchEnd}
              leaving={phase === 'leaving'}
              tier={book.tier}
              debug={debug}
              onReady={() => setSceneShown(true)}
              onLost={fallBack}
            />
          </Suspense>
        </Quiet>,
        slot3d,
      )}
    </>
  );
}

/** A failure in the 3D book must never stop the app from opening: the CSS book takes over. */
class Quiet extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: unknown) { console.warn('Launch screen 3D book failed', err); this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}
