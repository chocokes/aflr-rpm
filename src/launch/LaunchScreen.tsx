/**
 * Drives the launch screen that index.html paints before any app code runs (#aflr-launch).
 *
 * The scene itself is static HTML and CSS, so React never re-creates it (the animations carry
 * on without a restart). This component only:
 *  - writes the real start-up progress into it (database, study materials; nothing is faked),
 *  - keeps it up for at least LAUNCH_MIN_MS, and until start-up has really finished,
 *  - shows start-up errors with a retry button (no waiting on an error),
 *  - may swap HIMMEL's portrait for the waving 3D HIMMEL where that needs no download prompt,
 *  - fades it out over the already-rendered app, then removes it.
 */
import { Component, lazy, Suspense, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '@/state/AppState';
import { detectWebGL, prefersReducedMotion } from '@/kyle/avatar/capabilities';
import { LAUNCH_3D_CUTOFF_MS, LAUNCH_3D_MIN_LEFT_MS, launchMinMs, launchStartedAt, progressPercent, remainingMs } from './launchTiming';

const LaunchHimmel3D = lazy(() => import('./LaunchHimmel3D'));

type Phase = 'shown' | 'leaving' | 'gone';

/** How long the fade into the app may take before the launch screen is removed regardless. */
const FADE_TIMEOUT_MS = 1100;

export function LaunchScreen({ onOpen }: { onOpen: () => void }) {
  const { ready, bootError, bootProgress, retryBoot, settings } = useApp();
  const [el] = useState(() => document.getElementById('aflr-launch'));
  const [phase, setPhase] = useState<Phase>('shown');
  const [threeD, setThreeD] = useState<{ deadline: number } | null>(null);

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

  // Leave once start-up has finished and the minimum time has passed.
  useEffect(() => {
    if (phase !== 'shown' || !ready) return;
    const t = window.setTimeout(() => setPhase('leaving'), remainingMs(performance.now(), launchStartedAt(), launchMinMs()));
    return () => window.clearTimeout(t);
  }, [phase, ready]);

  // The 3D HIMMEL, only with enough time left to be worth loading and only where it can run
  // without asking (KyleAvatar3D's rules: never an automatic download on mobile data).
  useEffect(() => {
    if (phase !== 'shown' || !ready || threeD) return;
    if (!settings.avatar3d || prefersReducedMotion(settings.reduceMotion)) return;
    const end = launchStartedAt() + launchMinMs();
    if (end - performance.now() < LAUNCH_3D_MIN_LEFT_MS || !detectWebGL()) return;
    setThreeD({ deadline: end - LAUNCH_3D_CUTOFF_MS });
  }, [phase, ready, threeD, settings.avatar3d, settings.reduceMotion]);

  // Fade into the app (already rendered underneath), then remove the launch screen.
  useEffect(() => {
    if (phase !== 'leaving') return;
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
  }, [phase, el, onOpen]);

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
      {threeD && slot3d && createPortal(
        <Quiet onError={() => { el.dataset.himmel = 'portrait'; }}>
          <Suspense fallback={null}>
            <LaunchHimmel3D deadline={threeD.deadline} onShown={() => { el.dataset.himmel = '3d'; }} onLost={() => { el.dataset.himmel = 'portrait'; }} />
          </Suspense>
        </Quiet>,
        slot3d,
      )}
    </>
  );
}

/** A failure in the optional 3D view must never stop the app from opening: the portrait stays. */
class Quiet extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: unknown) { console.warn('Launch screen 3D view failed', err); this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}
