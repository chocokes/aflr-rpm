import { describe, expect, it } from 'vitest';
import { chooseBookRenderer, cssSequenceVars, sceneDeadline, sceneTier } from './bookMode';
import { FULL_SEQUENCE } from './book/bookTimeline';

describe('how the launch book is drawn', () => {
  it('shows the still, open book when reduce motion is on', () => {
    expect(chooseBookRenderer({ reducedMotion: true, webgl: true, deviceMemory: 8 })).toBe('static');
  });

  it('uses the CSS book without WebGL or on very low-memory devices', () => {
    expect(chooseBookRenderer({ reducedMotion: false, webgl: false })).toBe('css');
    expect(chooseBookRenderer({ reducedMotion: false, webgl: true, deviceMemory: 1 })).toBe('css');
  });

  it('uses the 3D book everywhere else (memory unknown on Safari and Firefox)', () => {
    expect(chooseBookRenderer({ reducedMotion: false, webgl: true, deviceMemory: 2 })).toBe('3d');
    expect(chooseBookRenderer({ reducedMotion: false, webgl: true })).toBe('3d');
  });

  it('lowers the 3D quality on smaller devices', () => {
    expect(sceneTier({ deviceMemory: 8, cores: 8, saveData: false, handheld: false })).toBe('high');
    expect(sceneTier({ deviceMemory: 8, cores: 8, saveData: false, handheld: true })).toBe('mid');
    expect(sceneTier({ deviceMemory: 2, cores: 8, saveData: false, handheld: true })).toBe('low');
    expect(sceneTier({ cores: 2, saveData: false, handheld: false })).toBe('low');
    expect(sceneTier({ deviceMemory: 8, cores: 8, saveData: true, handheld: false })).toBe('low');
  });

  it('gives the 3D book longer to draw on the first launch, and never less than 1.5 s', () => {
    expect(sceneDeadline(100, 400, true)).toBe(4600);
    expect(sceneDeadline(100, 400, false)).toBe(2700);
    expect(sceneDeadline(0, 2000, false)).toBe(3500);
  });

  it('times the CSS book from the same sequence as the 3D book', () => {
    const v = cssSequenceVars(FULL_SEQUENCE);
    expect(v['--lb-appear']).toBe('1400ms');
    expect(v['--lb-awaken-at']).toBe('1400ms');
    expect(v['--lb-open-at']).toBe('3200ms');
    expect(v['--lb-reveal-at']).toBe('5800ms');
    expect(v['--lb-idle-at']).toBe('7000ms');
  });
});
