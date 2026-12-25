import { Component, useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { startFinished } from '@/launch/startKind';
import type { ReminderProps } from './BrowserReminder';
import { detectBrowser } from './detect';
import { confirmBrowser, continueHere, shouldShowReminder } from './record';

/** The recommendation is advice: if its own code does not arrive in this time, the app opens without it. */
const LOAD_TIMEOUT_MS = 10_000;
/** Fetched only where it is shown, so Chrome and Safari never download it. */
async function loadReminder(): Promise<ComponentType<ReminderProps> | null> {
  try {
    // The catch must be out here: the build tool loads the styles around the import, and they can fail too.
    return await Promise.race([
      import('./BrowserReminder').then((m) => m.default),
      new Promise<null>((r) => { setTimeout(() => r(null), LOAD_TIMEOUT_MS); }),
    ]);
  } catch (err) {
    console.warn('The browser recommendation could not be loaded.', err);
    return null;
  }
}

/** Decided once per page load: a remount or a hot reload never asks again. */
let decided = false;

/**
 * The start-up screens (launch screen or refresh cover) were held back by public/theme-init.js.
 * Hand over to them now: the launch screen's minimum time counts from this moment, not from the
 * time spent reading the recommendation.
 */
function releaseStart() {
  decided = true;
  const root = document.documentElement;
  if (root.dataset.browser === undefined) return;
  delete root.dataset.browser;
  (window as Window & { __aflrLaunchStart?: number }).__aflrLaunchStart = performance.now();
}

/**
 * The first step of every start: which browser is this?
 *  - Google Chrome, Safari or the installed app: the app starts at once, with nothing added.
 *  - Any other browser: the recommendation, once. The app itself starts only after the user has
 *    chosen to stay, so nothing is downloaded, and neither the launch screen's record nor HIMMEL's
 *    introduction is touched, for someone who moves on to Chrome or Safari.
 */
export function BrowserGate({ children }: { children: ReactNode }) {
  const [info] = useState(() => detectBrowser());
  const [view, setView] = useState<'checking' | 'ask' | 'open'>(() => {
    if (!decided && !startFinished() && !info.recommended) return 'checking';
    releaseStart();
    return 'open';
  });
  const [Reminder, setReminder] = useState<ComponentType<ReminderProps> | null>(null);
  const open = useCallback(() => { releaseStart(); setView('open'); }, []);

  useEffect(() => { void confirmBrowser(info); }, [info]);
  useEffect(() => {
    if (view !== 'checking') return;
    let alive = true;
    void (async () => {
      const screen = (await shouldShowReminder(info)) ? await loadReminder() : null;
      if (!alive) return;
      if (!screen) return open();
      setReminder(() => screen);
      setView('ask');
    })();
    return () => { alive = false; };
  }, [view, info, open]);

  if (view === 'open') return <>{children}</>;
  if (view === 'checking' || !Reminder) return null;
  return createPortal(
    <OpenOnError onError={open}><Reminder info={info} onContinue={() => void continueHere(info).then(open)} /></OpenOnError>,
    document.body, // #root is inert until the app has started
  );
}

/** A mistake in the recommendation must never keep anyone out of the app. */
class OpenOnError extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: unknown) { console.warn('The browser recommendation failed', err); this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}
