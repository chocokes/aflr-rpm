/**
 * What this page load is. Decided once per page load, never by a component mounting:
 *
 *  - 'first-launch': the app has never finished a launch on this device. The launch screen, at least 10 seconds.
 *  - 'opening': the app is opened again (new tab, installed app, typed address). The launch screen, 5 seconds.
 *  - 'restore': a page that was already open loads again (a refresh, an update, a tab the browser
 *    had dropped). No launch screen: straight back to the page the user was on.
 *
 * Two facts decide it. How the page was loaded comes from the browser's Navigation Timing and is
 * known before the first paint (public/theme-init.js marks <html data-start="restore">). Whether
 * the first launch was completed comes from the app's database (firstLaunch.ts).
 *
 * Moving between pages inside the app is not a page load, so it never gets here.
 */
import type { LaunchState } from './firstLaunch';

export type StartKind = 'first-launch' | 'opening' | 'restore';

const LAUNCH_ID = 'aflr-launch';
const RESTORE_ID = 'aflr-restore';

/** The page was already open and is loading again (known before the first paint). */
export const isRestoring = (root: HTMLElement = document.documentElement) => root.dataset.start === 'restore';

export function startKind(restoring: boolean, launch: LaunchState): StartKind {
  // A refresh of a page that never got as far as starting the app (an error page, or the browser's
  // site data was cleared) is still this device's very first launch.
  if (launch === 'new') return 'first-launch';
  if (restoring) return 'restore';
  return launch === 'completed' ? 'opening' : 'first-launch';
}

/**
 * Settles the kind once the first-launch record has been read. A page load that looked like a
 * restore but is the very first launch gets its launch screen now, with its time counted from here.
 */
export function settleStart(launch: LaunchState): StartKind {
  const kind = startKind(isRestoring(), launch);
  if (kind === 'first-launch' && isRestoring()) {
    delete document.documentElement.dataset.start;
    (window as Window & { __aflrLaunchStart?: number }).__aflrLaunchStart = performance.now();
  }
  return kind;
}

/**
 * The start is over: its markup is gone for good. A component that mounts again later (a remount,
 * a hot reload) finds nothing to show, so the launch screen cannot come back without a new page load.
 */
export const startFinished = () => !document.getElementById(LAUNCH_ID);

export function finishStart(): void {
  document.getElementById('root')?.removeAttribute('inert');
  document.getElementById(LAUNCH_ID)?.remove();
  document.getElementById(RESTORE_ID)?.remove();
}
