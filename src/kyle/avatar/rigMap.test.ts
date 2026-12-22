import { describe, expect, it } from 'vitest';
import type { Intent } from '@/kyle/expressions';
import { cueIndex, gestureForCue, intentGesture, restingGesture } from './rigMap';

const segs = (...intents: (Intent | undefined)[]) => intents.map((intent) => ({ intent }));

describe('gesture cues', () => {
  it('maps intents to gestures, and the thinking/concerned expressions to held poses', () => {
    expect(intentGesture('greeting')?.clip).toBe('greet');
    expect(intentGesture('explanation')?.clip).toBe('explain');
    expect(intentGesture('celebration')?.clip).toBe('celebrate');
    expect(intentGesture(undefined)).toBeNull();
    expect(gestureForCue(undefined, 'thinking')).toEqual({ clip: 'think', hold: 0 });
    expect(gestureForCue('greeting', 'thinking')?.clip).toBe('greet');
    expect(restingGesture('listening')).toEqual({ clip: 'listen', hold: 0 });
    expect(restingGesture('friendly')).toBeNull();
    expect(gestureForCue(undefined, 'friendly')).toBeNull();
  });

  it('cues the current sentence when no sentence was skipped', () => {
    const s = segs('greeting', undefined, 'explanation');
    expect(cueIndex(s, 0, 0)).toBe(0);
    expect(cueIndex(s, 1, 1)).toBe(1);
    expect(cueIndex(s, 2, 2)).toBe(2);
  });

  it('still cues a greeting that ended between two frames', () => {
    // Frame A saw nothing of this utterance; frame B already sees the second sentence.
    expect(cueIndex(segs('greeting', undefined, 'explanation'), 1, 0)).toBe(0);
    expect(cueIndex(segs('greeting', undefined, undefined), 2, 0)).toBe(0);
  });

  it('prefers the current sentence when it has a gesture of its own', () => {
    expect(cueIndex(segs('greeting', 'explanation'), 1, 0)).toBe(1);
  });

  it('never looks back past sentences a frame already saw', () => {
    expect(cueIndex(segs('greeting', undefined, undefined), 2, 1)).toBe(2);
    expect(cueIndex(segs('greeting', undefined), 1, 2)).toBe(1);
  });
});
