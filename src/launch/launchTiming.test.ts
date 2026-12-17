import { describe, expect, it } from 'vitest';
import { FIRST_LAUNCH_MIN_MS, launchMinMs, launchStartedAt, progressPercent, remainingMs, RETURNING_LAUNCH_MIN_MS } from './launchTiming';

describe('launch timing', () => {
  it('is 10 seconds on the first launch on a device and 5 seconds on every launch after it', () => {
    expect(FIRST_LAUNCH_MIN_MS).toBe(10_000);
    expect(RETURNING_LAUNCH_MIN_MS).toBe(5_000);
    expect(launchMinMs(true, {} as never)).toBe(10_000);
    expect(launchMinMs(false, {} as never)).toBe(5_000);
  });

  it('counts the minimum from when the launch screen started', () => {
    expect(remainingMs(300, 120, 5000)).toBe(4820);
    expect(remainingMs(4000, 0, 10_000)).toBe(6000);
  });

  it('is a minimum, not a maximum: once start-up took longer, it leaves straight away', () => {
    expect(remainingMs(12_400, 100, 10_000)).toBe(0);
    expect(remainingMs(5100, 100, 5000)).toBe(0);
  });

  it('reads the start time recorded before first paint, else navigation start', () => {
    expect(launchStartedAt({ __aflrLaunchStart: 84.5 } as never)).toBe(84.5);
    expect(launchStartedAt({} as never)).toBe(0);
    expect(launchStartedAt({ __aflrLaunchStart: 'soon' } as never)).toBe(0);
    expect(launchStartedAt({ __aflrLaunchStart: Number.NaN } as never)).toBe(0);
  });

  it('lets tests shorten the minimum but never lengthen it', () => {
    expect(launchMinMs(true, { __aflrLaunchMinMs: 0 } as never)).toBe(0);
    expect(launchMinMs(false, { __aflrLaunchMinMs: 1200 } as never)).toBe(1200);
    expect(launchMinMs(true, { __aflrLaunchMinMs: 60_000 } as never)).toBe(10_000);
    expect(launchMinMs(false, { __aflrLaunchMinMs: 60_000 } as never)).toBe(5_000);
    // Infinity keeps the real minimum (the tests that check the real timing use it).
    expect(launchMinMs(true, { __aflrLaunchMinMs: Infinity } as never)).toBe(10_000);
    expect(launchMinMs(false, { __aflrLaunchMinMs: -1 } as never)).toBe(5_000);
    expect(launchMinMs(false, { __aflrLaunchMinMs: '0' } as never)).toBe(5_000);
  });

  it('shows real progress as a clamped whole percentage', () => {
    expect(progressPercent(0)).toBe(0);
    expect(progressPercent(0.426)).toBe(43);
    expect(progressPercent(1)).toBe(100);
    expect(progressPercent(1.4)).toBe(100);
    expect(progressPercent(-0.2)).toBe(0);
    expect(progressPercent(Number.NaN)).toBe(0);
  });
});
