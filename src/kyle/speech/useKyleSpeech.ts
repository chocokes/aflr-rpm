import { useEffect, useSyncExternalStore } from 'react';
import { useApp } from '@/state/AppState';
import { clampPitch, loadVoices, onVoicesChanged, pickFilipinoVoice, pickKyleVoice, speechSupported } from '@/lib/voice';
import { kyleSpeech, type SpeechSnapshot } from './controller';

/** The live state of HIMMEL's speech (state, subtitles, word, expression…). */
export function useKyleSpeech(): SpeechSnapshot {
  return useSyncExternalStore(kyleSpeech.subscribe, kyleSpeech.getSnapshot, kyleSpeech.getSnapshot);
}

/**
 * Keeps the shared speech controller in step with the user's settings: chosen voice (or the
 * best voice listed as male), Filipino voice, speed, pitch, volume, voice on/off and whether
 * the cloud voice may be used (never in Local AI Only mode, never offline). Mount once, near
 * the app root. Voices are re-chosen when the device's voice list changes (Chrome and Edge
 * load some voices late).
 */
export function useKyleSpeechSettings() {
  const { settings, online } = useApp();
  const { voiceURI, voiceRate, voicePitch, voiceVolume, voiceFilipino, voiceEnabled, voiceSource, aiMode } = settings;
  useEffect(() => {
    let alive = true;
    const apply = (voices: SpeechSynthesisVoice[]) => {
      if (!alive) return;
      kyleSpeech.configure({
        voice: pickKyleVoice(voices, voiceURI),
        filipinoVoice: voiceFilipino === false ? undefined : pickFilipinoVoice(voices),
        rate: voiceRate || 1,
        pitch: clampPitch(voicePitch ?? 1),
        volume: voiceVolume ?? 1,
        muted: !voiceEnabled,
        preferCloud: voiceSource === 'cloud',
        cloudAllowed: aiMode !== 'local-only' && online,
      });
    };
    if (speechSupported()) void loadVoices().then(apply);
    else apply([]);
    const off = onVoicesChanged(() => apply(speechSynthesis.getVoices()));
    return () => { alive = false; off(); };
  }, [voiceURI, voiceRate, voicePitch, voiceVolume, voiceFilipino, voiceEnabled, voiceSource, aiMode, online]);

  // Leaving the page or hiding the app stops speech, so HIMMEL never talks to an empty room.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden' && kyleSpeech.getSnapshot().state === 'speaking') kyleSpeech.pause(); };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);
}
