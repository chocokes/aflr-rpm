import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { defaultProfile, defaultSettings, mergeSettings } from '@/db/defaults';
import { ensureContent, type ContentStep } from '@/db/content';
import { readLaunchState } from '@/launch/firstLaunch';
import { settleStart, type StartKind } from '@/launch/startKind';
import type { Profile, Settings, ThemePref } from '@/types';

/** Progress of the real start-up work (no timers): `value` runs from 0 to 1. */
export interface BootProgress { label: string; value: number }

// Share of the bar each start-up step occupies. The download step only runs when the study
// materials are new or changed; otherwise the bar goes straight from "checking" to done.
const STEP_RANGE: Record<'open' | ContentStep, [number, number, string]> = {
  open: [0, 0.15, 'Opening your study space…'],
  check: [0.15, 0.25, 'Checking study materials…'],
  download: [0.25, 0.85, 'Downloading study materials…'],
  save: [0.85, 0.98, 'Saving to this device…'],
};
function stepProgress(step: keyof typeof STEP_RANGE, fraction = 0): BootProgress {
  const [from, to, label] = STEP_RANGE[step];
  return { label, value: from + (to - from) * Math.max(0, Math.min(1, fraction)) };
}

interface AppState {
  ready: boolean;
  bootError: string | null;
  /** First launch, a later opening, or a refresh; null until the database has been read. */
  start: StartKind | null;
  bootProgress: BootProgress;
  profile: Profile;
  settings: Settings;
  online: boolean;
  resolvedTheme: 'dark' | 'light';
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  updateProfile: (patch: Partial<Profile>) => Promise<void>;
  retryBoot: () => void;
}

const Ctx = createContext<AppState | null>(null);

/** Settled once per page load: a retry or a remount never turns a refresh into a launch. */
let startOnce: Promise<StartKind> | null = null;

function systemPrefersDark() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

export function applyTheme(pref: ThemePref, reduceMotion = false): 'dark' | 'light' {
  const dark = pref === 'dark' || (pref === 'system' && systemPrefersDark());
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  root.classList.toggle('reduce-motion', reduceMotion);
  root.style.colorScheme = dark ? 'dark' : 'light';
  try {
    localStorage.setItem('aflr-theme', pref);
    localStorage.setItem('aflr-reduce-motion', reduceMotion ? '1' : '0');
  } catch { /* storage may be unavailable in private mode */ }
  return dark ? 'dark' : 'light';
}

/** The look saved by applyTheme, used until the settings have been read, so start-up never flashes another theme. */
function lastLook(): Pick<Settings, 'theme' | 'reduceMotion'> {
  try {
    const t = localStorage.getItem('aflr-theme');
    return { theme: t === 'dark' || t === 'light' ? t : 'system', reduceMotion: localStorage.getItem('aflr-reduce-motion') === '1' };
  } catch { return { theme: 'system', reduceMotion: false }; }
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootProgress, setBootProgress] = useState<BootProgress>(() => stepProgress('open'));
  const [bootKey, setBootKey] = useState(0);
  const [start, setStart] = useState<StartKind | null>(null);
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [systemDark, setSystemDark] = useState(systemPrefersDark());

  const profile = useLiveQuery(() => db.profile.get('me'), [], undefined);
  const settings = useLiveQuery(() => db.settings.get('app'), [], undefined);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setBootError(null);
        setBootProgress(stepProgress('open'));
        await db.open();
        // Before the study materials are installed: that is how an app set up before this
        // record existed is told apart from a brand-new one.
        startOnce ??= readLaunchState().then(settleStart);
        const kind = await startOnce;
        if (!cancelled) setStart(kind);
        await db.transaction('rw', db.profile, db.settings, async () => {
          if (!(await db.profile.get('me'))) await db.profile.put(defaultProfile());
          const s = await db.settings.get('app');
          // Merge so settings added in later versions get defaults.
          await db.settings.put(mergeSettings(s));
        });
        // A refresh does not wait long to hear about new study materials: the next opening gets them.
        await ensureContent((step, fraction) => { if (!cancelled) setBootProgress(stepProgress(step, fraction)); }, kind === 'restore' ? 2000 : undefined);
        if (!cancelled) {
          setBootProgress({ label: 'Ready', value: 1 });
          setReady(true);
        }
      } catch (err) {
        console.error(err);
        if (!cancelled) setBootError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => { cancelled = true; };
  }, [bootKey]);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onMq = () => setSystemDark(mq.matches);
    mq?.addEventListener?.('change', onMq);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      mq?.removeEventListener?.('change', onMq);
    };
  }, []);

  const [startLook] = useState(lastLook);
  const effectiveSettings = settings ?? { ...defaultSettings(), ...startLook };
  const resolvedTheme = useMemo(
    () => applyTheme(effectiveSettings.theme, effectiveSettings.reduceMotion),
    // systemDark is a dependency so "System Default" follows OS changes live.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [effectiveSettings.theme, effectiveSettings.reduceMotion, systemDark],
  );

  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    await db.settings.update('app', patch);
  }, []);
  const updateProfile = useCallback(async (patch: Partial<Profile>) => {
    await db.profile.update('me', { ...patch, updatedAt: new Date().toISOString() });
  }, []);

  const value: AppState = {
    ready: ready && !!profile && !!settings,
    bootError,
    start,
    bootProgress,
    profile: profile ?? defaultProfile(),
    settings: effectiveSettings,
    online,
    resolvedTheme,
    updateSettings,
    updateProfile,
    retryBoot: () => setBootKey((k) => k + 1),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside AppStateProvider');
  return v;
}
