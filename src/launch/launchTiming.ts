/**
 * Timing rules for the launch screen.
 *
 * The launch screen stays up for at least a minimum time, and longer if the real start-up work
 * (database, study materials) takes longer. It never leaves before that work is finished, and
 * it never shows the work as finished before it is.
 *
 * The minimum is longer on the very first launch on a device (the full book-opening welcome)
 * than on every launch after it.
 */

/** No start-up progress for this long: say so and offer a retry. */
export const STUCK_AFTER_MS = 15_000;

/** Minimum time on screen on the first launch on this device, in milliseconds. */
export const FIRST_LAUNCH_MIN_MS = 10_000;

/** Minimum time on screen on every later launch, in milliseconds. */
export const RETURNING_LAUNCH_MIN_MS = 5_000;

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
 * The minimum time on screen for this launch. Automated tests lower it with
 * window.__aflrLaunchMinMs so the rest of the suite is not slowed down; it can only be lowered,
 * never raised (Infinity keeps the real minimum).
 */
export function launchMinMs(firstLaunch: boolean, w: LaunchWindow = window as LaunchWindow): number {
  const real = firstLaunch ? FIRST_LAUNCH_MIN_MS : RETURNING_LAUNCH_MIN_MS;
  const cap = w.__aflrLaunchMinMs;
  return typeof cap === 'number' && cap >= 0 ? Math.min(cap, real) : real;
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
