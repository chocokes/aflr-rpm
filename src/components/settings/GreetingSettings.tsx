import { useEffect, useState } from 'react';
import { HandHeart, PlayCircle } from 'lucide-react';
import { Toggle, useToast } from '@/components/ui';
import { GREETING_PREVIEW_SOURCE, previewGreeting } from '@/components/WelcomeGreeting';
import { kyleSpeech } from '@/kyle/speech/controller';
import { useApp } from '@/state/AppState';
import type { Settings } from '@/types';
import { Section } from './Section';

/** Himmel Preferences: how he welcomes the examinee, and what he may know about the study results. */
export function HimmelPreferences() {
  const { settings, updateSettings } = useApp();
  const toast = useToast();
  const [preview, setPreview] = useState('');
  const on = settings.greetingEnabled !== false;
  const aloud = settings.greetingVoice !== false;
  const volume = settings.greetingVolume ?? 0.9;
  useEffect(() => () => { if (kyleSpeech.getSnapshot().sourceId === GREETING_PREVIEW_SOURCE) kyleSpeech.stop(); }, []);
  return (
    <Section id="greeting" icon={<HandHeart size={18} />} title="Himmel Preferences">
      <h3 className="font-semibold">Welcome Greeting</h3>
      <Toggle checked={on} onChange={(v) => updateSettings({ greetingEnabled: v })} label="Greet me when I open the app" description="Once each time the app is opened, never during an exam." />
      {on && (
        <>
          <Toggle checked={aloud && settings.voiceEnabled} onChange={(v) => updateSettings(v ? { greetingVoice: true, voiceEnabled: true } : { greetingVoice: false })} label="Enable sound"
            description="On: HIMMEL says his welcome every time you open the app. If the browser blocks sound at first, he starts on your first tap. Off: the welcome is text only." />
          <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label><span className="label">Language</span>
              <select className="select" value={settings.greetingLanguage ?? 'app'} onChange={(e) => updateSettings({ greetingLanguage: e.target.value as Settings['greetingLanguage'] })}>
                <option value="app">Same as HIMMEL</option><option value="en">English</option><option value="fil">Filipino</option><option value="taglish">Taglish</option>
              </select></label>
            <label><span className="label">Kind of greeting</span>
              <select className="select" value={settings.greetingStyle ?? 'personal'} onChange={(e) => updateSettings({ greetingStyle: e.target.value as Settings['greetingStyle'] })}>
                <option value="personal">Personal: from my progress</option><option value="encouraging">Encouraging words</option><option value="simple">Short and simple</option>
              </select></label>
            <label><span className="label">Greeting volume: {Math.round(volume * 100)}%</span>
              <input type="range" min={0} max={1} step={0.05} value={volume} disabled={!aloud || !settings.voiceEnabled} onChange={(e) => updateSettings({ greetingVolume: Number(e.target.value) })} className="h-11 w-full accent-[var(--accent)]" /></label>
          </div>
          <button className="btn mt-3" onClick={async () => { try { setPreview((await previewGreeting(volume, aloud && settings.voiceEnabled)).text); } catch { toast('The preview could not be made.', 'error'); } }}><PlayCircle size={16} /> Preview</button>
          {preview && <p className="glass-soft mt-3 p-3 text-sm" aria-live="polite" data-testid="greeting-preview">{preview}</p>}
        </>
      )}
      <h3 className="mt-5 font-semibold">Study results in chat</h3>
      <Toggle checked={!!settings.shareProgress} onChange={(v) => updateSettings({ shareProgress: v })} label="Let HIMMEL use my study summary"
        description="With this on, a short summary (scores by subject and topic, readiness, streak and today’s plan) goes to the online AI with your chat messages, so his advice fits you. Off by default. The offline model can always use it, because nothing leaves this device." />
    </Section>
  );
}
