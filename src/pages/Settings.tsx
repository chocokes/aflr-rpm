import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, Bot, Box, Database, HardDrive, Monitor, Moon, Palette, PlayCircle, Route as RouteIcon, Sun, Trash2, User, Volume2 } from 'lucide-react';
import { db } from '@/db/db';
import { dashboardHeadline } from '@/db/defaults';
import { getRouter } from '@/ai/router';
import { TUTOR_MODE_LABEL, useKyleStatus } from '@/ai/status';
import { Card, Dialog, PageHeader, ProgressBar, Toggle, useConfirm, useToast } from '@/components/ui';
import { ModelManager } from '@/components/settings/ModelManager';
import { BackupPanel } from '@/components/settings/BackupPanel';
import { replayIntro, replayTour } from '@/components/onboarding/Onboarding';
import { eraseEverything } from '@/lib/backup';
import { getStorageInfo, requestPersistentStorage, type StorageInfo } from '@/lib/storage';
import { loadVoices, pickKyleVoice, scoreVoice, speechSupported } from '@/lib/voice';
import { kyleSpeech } from '@/kyle/speech/controller';
import { useKyleSpeech } from '@/kyle/speech/useKyleSpeech';
import { KyleSpeechStatus } from '@/kyle/KylePanel';
import { KyleAvatar3D, type AvatarStatus } from '@/kyle/avatar/KyleAvatar3D';
import { fetchAvatarManifest, isApproved, type AvatarManifest } from '@/kyle/avatar/manifest';
import { formatMB } from '@/kyle/avatar/capabilities';
import { cx, formatBytes } from '@/lib/utils';
import { useApp } from '@/state/AppState';
import type { ReactNode } from 'react';
import type { ThemePref, TutorLanguage } from '@/types';

function Section({ id, icon, title, children, description }: { id?: string; icon: ReactNode; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <Card className="scroll-mt-24" {...(id ? { id } : {})}>
      <h2 className="section-title flex items-center gap-2"><span className="text-accent">{icon}</span>{title}</h2>
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      <div className="mt-3">{children}</div>
    </Card>
  );
}

export default function SettingsPage() {
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    return () => clearTimeout(t);
  }, [hash]);
  return (
    <>
      <PageHeader eyebrow="Make it yours" title="Profile & Settings" />
      <div className="flex flex-col gap-4">
        <ProfileSection />
        <AppearanceSection />
        <StudySection />
        <VoiceSection />
        <AvatarSection />
        <AiSection />
        <StorageSection />
        <Section id="backup" icon={<Database size={18} />} title="Backup & restore"><BackupPanel /></Section>
        <DangerSection />
      </div>
    </>
  );
}

/* ---------------- Profile ---------------- */
function ProfileSection() {
  const { profile, updateProfile } = useApp();
  const [form, setForm] = useState(profile);
  const toast = useToast();
  useEffect(() => setForm(profile), [profile]);
  const dirty = form.fullName !== profile.fullName || form.nickname !== profile.nickname || form.school !== profile.school || form.examDate !== profile.examDate;
  return (
    <Section id="profile" icon={<User size={18} />} title="Examinee profile" description="Anyone preparing for the exam can use AFLR RPm — just change the name. The profile stays on this device.">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label><span className="label">Full name</span><input className="input" value={form.fullName} maxLength={80} onChange={(e) => setForm({ ...form, fullName: e.target.value })} autoComplete="name" /></label>
        <label><span className="label">What HIMMEL calls you</span><input className="input" value={form.nickname} maxLength={30} onChange={(e) => setForm({ ...form, nickname: e.target.value })} /></label>
        <label><span className="label">School (optional)</span><input className="input" value={form.school ?? ''} maxLength={120} onChange={(e) => setForm({ ...form, school: e.target.value || undefined })} /></label>
        <label><span className="label">Board exam date (optional)</span><input className="input" type="date" value={form.examDate ?? ''} onChange={(e) => setForm({ ...form, examDate: e.target.value || undefined })} /></label>
      </div>
      <p className="mt-3 text-xs text-muted">Dashboard headline: <b className="text-gradient">{dashboardHeadline(form.fullName)}</b></p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={!dirty || !form.fullName.trim()} onClick={async () => { await updateProfile({ fullName: form.fullName.trim(), nickname: form.nickname.trim() || form.fullName.trim().split(' ')[0], school: form.school?.trim() || undefined, examDate: form.examDate }); toast('Profile saved.', 'success'); }}>Save profile</button>
        <button className="btn" onClick={replayIntro}><PlayCircle size={16} /> Replay HIMMEL’s introduction</button>
        <button className="btn" onClick={replayTour}><RouteIcon size={16} /> Replay walkthrough</button>
      </div>
    </Section>
  );
}

/* ---------------- Appearance ---------------- */
function AppearanceSection() {
  const { settings, updateSettings } = useApp();
  const opts: { id: ThemePref; label: string; icon: ReactNode }[] = [
    { id: 'light', label: 'Light', icon: <Sun size={16} /> }, { id: 'dark', label: 'Dark', icon: <Moon size={16} /> }, { id: 'system', label: 'System default', icon: <Monitor size={16} /> },
  ];
  return (
    <Section icon={<Palette size={18} />} title="Appearance">
      <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2">
        {opts.map((o) => (
          <button key={o.id} role="radio" aria-checked={settings.theme === o.id} onClick={() => updateSettings({ theme: o.id })}
            className={cx('btn justify-center', settings.theme === o.id && 'btn-primary')}>{o.icon}<span className="truncate">{o.label}</span></button>
        ))}
      </div>
      <Toggle checked={settings.reduceMotion} onChange={(v) => updateSettings({ reduceMotion: v })} label="Reduce motion" description="Turns off animations. Your device's reduced-motion setting is also respected." />
    </Section>
  );
}

/* ---------------- Study ---------------- */
function StudySection() {
  const { settings, updateSettings } = useApp();
  return (
    <Section icon={<RouteIcon size={18} />} title="Study preferences">
      <Toggle checked={settings.shuffleChoices} onChange={(v) => updateSettings({ shuffleChoices: v })} label="Shuffle answer choices" description="Prevents memorising answer positions." />
      <Toggle checked={settings.includeUnreviewedImports} onChange={(v) => updateSettings({ includeUnreviewedImports: v })} label="Use my unreviewed imported questions in exams" description="Imported questions whose answers you haven't checked are labelled “Review required”. Off by default because their keys may contain errors." />
      <div className="mt-2 grid grid-cols-3 gap-2">
        <label><span className="label">Daily minutes</span><input className="input" type="number" min={5} max={720} value={settings.dailyGoalMinutes} onChange={(e) => updateSettings({ dailyGoalMinutes: Math.max(5, Number(e.target.value) || 5) })} /></label>
        <label><span className="label">Daily questions</span><input className="input" type="number" min={5} max={500} value={settings.dailyGoalQuestions} onChange={(e) => updateSettings({ dailyGoalQuestions: Math.max(5, Number(e.target.value) || 5) })} /></label>
        <label><span className="label">Backup reminder (days)</span><input className="input" type="number" min={1} max={60} value={settings.backupReminderDays} onChange={(e) => updateSettings({ backupReminderDays: Math.min(60, Math.max(1, Number(e.target.value) || 7)) })} /></label>
      </div>
    </Section>
  );
}

/* ---------------- Voice ---------------- */
function VoiceSection() {
  const { settings, updateSettings, profile, online } = useApp();
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [cloud, setCloud] = useState<'checking' | 'available' | 'unavailable'>('checking');
  const supported = speechSupported();
  const snap = useKyleSpeech();
  useEffect(() => {
    loadVoices().then((v) => setVoices(v.filter((x) => scoreVoice(x) > -100).sort((a, b) => scoreVoice(b) - scoreVoice(a))));
    return () => { if (kyleSpeech.getSnapshot().sourceId === 'settings-test') kyleSpeech.stop(); };
  }, []);
  useEffect(() => {
    if (!online) { setCloud('unavailable'); return; }
    let alive = true;
    fetch('/api/kyle-tts/status').then((r) => (r.ok ? r.json() : null)).then((j: { configured?: boolean } | null) => alive && setCloud(j?.configured ? 'available' : 'unavailable')).catch(() => alive && setCloud('unavailable'));
    return () => { alive = false; };
  }, [online]);
  const auto = pickKyleVoice(voices);
  const localOnly = settings.aiMode === 'local-only';
  function test() {
    kyleSpeech.load(`Hi ${profile.nickname || 'there'}! I'm Himmel, your AI study companion. Ready to review?`, { sourceId: 'settings-test', intent: 'greeting', autoplay: true });
  }
  return (
    <Section id="voice" icon={<Volume2 size={18} />} title="HIMMEL's voice" description="By default HIMMEL uses the voices built into your device (works offline). Voices sound different on each device and some need internet.">
      <div className="flex flex-col gap-3">
        <Toggle checked={settings.voiceEnabled} onChange={(v) => updateSettings({ voiceEnabled: v })} label="HIMMEL speaks aloud" description="When off, HIMMEL shows subtitles only and his mouth stays still." />
        <Toggle checked={!!settings.kyleAutoSpeak} onChange={(v) => updateSettings({ kyleAutoSpeak: v })} label="Read chat replies aloud automatically" />
        <fieldset>
          <legend className="label">Voice source</legend>
          <div className="flex flex-wrap gap-2" role="radiogroup">
            <button role="radio" aria-checked={(settings.voiceSource ?? 'device') === 'device'} className={cx('btn btn-sm', (settings.voiceSource ?? 'device') === 'device' && 'btn-primary')} onClick={() => updateSettings({ voiceSource: 'device' })}>Device voice</button>
            <button role="radio" aria-checked={settings.voiceSource === 'cloud'} disabled={cloud !== 'available' || localOnly} className={cx('btn btn-sm', settings.voiceSource === 'cloud' && 'btn-primary')} onClick={() => updateSettings({ voiceSource: 'cloud' })}>Cloud voice</button>
          </div>
          <p className="mt-1 text-xs text-muted">
            {localOnly ? 'Local AI Only mode is on, so the cloud voice is never used.'
              : cloud === 'checking' ? 'Checking whether this site has a cloud voice…'
              : cloud === 'available' ? 'Cloud voice: sentences are sent to the site’s server to be voiced. If it fails, HIMMEL switches to the device voice.'
              : 'No cloud voice is configured on this site’s server (or you are offline), so the device voice is used.'}
          </p>
        </fieldset>
        {!supported ? <p className="text-sm text-muted">This browser has no built-in speech engine. HIMMEL shows subtitles instead{cloud === 'available' && !localOnly ? ' unless the cloud voice is selected' : ''}.</p> : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="sm:col-span-3"><span className="label">Device voice</span>
              <select className="select" value={settings.voiceURI ?? ''} onChange={(e) => updateSettings({ voiceURI: e.target.value || undefined })}>
                <option value="">Automatic{auto ? ` (${auto.name})` : ''}</option>
                {voices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name} · {v.lang}{v.localService ? '' : ' · online'}</option>)}
              </select></label>
            <label><span className="label">Speed {settings.voiceRate.toFixed(2)}×</span><input type="range" className="w-full accent-[var(--accent)]" min={0.7} max={1.5} step={0.05} value={settings.voiceRate} onChange={(e) => updateSettings({ voiceRate: Number(e.target.value) })} /></label>
            <label><span className="label">Pitch {settings.voicePitch.toFixed(2)}</span><input type="range" className="w-full accent-[var(--accent)]" min={0.8} max={1.4} step={0.02} value={settings.voicePitch} onChange={(e) => updateSettings({ voicePitch: Number(e.target.value) })} /></label>
            <div className="flex items-end"><button className="btn w-full" onClick={test} data-testid="settings-test-voice"><Volume2 size={16} /> Test voice</button></div>
          </div>
        )}
        {snap.sourceId === 'settings-test' && <KyleSpeechStatus snap={snap} />}
      </div>
    </Section>
  );
}

/* ---------------- 3D avatar ---------------- */
function AvatarSection() {
  const { settings, updateSettings } = useApp();
  const [manifest, setManifest] = useState<AvatarManifest | null | undefined>(undefined);
  const [status, setStatus] = useState<AvatarStatus | null>(null);
  useEffect(() => { void fetchAvatarManifest().then(setManifest); }, []);
  const approved = isApproved(manifest ?? null);
  return (
    <Section id="avatar" icon={<Box size={18} />} title="HIMMEL in 3D" description="HIMMEL's animated 3D avatar moves his mouth only while he is actually speaking. Turn it off to save battery; the 2D portrait is used instead.">
      <div className="flex flex-col gap-4 sm:flex-row">
        <div className="flex shrink-0 flex-col items-center gap-2">
          <KyleAvatar3D size={132} bindSpeech allowConsentPrompt onStatus={setStatus} debugId="settings" />
          <span className="text-xs text-muted" data-testid="avatar-mode">
            {status?.mode === '3d' ? `3D · ${status.tier === 'high' ? 'high' : 'battery-saver'} quality` : status?.mode === 'loading' ? 'Loading 3D…' : status?.mode === 'consent' ? 'Waiting for your OK to download' : status?.mode === '2d' ? '2D portrait' : ''}
          </span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <Toggle checked={settings.avatar3d !== false} onChange={(v) => updateSettings({ avatar3d: v })} label="Show HIMMEL in 3D" description="Needs WebGL. Never shown during exams." />
          <label><span className="label">Quality</span>
            <select className="select max-w-full sm:max-w-xs" value={settings.avatarQuality ?? 'auto'} onChange={(e) => updateSettings({ avatarQuality: e.target.value as 'auto' | 'low' | 'high' })}>
              <option value="auto">Automatic (adjusts to this device)</option>
              <option value="low">Battery saver (30 fps, lower resolution)</option>
              <option value="high">High (up to 60 fps, sharper)</option>
            </select>
          </label>
          <Toggle checked={!!settings.avatarAllowMetered} onChange={(v) => updateSettings({ avatarAllowMetered: v })}
            label="Allow downloading the 3D model on mobile data"
            description={`Off by default: on mobile data (or when your browser cannot tell), HIMMEL asks first.${manifest ? ` The model is ${formatMB(manifest.bytes)} and is kept for offline use after the first download.` : ''}`} />
          {status?.mode === '2d' && status.code !== 'off' && <p className="text-xs text-warning">{status.reason}</p>}
          <p className="text-xs text-muted">{LIP_SYNC_NOTE}</p>
          {manifest && (
            <details className="text-xs text-muted">
              <summary className="cursor-pointer font-semibold text-accent">About the model</summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                <li>{manifest.name} · {manifest.rig} rig · {manifest.triangles.toLocaleString()} triangles · {manifest.morphTargets.length} face shapes · {manifest.clips.length} body animations</li>
                <li>Status: {approved ? `approved by ${manifest.approval?.by} (${manifest.approval?.date}) — ${manifest.approval?.how}` : 'waiting for the project owner’s approval'}</li>
              </ul>
            </details>
          )}
          {manifest && !approved && (
            <Toggle checked={!!settings.avatarPreviewUnapproved} onChange={(v) => updateSettings({ avatarPreviewUnapproved: v })} label="Preview the unapproved model (owner review)" />
          )}
        </div>
      </div>
    </Section>
  );
}

const LIP_SYNC_NOTE = 'About lip sync: with the device voice, mouth shapes are estimated from each word and timed to the voice’s word events; with the cloud voice, the mouth follows the audio’s loudness. Both are approximations, not phoneme-accurate animation.';

/* ---------------- AI ---------------- */
function AiSection() {
  const { settings, updateSettings, online } = useApp();
  const status = useKyleStatus();
  const [providers, setProviders] = useState<string[] | null>(null);
  const { confirm, confirmNode } = useConfirm();
  const toast = useToast();
  const chatCount = useLiveQuery(() => db.chatMessages.count(), []);
  useEffect(() => { if (online && settings.aiMode !== 'local-only') getRouter().configuredProviders(true).then(setProviders); }, [online, settings.aiMode]);
  return (
    <Section id="kyle-ai" icon={<Bot size={18} />} title="HIMMEL AI">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label><span className="label">HIMMEL's language</span>
          <select className="select" value={settings.language} onChange={(e) => updateSettings({ language: e.target.value as TutorLanguage })}>
            <option value="en">English</option><option value="fil">Filipino</option><option value="taglish">Taglish</option>
          </select></label>
        <div><span className="label">Status</span><div className="glass-soft px-3 py-2.5 text-sm">{TUTOR_MODE_LABEL[status.mode]}{status.model ? ` · ${status.model}` : ''}</div></div>
      </div>
      <Toggle checked={settings.aiMode === 'local-only'} onChange={(v) => updateSettings({ aiMode: v ? 'local-only' : 'auto' })} label="Local AI Only"
        description="HIMMEL never contacts online AI services. Questions and imported text stay on this device. Requires the offline model below." />
      {settings.aiMode !== 'local-only' && (
        <p className="mb-2 text-xs text-muted">
          Online order: Groq → Gemini → other configured provider → offline model. {providers == null ? (online ? 'Checking server…' : 'You are offline.') : providers.length ? `Configured on this server: ${providers.join(', ')}.` : 'No online AI provider is reachable from this site right now; HIMMEL will use the offline model if installed.'}
          {' '}When online, your message and the relevant study passages are sent to the provider to generate an answer. API keys stay on the server.
        </p>
      )}
      <Toggle checked={settings.saveChatHistory} onChange={(v) => updateSettings({ saveChatHistory: v })} label="Save chat history on this device" />
      {!!chatCount && (
        <button className="btn btn-sm mb-2" onClick={async () => {
          if (await confirm({ title: 'Delete all HIMMEL chats?', body: `${chatCount} messages will be deleted from this device.`, danger: true, confirmLabel: 'Delete' })) {
            await db.transaction('rw', db.chats, db.chatMessages, async () => { await db.chats.clear(); await db.chatMessages.clear(); });
            toast('Chat history deleted.', 'success');
          }
        }}><Trash2 size={14} /> Delete chat history ({chatCount})</button>
      )}
      <h3 className="mb-2 mt-4 font-semibold">Offline AI model</h3>
      <ModelManager />
      {confirmNode}
    </Section>
  );
}

/* ---------------- Storage ---------------- */
function StorageSection() {
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const toast = useToast();
  const refresh = () => getStorageInfo().then(setInfo);
  useEffect(() => { void refresh(); }, []);
  return (
    <Section id="storage" icon={<HardDrive size={18} />} title="Storage on this device">
      {!info ? null : !info.supported ? <p className="text-sm text-muted">This browser does not report storage usage.</p> : (
        <>
          <div className="mb-1 flex justify-between text-sm"><span>Used by AFLR RPm</span><span className="text-muted">{formatBytes(info.usage ?? 0)} of {formatBytes(info.quota ?? 0)} available to this site</span></div>
          <ProgressBar value={(info.ratio ?? 0) * 100} label="Storage used" />
          {info.low && <p className="mt-2 flex gap-1.5 text-sm text-warning"><AlertTriangle size={16} className="mt-0.5 shrink-0" /> Storage is running low. Export a backup, then delete unused imports or the offline AI model.</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            {info.persisted ? <span className="chip chip-success">Persistent storage granted</span> : (
              <>
                <span className="chip chip-warning max-w-full !whitespace-normal">Browser may clear data under storage pressure</span>
                <button className="btn btn-sm" onClick={async () => { const ok = await requestPersistentStorage(); toast(ok ? 'Persistent storage granted.' : 'The browser declined. Installing the app to your home screen usually helps.', ok ? 'success' : 'info'); void refresh(); }}>Request persistent storage</button>
              </>
            )}
          </div>
        </>
      )}
      <p className="mt-2 text-xs text-faint">Each device and browser keeps its own separate copy — nothing syncs automatically. Clearing browsing data for this site deletes everything.</p>
    </Section>
  );
}

/* ---------------- Danger zone ---------------- */
function DangerSection() {
  const toast = useToast();
  const { confirm, confirmNode } = useConfirm();
  const [eraseOpen, setEraseOpen] = useState(false);
  const [typed, setTyped] = useState('');
  async function resetProgress() {
    if (!(await confirm({ title: 'Reset study progress?', body: 'Deletes exam history, answer statistics, study log and flashcard schedules. Notes, bookmarks, imports and your profile are kept.', danger: true, confirmLabel: 'Reset progress' }))) return;
    await db.transaction('rw', [db.attempts, db.questionStats, db.studyLog, db.flashcards, db.lessonProgress], async () => {
      await db.attempts.clear(); await db.questionStats.clear(); await db.studyLog.clear(); await db.lessonProgress.clear();
      await db.flashcards.toCollection().modify((c) => { c.ease = 2.5; c.interval = 0; c.reps = 0; c.lapses = 0; c.due = new Date().toISOString(); c.confidence = []; c.lastReviewedAt = undefined; });
    });
    toast('Progress reset.', 'success');
  }
  return (
    <Section icon={<AlertTriangle size={18} />} title="Reset & delete">
      <div className="flex flex-wrap gap-2">
        <button className="btn" onClick={resetProgress}>Reset study progress</button>
        <button className="btn btn-danger" onClick={() => { setTyped(''); setEraseOpen(true); }}><Trash2 size={16} /> Delete all data on this device</button>
      </div>
      <Dialog open={eraseOpen} onClose={() => setEraseOpen(false)} title="Delete everything?"
        footer={<><button className="btn" onClick={() => setEraseOpen(false)}>Cancel</button><button className="btn btn-danger" disabled={typed !== 'DELETE'} onClick={async () => { await eraseEverything(); location.replace('/'); }}>Delete everything</button></>}>
        <p className="text-sm text-muted">This permanently deletes your profile, progress, notes, imports, chats, offline AI models and cached app files from this browser. Export a backup first if you might need it.</p>
        <label className="mt-3 block"><span className="label">Type DELETE to confirm</span><input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></label>
      </Dialog>
      {confirmNode}
    </Section>
  );
}
