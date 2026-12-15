/**
 * Timing rules for the launch screen.
 *
 * The launch screen stays up for at least LAUNCH_MIN_MS, and longer if the real start-up work
 * (database, study materials) takes longer. It never leaves before that work is finished, and
 * it never shows the work as finished before it is.
 */

/** Minimum time the launch screen is shown, in milliseconds. */
export const LAUNCH_MIN_MS = 5000;

/** How long before the end the 3D HIMMEL must have drawn, or the portrait simply stays. */
export const LAUNCH_3D_CUTOFF_MS = 900;

/** Do not start loading the 3D HIMMEL with less time than this left on the launch screen. */
export const LAUNCH_3D_MIN_LEFT_MS = 1800;

type LaunchWindow = Window & { __aflrLaunchStart?: unknown; __aflrLaunchMinMs?: unknown };

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/**
 * When the launch screen started, on the performance.now() clock. public/theme-init.js records it
 * in the document head, just before the launch screen first paints; 0 (navigation start) otherwise.
 */
export function launchStartedAt(w: LaunchWindow = window as LaunchWindow): number {
  return finite(w.__aflrLaunchStart) ? w.__aflrLaunchStart : 0;
}

/**
 * The minimum time on screen. Automated tests lower it with window.__aflrLaunchMinMs so the rest
 * of the suite is not slowed down; it can only be lowered, never raised.
 */
export function launchMinMs(w: LaunchWindow = window as LaunchWindow): number {
  return finite(w.__aflrLaunchMinMs) ? Math.min(w.__aflrLaunchMinMs, LAUNCH_MIN_MS) : LAUNCH_MIN_MS;
}

/** Milliseconds still to wait before the launch screen may leave (0 when it may leave now). */
export function remainingMs(now: number, start: number, min: number): number {
  return Math.max(0, Math.round(start + min - now));
}

/** Clamped whole percentage for the progress bar. */
export function progressPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.min(1, Math.max(0, value)) * 100);
}
