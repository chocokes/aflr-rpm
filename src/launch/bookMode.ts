/**
 * How the launch-screen book is drawn on this device, decided once per launch.
 *
 *  - 'static': reduce motion is on (system or app setting): the open book, still, no 3D.
 *  - 'css':    no WebGL, or a very low-memory device: an SVG book whose cover turns open with
 *              CSS (lightweight fallback).
 *  - '3d':     the real 3D book (three.js), at a quality tier that suits the device.
 */
import type { BookSequence } from './book/bookTimeline';

export type BookRenderer = 'static' | 'css' | '3d';
export type SceneTier = 'low' | 'mid' | 'high';

export function chooseBookRenderer(o: { reducedMotion: boolean; webgl: boolean; deviceMemory?: number }): BookRenderer {
  if (o.reducedMotion) return 'static';
  if (!o.webgl) return 'css';
  if (o.deviceMemory !== undefined && o.deviceMemory < 2) return 'css';
  return '3d';
}

/** Fewer particles, lower resolution and simpler pages on smaller devices. */
export function sceneTier(o: { deviceMemory?: number; cores?: number; saveData: boolean; handheld: boolean }): SceneTier {
  if (o.saveData || (o.deviceMemory !== undefined && o.deviceMemory < 4) || (o.cores !== undefined && o.cores <= 2)) return 'low';
  if (o.handheld || (o.cores !== undefined && o.cores <= 4)) return 'mid';
  return 'high';
}

/**
 * How long the 3D book may take to draw its first frame (ms after the launch started) before
 * the CSS book is used instead. Never sooner than 1.5 s after the scene was asked for.
 */
export function sceneDeadline(launchStart: number, requestedAt: number, firstLaunch: boolean): number {
  return Math.max(requestedAt + 1500, launchStart + (firstLaunch ? 4500 : 2600));
}

/** CSS custom properties that time the CSS book's sequence (milliseconds). */
export function cssSequenceVars(seq: BookSequence): Record<string, string> {
  const ms = (s: number) => `${Math.round(s * 1000)}ms`;
  const awakenAt = seq.appear;
  const openAt = awakenAt + seq.awaken;
  const revealAt = openAt + seq.open;
  return {
    '--lb-appear': ms(seq.appear),
    '--lb-awaken': ms(seq.awaken),
    '--lb-awaken-at': ms(awakenAt),
    '--lb-open': ms(seq.open),
    '--lb-open-at': ms(openAt),
    '--lb-reveal': ms(seq.reveal),
    '--lb-reveal-at': ms(revealAt),
    '--lb-idle-at': ms(revealAt + seq.reveal),
  };
}
