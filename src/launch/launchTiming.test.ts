import { describe, expect, it } from 'vitest';
import { LAUNCH_MIN_MS, launchMinMs, launchStartedAt, progressPercent, remainingMs } from './launchTiming';

describe('launch timing', () => {
  it('keeps the launch screen for at least five seconds from when it started', () => {
    expect(LAUNCH_MIN_MS).toBe(5000);
    expect(remainingMs(300, 120, 5000)).toBe(4820);
    expect(remainingMs(4000, 0, 5000)).toBe(1000);
  });

  it('leaves straight away once the start-up work took longer than the minimum', () => {
    expect(remainingMs(7400, 100, 5000)).toBe(0);
    expect(remainingMs(5100, 100, 5000)).toBe(0);
  });

  it('reads the start time recorded before first paint, else navigation start', () => {
    expect(launchStartedAt({ __aflrLaunchStart: 84.5 } as never)).toBe(84.5);
    expect(launchStartedAt({} as never)).toBe(0);
    expect(launchStartedAt({ __aflrLaunchStart: 'soon' } as never)).toBe(0);
    expect(launchStartedAt({ __aflrLaunchStart: Number.NaN } as never)).toBe(0);
  });

  it('lets tests shorten the minimum but never lengthen it', () => {
    expect(launchMinMs({} as never)).toBe(5000);
    expect(launchMinMs({ __aflrLaunchMinMs: 0 } as never)).toBe(0);
    expect(launchMinMs({ __aflrLaunchMinMs: 1200 } as never)).toBe(1200);
    expect(launchMinMs({ __aflrLaunchMinMs: 60000 } as never)).toBe(5000);
    expect(launchMinMs({ __aflrLaunchMinMs: -1 } as never)).toBe(5000);
    expect(launchMinMs({ __aflrLaunchMinMs: '0' } as never)).toBe(5000);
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
