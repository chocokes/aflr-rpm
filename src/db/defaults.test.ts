import { describe, expect, it } from 'vitest';
import { defaultSettings, mergeSettings } from './defaults';

describe('mergeSettings', () => {
  it('new installs get the male-voice defaults', () => {
    const s = mergeSettings(undefined);
    expect(s).toMatchObject({ voicePitch: 1, voiceVolume: 1, voiceFilipino: true, voiceProfile: 2 });
  });
  it('replaces the old raised default pitch (1.08) once, keeping other choices', () => {
    const old = { ...defaultSettings(), voicePitch: 1.08, voiceRate: 1.15, voiceURI: 'Daniel', theme: 'dark' as const };
    delete (old as Partial<typeof old>).voiceProfile;
    delete (old as Partial<typeof old>).voiceVolume;
    const s = mergeSettings(old);
    expect(s).toMatchObject({ voicePitch: 1, voiceRate: 1.15, voiceURI: 'Daniel', theme: 'dark', voiceVolume: 1, voiceProfile: 2 });
  });
  it('brings a high saved pitch into the new range, and leaves a chosen pitch alone after that', () => {
    const old = { ...defaultSettings(), voicePitch: 1.35 };
    delete (old as Partial<typeof old>).voiceProfile;
    expect(mergeSettings(old).voicePitch).toBe(1.1);
    expect(mergeSettings({ ...defaultSettings(), voicePitch: 0.92, voiceProfile: 2 }).voicePitch).toBe(0.92);
  });
});
