/**
 * The HIMMEL area: avatar, speech status, animated subtitles and voice controls, all reading the
 * one shared speech controller. Used large (intro, chat) and compact (results, help, guidance).
 */
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Captions, CaptionsOff, Maximize2, Minimize2, Pause, Play, RotateCcw, Square, Volume2, VolumeX } from 'lucide-react';
import { useApp } from '@/state/AppState';
import { cx } from '@/lib/utils';
import { EXPRESSION_LABEL, type Expression } from '@/kyle/expressions';
import { LIP_SYNC_LABEL } from '@/kyle/visemes';
import { kyleSpeech, SPEECH_STATE_LABEL, type SpeechSnapshot } from '@/kyle/speech/controller';
import { useKyleSpeech } from '@/kyle/speech/useKyleSpeech';
import { HimmelAvatar3D, type AvatarStatus } from '@/kyle/avatar/HimmelAvatar3D';

const RATES = [0.75, 0.9, 1, 1.15, 1.3, 1.5];
const SUBS_KEY = 'aflr-kyle-subtitles';

function readSubs() {
  try { return localStorage.getItem(SUBS_KEY) !== '0'; } catch { return true; }
}

let subsOn: boolean | null = null;
const subsListeners = new Set<() => void>();
const setSubsOn = (v: boolean) => {
  subsOn = v;
  try { localStorage.setItem(SUBS_KEY, v ? '1' : '0'); } catch { /* ignore */ }
  subsListeners.forEach((f) => f());
};

/** Subtitles on or off, shared by every panel on the page (the switch and the text can be in different places). */
export function useSubtitlesPref(): [boolean, (v: boolean) => void] {
  const on = useSyncExternalStore(
    (f) => { subsListeners.add(f); return () => { subsListeners.delete(f); }; },
    () => (subsOn ??= readSubs()),
  );
  return [on, setSubsOn];
}

/**
 * Splits displayed text around the word being spoken. Offsets come from the spoken form, which
 * only ever has characters removed (emoji, a leading dash), so the word is found at or after
 * the same offset in the displayed text.
 */
export function splitByWord(text: string, spoken: string, w: { start: number; end: number }): [string, string, string] | null {
  const word = spoken.slice(w.start, w.end);
  if (!word.trim()) return null;
  const at = text.indexOf(word, Math.max(0, w.start));
  if (at < 0) return null;
  return [text.slice(0, at), word, text.slice(at + word.length)];
}

const isActive = (s: SpeechSnapshot['state']) => s === 'speaking' || s === 'preparing' || s === 'resuming';

/* ------------------------------ Subtitles ------------------------------ */

export function KyleSubtitles({ snap, className, lines = 2 }: { snap: SpeechSnapshot; className?: string; lines?: 1 | 2 | 3 }) {
  const seg = snap.segments[snap.index];
  const show = !!seg && snap.state !== 'idle' && snap.state !== 'stopped';
  const text = seg?.spoken ?? '';
  const w = snap.word;
  return (
    <div className={cx('relative min-h-[1.5em] text-[0.95rem] leading-snug', className)} aria-live="off" data-testid="kyle-subtitles">
      <AnimatePresence mode="wait" initial={false}>
        {show && (
          <motion.p
            key={`${snap.loadId}:${snap.index}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22 }}
            className={cx(lines === 1 ? 'line-clamp-1' : lines === 2 ? 'line-clamp-2' : 'line-clamp-3')}
          >
            {w && w.end <= text.length ? (
              <>
                {text.slice(0, w.start)}
                <mark className="rounded bg-accent-soft px-0.5 text-ink" data-testid="kyle-subtitle-word">{text.slice(w.start, w.end)}</mark>
                {text.slice(w.end)}
              </>
            ) : text}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ---------------------------- Voice controls ---------------------------- */

export function KyleVoiceControls({ snap, subtitles, onSubtitles, size = 'md', className, minimal = false, withReplay = !minimal }: {
  snap: SpeechSnapshot; subtitles?: boolean; onSubtitles?: (v: boolean) => void; size?: 'sm' | 'md'; className?: string;
  /** Play/pause, stop and mute only (speed and volume stay in Settings and the large panel). */
  minimal?: boolean;
  /** Keep the replay button in the minimal set. */
  withReplay?: boolean;
}) {
  const { settings, updateSettings } = useApp();
  const has = snap.segments.length > 0;
  const btn = cx('btn btn-ghost btn-icon', size === 'sm' && 'btn-sm');
  const icon = size === 'sm' ? 15 : 17;
  const muted = !settings.voiceEnabled;
  return (
    <div className={cx('flex flex-wrap items-center gap-1', className)} role="group" aria-label="HIMMEL voice controls">
      {isActive(snap.state) ? (
        <button className={btn} onClick={() => kyleSpeech.pause()} aria-label="Pause HIMMEL" title="Pause" data-testid="kyle-pause"><Pause size={icon} /></button>
      ) : snap.state === 'paused' ? (
        <button className={btn} onClick={() => kyleSpeech.resume()} aria-label="Resume HIMMEL" title="Resume" data-testid="kyle-resume"><Play size={icon} /></button>
      ) : (
        <button className={btn} onClick={() => kyleSpeech.play(0)} disabled={!has} aria-label="Play" title="Play" data-testid="kyle-play"><Play size={icon} /></button>
      )}
      {withReplay && <button className={btn} onClick={() => kyleSpeech.replay()} disabled={!has} aria-label="Replay from the start" title="Replay" data-testid="kyle-replay"><RotateCcw size={icon} /></button>}
      {(!minimal || isActive(snap.state) || snap.state === 'paused') && (
        <button className={btn} onClick={() => kyleSpeech.stop()} disabled={!(isActive(snap.state) || snap.state === 'paused')} aria-label="Stop" title="Stop" data-testid="kyle-stop"><Square size={icon - 3} /></button>
      )}
      <button className={btn} onClick={() => void updateSettings({ voiceEnabled: muted })} aria-pressed={muted}
        aria-label={muted ? 'Unmute HIMMEL’s voice' : 'Mute HIMMEL’s voice (subtitles only)'} title={muted ? 'Voice off' : 'Voice on'} data-testid="kyle-mute">
        {muted ? <VolumeX size={icon} /> : <Volume2 size={icon} />}
      </button>
      {onSubtitles && !minimal && (
        <button className={btn} onClick={() => onSubtitles(!subtitles)} aria-pressed={!!subtitles} aria-label={subtitles ? 'Hide subtitles' : 'Show subtitles'} title="Subtitles">
          {subtitles ? <Captions size={icon} /> : <CaptionsOff size={icon} />}
        </button>
      )}
      {!minimal && <>
      <label className="flex items-center gap-1 text-xs text-muted" title="Volume">
        <span className="sr-only">Volume</span>
        <input type="range" min={0} max={1} step={0.05} value={settings.voiceVolume ?? 1} aria-label="HIMMEL’s volume" data-testid="kyle-volume"
          className={cx('accent-[var(--accent)]', size === 'sm' ? 'w-14' : 'w-20')}
          onChange={(e) => { const v = Number(e.target.value); kyleSpeech.setVolume(v); void updateSettings({ voiceVolume: v }); }} />
      </label>
      <label className="flex items-center text-xs text-muted">
        <span className="sr-only">Speech speed</span>
        <select className={cx('select !w-auto !py-0.5 text-xs', size === 'sm' ? '!min-h-8' : '!min-h-9')} value={settings.voiceRate || 1} aria-label="Speech speed"
          onChange={(e) => { const r = Number(e.target.value); kyleSpeech.setRate(r); void updateSettings({ voiceRate: r }); }}>
          {RATES.map((r) => <option key={r} value={r}>{r}×</option>)}
        </select>
      </label>
      </>}
    </div>
  );
}

/* ------------------------------ Status line ------------------------------ */

export function KyleSpeechStatus({ snap, avatar, className, compact = false, stateOnly = false }: {
  snap: SpeechSnapshot; avatar?: AvatarStatus | null; className?: string; compact?: boolean;
  /** Only the state chip (and any error or notice): for one slim row next to a subtitle line. */
  stateOnly?: boolean;
}) {
  const speakingish = isActive(snap.state) || snap.state === 'paused';
  const stateLabel = snap.state === 'speaking' && snap.engine === 'text' ? (stateOnly ? 'Voice off' : 'Subtitles only (voice off)') : SPEECH_STATE_LABEL[snap.state];
  const lip = speakingish && snap.lipSync !== 'none' ? LIP_SYNC_LABEL[snap.lipSync] : null;
  return (
    <div className={cx('flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs', className)}>
      <span className={cx('chip', snap.state === 'speaking' ? 'chip-success' : snap.state === 'error' ? 'chip-danger' : 'chip-muted')} data-testid="kyle-speech-state" data-state={snap.state} title={lip ?? undefined}>
        <span className={cx('inline-block h-1.5 w-1.5 rounded-full', snap.state === 'speaking' ? 'animate-pulse bg-current' : 'bg-current opacity-60')} aria-hidden />
        {stateLabel}
      </span>
      {speakingish && !stateOnly && <span className="text-faint">{EXPRESSION_LABEL[snap.expression]}</span>}
      {lip && (compact || stateOnly ? <span className="sr-only" data-testid="kyle-lipsync">{lip}</span> : <span className="text-faint" data-testid="kyle-lipsync">{lip}</span>)}
      {!stateOnly && avatar?.mode === '2d' && avatar.code !== 'off' && <span className="text-faint">2D portrait: {avatar.reason}</span>}
      {snap.error && <span className="text-danger" role="alert">{snap.error}</span>}
      {snap.notice && <span className="text-warning">{snap.notice}</span>}
    </div>
  );
}

/* --------------------------------- Panel --------------------------------- */

export interface KylePanelProps {
  /** large: avatar above the controls (side column); compact/dense: one row; stage: HIMMEL's
   *  presentation view in the chat (avatar beside the controls, or above them in a side column). */
  variant?: 'large' | 'compact' | 'stage';
  /** Resting expression while HIMMEL is silent. */
  expression?: Expression;
  title?: ReactNode;
  minimizable?: boolean;
  className?: string;
  /** Text shown when nothing has been spoken yet. */
  hint?: ReactNode;
  debugId?: string;
  /** Compact variant as a single slim row (phones): smaller avatar, one subtitle line, essential controls. */
  dense?: boolean;
  /** Stage variant on phones: one short status line and one row of buttons, the rest for the subtitles.
   *  Volume, speed and the subtitles switch are then in the chat settings. */
  tight?: boolean;
  /** Extra buttons in the panel's title row (stage variant), e.g. a close button. */
  actions?: ReactNode;
}

export function KylePanel({ variant = 'compact', expression, title, minimizable = false, className, hint, debugId, dense = false, tight = false, actions }: KylePanelProps) {
  const snap = useKyleSpeech();
  const { settings, updateSettings } = useApp();
  const [subs, setSubs] = useSubtitlesPref();
  const [avatar, setAvatar] = useState<AvatarStatus | null>(null);
  const minimized = minimizable && !!settings.kylePanelMinimized;
  const toggleMin = minimizable && (
    <button className="btn btn-ghost btn-icon btn-sm" onClick={() => void updateSettings({ kylePanelMinimized: !minimized })}
      aria-expanded={!minimized} aria-label={minimized ? 'Expand HIMMEL panel' : 'Minimize HIMMEL panel'} title={minimized ? 'Expand' : 'Minimize'} data-testid="kyle-panel-toggle">
      {minimized ? <Maximize2 size={15} /> : <Minimize2 size={15} />}
    </button>
  );
  const nothingYet = snap.segments.length === 0 || snap.state === 'idle' && snap.index === 0 && !snap.word && snap.loadId === 0;

  if (dense && variant === 'compact') {
    const talking = isActive(snap.state) || snap.state === 'paused';
    return (
      <section className={cx('glass-soft flex items-center gap-2.5 px-2.5 py-1.5', className)} aria-label="HIMMEL" data-testid="kyle-panel" data-variant="dense">
        <HimmelAvatar3D size={minimized ? 34 : 44} framing="portrait" bindSpeech expression={expression} onStatus={setAvatar} debugId={debugId} />
        <div className="min-w-0 flex-1">
          {/* Idle: just a short hint. Speaking: state and the current subtitle line. */}
          {talking || snap.state === 'error' ? <KyleSpeechStatus snap={snap} avatar={avatar} className="min-w-0 flex-nowrap overflow-hidden" compact /> : (
            <div className="truncate text-xs text-muted">{minimized ? 'HIMMEL' : (hint ?? 'HIMMEL')}</div>
          )}
          {!minimized && talking && subs && <KyleSubtitles snap={snap} lines={1} className="mt-0.5 !text-[0.82rem]" />}
        </div>
        {!minimized && <KyleVoiceControls snap={snap} size="sm" minimal className="shrink-0 flex-nowrap !gap-0" />}
        {toggleMin}
      </section>
    );
  }

  if (variant === 'stage') {
    return (
      <section className={cx('chat-stage', className)} aria-label="HIMMEL" data-testid="kyle-panel" data-variant="stage">
        <div className="chat-stage__avatar">
          <HimmelAvatar3D size="fill" round={false} framing="upper" bindSpeech expression={expression} allowConsentPrompt onStatus={setAvatar} debugId={debugId} />
        </div>
        <div className="chat-stage__side">
          <div className="flex shrink-0 items-start justify-between gap-2">
            <KyleSpeechStatus snap={snap} avatar={avatar} stateOnly={tight} className={tight ? 'min-h-9 flex-1' : undefined} />
            {actions}
          </div>
          {nothingYet && hint ? <div className="chat-stage__text text-xs text-muted"><p>{hint}</p></div>
            : subs && <KyleSubtitles snap={snap} lines={3} className="chat-stage__text" />}
          <KyleVoiceControls snap={snap} subtitles={subs} onSubtitles={setSubs} size="sm" minimal={tight} withReplay
            className={cx('mt-auto shrink-0', tight && 'chat-stage__row')} />
        </div>
      </section>
    );
  }

  if (minimized || variant === 'compact') {
    return (
      <section className={cx('glass-soft flex items-center gap-3 p-2.5', className)} aria-label="HIMMEL" data-testid="kyle-panel" data-variant="compact">
        <HimmelAvatar3D size={minimized ? 44 : 72} framing="portrait" bindSpeech expression={expression} onStatus={setAvatar} debugId={debugId} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            {title && <div className="truncate text-sm font-semibold">{title}</div>}
            <KyleSpeechStatus snap={snap} avatar={avatar} className="min-w-0" compact />
          </div>
          {!minimized && subs && <KyleSubtitles snap={snap} lines={2} className="mt-1" />}
          {!minimized && nothingYet && hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
          {!minimized && <KyleVoiceControls snap={snap} size="sm" className="mt-1" />}
        </div>
        {toggleMin}
      </section>
    );
  }

  return (
    <section className={cx('glass-soft flex flex-col gap-3 p-3', className)} aria-label="HIMMEL" data-testid="kyle-panel" data-variant="large">
      <div className="flex items-center justify-between gap-2">
        {title ? <div className="truncate text-sm font-semibold">{title}</div> : <span />}
        {toggleMin}
      </div>
      <div className="relative mx-auto aspect-[4/5] w-full max-w-[18rem] overflow-hidden rounded-2xl bg-[radial-gradient(circle_at_50%_35%,var(--accent-soft),transparent_70%)]">
        <HimmelAvatar3D size="fill" round={false} framing="upper" bindSpeech expression={expression} allowConsentPrompt onStatus={setAvatar} debugId={debugId} />
      </div>
      <KyleSpeechStatus snap={snap} avatar={avatar} />
      {subs && <KyleSubtitles snap={snap} lines={3} className="min-h-[4.5em]" />}
      {nothingYet && hint && <div className="text-xs text-muted">{hint}</div>}
      <KyleVoiceControls snap={snap} subtitles={subs} onSubtitles={setSubs} />
    </section>
  );
}
