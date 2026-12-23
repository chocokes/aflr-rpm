// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finishStart, isRestoring, settleStart, startFinished, startKind } from './startKind';

const w = window as Window & { __aflrLaunchStart?: number };
const themeInit = readFileSync('public/theme-init.js', 'utf8');

/** Runs the real head script as the browser would for this kind of page load. */
function load({ type, legacy, referrer = '', discarded }: { type?: string; legacy?: number; referrer?: string; discarded?: boolean }) {
  delete document.documentElement.dataset.start;
  const performance = {
    now: () => 12,
    ...(type ? { getEntriesByType: () => [{ type }] } : {}),
    ...(legacy !== undefined ? { navigation: { type: legacy } } : {}),
  };
  const documentLike = { documentElement: document.documentElement, referrer, wasDiscarded: discarded };
  new Function('performance', 'document', 'location', themeInit)(performance, documentLike, { origin: 'https://app.example' });
  return isRestoring();
}

beforeEach(() => { document.body.innerHTML = '<div id="aflr-launch"></div><div id="aflr-restore"></div><div id="root" inert></div>'; });
afterEach(() => { delete document.documentElement.dataset.start; delete w.__aflrLaunchStart; vi.restoreAllMocks(); });

describe('how the page was loaded (public/theme-init.js)', () => {
  it('a refresh restores; everything that opens the app does not', () => {
    expect(load({ type: 'reload' })).toBe(true);
    expect(load({ type: 'navigate' })).toBe(false);
    expect(load({ type: 'back_forward' })).toBe(false); // also a closed tab reopened
    expect(load({ type: 'prerender' })).toBe(false);
  });
  it('older browsers without Navigation Timing 2', () => {
    expect(load({ legacy: 1 })).toBe(true);
    expect(load({ legacy: 0 })).toBe(false);
    expect(load({ legacy: 2 })).toBe(false);
    expect(load({})).toBe(false); // cannot tell: an opening
  });
  it('a page load that started inside the app is not an opening; one from another site is', () => {
    expect(load({ type: 'navigate', referrer: 'https://app.example/exams' })).toBe(true);
    expect(load({ type: 'navigate', referrer: 'https://www.google.com/' })).toBe(false);
    expect(load({ type: 'navigate', referrer: 'https://app.example.evil.test/' })).toBe(false);
  });
  it('a tab the browser dropped to save memory restores', () => {
    expect(load({ type: 'navigate', discarded: true })).toBe(true);
  });
});

describe('start kind', () => {
  it('first launch, later opening, refresh', () => {
    expect(startKind(false, 'new')).toBe('first-launch');
    expect(startKind(false, 'completed')).toBe('opening');
    expect(startKind(true, 'completed')).toBe('restore');
  });
  it('an interrupted first launch: opened again shows it again, a refresh does not', () => {
    expect(startKind(false, 'unfinished')).toBe('first-launch');
    expect(startKind(true, 'unfinished')).toBe('restore');
  });
  it('a refresh on a device that never started the app is its first launch, timed from when it appears', () => {
    document.documentElement.dataset.start = 'restore';
    w.__aflrLaunchStart = 1;
    vi.spyOn(performance, 'now').mockReturnValue(900);
    expect(settleStart('new')).toBe('first-launch');
    expect(isRestoring()).toBe(false);
    expect(w.__aflrLaunchStart).toBe(900);
  });
  it('a normal first launch keeps its own start time', () => {
    w.__aflrLaunchStart = 34;
    expect(settleStart('new')).toBe('first-launch');
    expect(w.__aflrLaunchStart).toBe(34);
  });
  it('once over, it stays over for this page load', () => {
    expect(startFinished()).toBe(false);
    finishStart();
    expect(startFinished()).toBe(true);
    expect(document.getElementById('aflr-restore')).toBeNull();
    expect(document.getElementById('root')!.hasAttribute('inert')).toBe(false);
  });
});
