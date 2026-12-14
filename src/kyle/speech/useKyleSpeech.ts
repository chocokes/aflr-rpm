import { useEffect, useSyncExternalStore } from 'react';
import { useApp } from '@/state/AppState';
import { loadVoices, pickKyleVoice, speechSupported } from '@/lib/voice';
import { kyleSpeech, type SpeechSnapshot } from './controller';

/** The live state of HIMMEL's speech (state, subtitles, word, expression…). */
export function useKyleSpeech(): SpeechSnapshot {
  return useSyncExternalStore(kyleSpeech.subscribe, kyleSpeech.getSnapshot, kyleSpeech.getSnapshot);
}

/**
 * Keeps the shared speech controller in step with the user's settings: chosen voice, speed,
 * pitch, voice on/off and whether the cloud voice may be used (never in Local AI Only mode,
 * never offline). Mount once, near the app root.
 */
export function useKyleSpeechSettings() {
  const { settings, online } = useApp();
  const { voiceURI, voiceRate, voicePitch, voiceEnabled, voiceSource, aiMode } = settings;
  useEffect(() => {
    let alive = true;
    const apply = (voices: SpeechSynthesisVoice[]) => {
      if (!alive) return;
      kyleSpeech.configure({
        voice: pickKyleVoice(voices, voiceURI),
        rate: voiceRate || 1,
        pitch: voicePitch || 1.08,
        muted: !voiceEnabled,
        preferCloud: voiceSource === 'cloud',
        cloudAllowed: aiMode !== 'local-only' && online,
      });
    };
    if (speechSupported()) void loadVoices().then(apply);
    else apply([]);
    return () => { alive = false; };
  }, [voiceURI, voiceRate, voicePitch, voiceEnabled, voiceSource, aiMode, online]);

  // Leaving the page or hiding the app stops speech, so HIMMEL never talks to an empty room.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden' && kyleSpeech.getSnapshot().state === 'speaking') kyleSpeech.pause(); };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);
}
