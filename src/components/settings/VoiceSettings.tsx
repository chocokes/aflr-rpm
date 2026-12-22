/**
 * HIMMEL's voice settings: male voice selection with previews, Filipino voice, cloud voice,
 * speed, pitch, volume and mute. Voices are described by what their makers list (never by a
 * guess from the name), and the cloud voice preview reports the pitch measured from the audio
 * that actually played.
 */
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, PlayCircle, Volume2 } from 'lucide-react';
import { Toggle } from '@/components/ui';
import { Section } from './Section';
import { clampPitch, loadVoices, maleVoices, onVoicesChanged, pickFilipinoVoice, pickKyleVoice, PITCH_MAX, PITCH_MIN, speechSupported, usableVoices } from '@/lib/voice';
import { describeVoice, languageLabel, listedGenderText } from '@/lib/voiceCatalog';
import { describePitch } from '@/lib/pitch';
import { kyleSpeech } from '@/kyle/speech/controller';
import { useKyleSpeech } from '@/kyle/speech/useKyleSpeech';
import { KyleSpeechStatus, KyleVoiceControls } from '@/kyle/KylePanel';
import { cx } from '@/lib/utils';
import { useApp } from '@/state/AppState';

interface CloudStatus {
  configured?: boolean;
  voices?: { provider: string; model?: string; voice?: string; listedGender: 'male' | 'female' | 'unlisted' }[];
  issues?: { provider: string; code: string; message: string }[];
}

const PREVIEW_ID = 'settings-voice-preview';

function previewText(nickname?: string) {
  return `Hi ${nickname || 'there'}! I'm Himmel, your study companion. Kaya mo 'yan! Let's review test-retest reliability for the RPm exam together.`;
}

function platformTip(): string {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)) {
    return 'On iPhone and iPad: Settings → Accessibility → Spoken Content → Voices → English, download a male voice such as Daniel, Aaron or Arthur, then reload this page.';
  }
  if (/Android/.test(ua)) {
    return 'On Android, Chrome uses the phone’s text-to-speech voice and does not show voice names. In Android Settings, open Text-to-speech output (usually under Accessibility or System), choose the engine’s settings, install English voice data and pick a male voice. Or use the cloud voice below, if this site has one.';
  }
  if (/Windows/.test(ua)) {
    return 'On Windows, Microsoft Edge includes natural male voices (for example “James”, English Philippines, and “Andrew”). In Chrome, add voices under Windows Settings → Time & language → Speech.';
  }
  if (/Macintosh/.test(ua)) {
    return 'On a Mac: System Settings → Accessibility → Spoken Content → System voice → Manage Voices, add a male English voice such as Daniel, then reload this page.';
  }
  return 'Install a male English voice in your device’s speech settings, then reload this page.';
}

export function VoiceSection() {
  const { settings, updateSettings, profile, online } = useApp();
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [cloud, setCloud] = useState<'checking' | CloudStatus | null>('checking');
  const supported = speechSupported();
  const snap = useKyleSpeech();
  const [previewing, setPreviewing] = useState<{ kind: 'device' | 'cloud'; name: string } | null>(null);

  useEffect(() => {
    let alive = true;
    void loadVoices().then((v) => alive && setVoices(v));
    const off = onVoicesChanged(() => alive && setVoices(speechSynthesis.getVoices()));
    return () => { alive = false; off(); if (kyleSpeech.getSnapshot().sourceId === PREVIEW_ID) kyleSpeech.stop(); };
  }, []);
  useEffect(() => {
    if (!online) { setCloud(null); return; }
    let alive = true;
    fetch('/api/kyle-tts/status').then((r) => (r.ok ? r.json() : null)).then((j: CloudStatus | null) => alive && setCloud(j)).catch(() => alive && setCloud(null));
    return () => { alive = false; };
  }, [online]);

  const males = useMemo(() => maleVoices(voices).filter((v) => !/^(fil|tl)\b/i.test(v.lang)), [voices]);
  const others = useMemo(() => usableVoices(voices).filter((v) => !males.includes(v)), [voices, males]);
  const auto = pickKyleVoice(voices);
  const chosen = pickKyleVoice(voices, settings.voiceURI);
  const filipino = pickFilipinoVoice(voices);
  const localOnly = settings.aiMode === 'local-only';
  const cloudInfo = cloud && cloud !== 'checking' ? cloud : null;
  const cloudVoice = cloudInfo?.configured ? cloudInfo.voices?.[0] : undefined;
  const cloudUsable = !!cloudVoice && !localOnly && online;
  const savedMissing = !!settings.voiceURI && voices.length > 0 && !voices.some((v) => v.voiceURI === settings.voiceURI);

  function preview(kind: 'device' | 'cloud', voice?: SpeechSynthesisVoice) {
    setPreviewing({ kind, name: kind === 'cloud' ? `${cloudVoice?.voice ?? 'cloud'} (cloud)` : voice?.name ?? 'device voice' });
    kyleSpeech.load(previewText(profile.nickname), {
      sourceId: PREVIEW_ID, intent: 'greeting', autoplay: true, measurePitch: kind === 'cloud', preview: { engine: kind, voice },
    });
  }

  const measured = snap.sourceId === PREVIEW_ID ? snap.measuredPitchHz : null;
  const previewDone = snap.sourceId === PREVIEW_ID && (snap.state === 'idle' || snap.state === 'stopped') && snap.loadId > 0;

  const voiceRow = (v: SpeechSynthesisVoice) => {
    const info = describeVoice(v);
    const selected = settings.voiceURI === v.voiceURI;
    return (
      <div key={v.voiceURI} className={cx('flex items-center gap-2 rounded-xl border px-2.5 py-2', selected ? 'border-[var(--accent)] bg-accent-soft' : 'border-line')}>
        <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
          <input type="radio" name="himmel-voice" className="mt-1 accent-[var(--accent)]" checked={selected} onChange={() => void updateSettings({ voiceURI: v.voiceURI })} />
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">{info.person ?? v.name}{info.natural && <span className="ml-1.5 chip chip-muted !py-0 text-[0.65rem]">Natural</span>}</span>
            <span className="block truncate text-xs text-muted">{languageLabel(v.lang)} · {v.localService ? 'works offline' : 'needs internet'} · {listedGenderText(info)}</span>
          </span>
        </label>
        <button className="btn btn-ghost btn-sm shrink-0" onClick={() => preview('device', v)} aria-label={`Preview ${v.name}`} data-testid="voice-preview"><PlayCircle size={16} /> <span className="hidden sm:inline">Preview</span></button>
      </div>
    );
  };

  return (
    <Section id="voice" icon={<Volume2 size={18} />} title="HIMMEL's voice"
      description="HIMMEL speaks with a male voice. Device voices differ on every phone and computer and have no gender label, so the voices below are described by what their makers list. Preview them to hear how they sound on this device.">
      <div className="flex flex-col gap-4" data-testid="voice-settings">
        <div>
          <Toggle checked={settings.voiceEnabled} onChange={(v) => updateSettings({ voiceEnabled: v })} label="HIMMEL speaks aloud" description="Off = muted: subtitles only, and his mouth stays still." />
          <Toggle checked={!!settings.kyleAutoSpeak} onChange={(v) => updateSettings({ kyleAutoSpeak: v })} label="Read chat replies aloud automatically" />
        </div>

        <fieldset>
          <legend className="label">Voice source</legend>
          <div className="flex flex-wrap gap-2" role="radiogroup">
            <button role="radio" aria-checked={(settings.voiceSource ?? 'device') === 'device'} className={cx('btn btn-sm', (settings.voiceSource ?? 'device') === 'device' && 'btn-primary')} onClick={() => updateSettings({ voiceSource: 'device' })}>Device voice</button>
            <button role="radio" aria-checked={settings.voiceSource === 'cloud'} disabled={!cloudUsable} className={cx('btn btn-sm', settings.voiceSource === 'cloud' && 'btn-primary')} onClick={() => updateSettings({ voiceSource: 'cloud' })}>Cloud voice</button>
          </div>
          <p className="mt-1 text-xs text-muted" data-testid="cloud-voice-note">
            {localOnly ? 'Local AI Only mode is on, so the cloud voice is never used.'
              : cloud === 'checking' ? 'Checking whether this site has a cloud voice…'
              : cloudVoice ? 'Cloud voice: each sentence is sent to this site’s server to be voiced, the same male voice on every device. If it fails, HIMMEL switches to the device voice.'
              : 'No cloud voice is configured on this site’s server (or you are offline), so the device voice is used.'}
          </p>
          {cloudInfo?.issues?.map((i) => <p key={i.provider} className="mt-1 text-xs text-warning">{i.message}</p>)}
        </fieldset>

        {cloudVoice && (
          <div className="glass-soft flex flex-wrap items-center gap-2 p-3" data-testid="cloud-voice-card">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">Cloud voice: {cloudVoice.voice}</div>
              <div className="text-xs text-muted">{cloudVoice.model} · {cloudVoice.listedGender === 'male' ? 'listed as male by the provider' : 'gender not listed by the provider — preview to check'}</div>
            </div>
            <button className="btn btn-sm" disabled={!cloudUsable} onClick={() => preview('cloud')} data-testid="cloud-voice-preview"><PlayCircle size={16} /> Preview</button>
          </div>
        )}

        {!supported ? (
          <p className="text-sm text-muted">This browser has no built-in speech engine. HIMMEL shows subtitles instead{cloudUsable ? ', unless the cloud voice is selected' : ''}.</p>
        ) : (
          <div>
            <div className="label">Device voice</div>
            {voices.length > 0 && males.length === 0 && (
              <div className="mb-2 flex gap-2 rounded-xl border border-[var(--warning)] p-2.5 text-xs" data-testid="no-male-voice" role="note">
                <AlertTriangle size={16} className="shrink-0 text-warning" />
                <div>
                  <p className="font-semibold">No voice on this device is listed as male by its maker.</p>
                  <p className="mt-0.5 text-muted">HIMMEL uses {auto ? `“${auto.name}”, whose gender is not listed —` : 'the device’s default voice —'} preview it below. {platformTip()}{cloudUsable ? ' The cloud voice above is the same male voice on every device.' : ''}</p>
                </div>
              </div>
            )}
            {savedMissing && <p className="mb-2 text-xs text-warning">The voice you chose isn’t on this device (voices differ between devices), so HIMMEL uses {auto ? `“${auto.name}”` : 'the default voice'} here.</p>}
            <div className="flex max-h-80 flex-col gap-1.5 overflow-y-auto pr-1" role="radiogroup" aria-label="HIMMEL's device voice" data-testid="voice-list">
              <div className={cx('flex items-center gap-2 rounded-xl border px-2.5 py-2', !settings.voiceURI ? 'border-[var(--accent)] bg-accent-soft' : 'border-line')}>
                <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
                  <input type="radio" name="himmel-voice" className="mt-1 accent-[var(--accent)]" checked={!settings.voiceURI} onChange={() => void updateSettings({ voiceURI: undefined })} />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">Automatic</span>
                    <span className="block truncate text-xs text-muted" data-testid="voice-auto">{auto ? `Best voice listed as male: ${describeVoice(auto).person ?? auto.name} · ${languageLabel(auto.lang)}` : 'The device’s default voice'}</span>
                  </span>
                </label>
                <button className="btn btn-ghost btn-sm shrink-0" onClick={() => preview('device', auto)} aria-label="Preview the automatic voice"><PlayCircle size={16} /> <span className="hidden sm:inline">Preview</span></button>
              </div>
              {males.map(voiceRow)}
              {showAll && others.map(voiceRow)}
            </div>
            {others.length > 0 && (
              <label className="mt-2 flex items-center gap-2 text-xs text-muted">
                <input type="checkbox" className="accent-[var(--accent)]" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
                Also show voices not listed as male ({others.length})
              </label>
            )}
            <div className="mt-2">
              <Toggle checked={settings.voiceFilipino !== false} onChange={(v) => updateSettings({ voiceFilipino: v })}
                label="Filipino sentences use a Filipino voice"
                description={filipino ? `Uses ${describeVoice(filipino).person ?? filipino.name} (Filipino, listed as male by ${describeVoice(filipino).vendor}) for sentences in Filipino.` : 'This device has no Filipino voice listed as male, so Filipino sentences use the main voice (common Filipino words such as “mga” and “ng” are still read correctly).'} />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label><span className="label">Speed {settings.voiceRate.toFixed(2)}×</span>
            <input type="range" className="w-full accent-[var(--accent)]" min={0.7} max={1.5} step={0.05} value={settings.voiceRate}
              onChange={(e) => { const r = Number(e.target.value); kyleSpeech.setRate(r); void updateSettings({ voiceRate: r }); }} aria-label="Speech speed" /></label>
          <label><span className="label">Pitch {clampPitch(settings.voicePitch).toFixed(2)} <span className="font-normal text-faint">(1.00 = the voice’s own)</span></span>
            <input type="range" className="w-full accent-[var(--accent)]" min={PITCH_MIN} max={PITCH_MAX} step={0.01} value={clampPitch(settings.voicePitch)}
              onChange={(e) => void updateSettings({ voicePitch: Number(e.target.value) })} aria-label="Voice pitch" /></label>
          <label><span className="label">Volume {Math.round((settings.voiceVolume ?? 1) * 100)}%</span>
            <input type="range" className="w-full accent-[var(--accent)]" min={0} max={1} step={0.05} value={settings.voiceVolume ?? 1}
              onChange={(e) => { const v = Number(e.target.value); kyleSpeech.setVolume(v); void updateSettings({ voiceVolume: v }); }} aria-label="Voice volume" data-testid="voice-volume" /></label>
        </div>
        <p className="-mt-2 text-xs text-faint">Pitch only works with device voices; some voices ignore it. HIMMEL’s pitch stays between medium and medium-low.</p>

        {snap.sourceId === PREVIEW_ID && (
          <div className="flex flex-col gap-1.5" data-testid="voice-preview-status">
            <div className="text-xs text-muted">Previewing: <span className="font-semibold text-ink">{previewing?.name}</span>{snap.voiceName && snap.engine === 'device' && previewing?.kind === 'device' && snap.voiceName !== previewing.name ? ` (the device played “${snap.voiceName}”)` : ''}</div>
            <KyleSpeechStatus snap={snap} />
            <KyleVoiceControls snap={snap} size="sm" />
            {previewing?.kind === 'cloud' && previewDone && (
              <p className="text-xs" data-testid="voice-measured-pitch" data-hz={measured ?? ''}>
                {measured
                  ? <>Measured from the audio just played: <span className="font-semibold">{Math.round(measured)} Hz</span> — {describePitch(measured).text} (adult men typically speak at about 85–180 Hz, adult women at about 165–255 Hz).</>
                  : 'The pitch could not be measured on this device. Listen to the preview to check the voice.'}
              </p>
            )}
            {previewing?.kind === 'device' && (
              <p className="text-xs text-faint">Device voices play outside the page, so the app can’t measure them — trust your ears.</p>
            )}
          </div>
        )}
        {chosen && snap.sourceId !== PREVIEW_ID && <p className="text-xs text-faint" data-testid="voice-current">HIMMEL’s voice on this device: {chosen.name}</p>}
      </div>
    </Section>
  );
}
