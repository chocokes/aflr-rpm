import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { defaultProfile, defaultSettings } from '@/db/defaults';
import { ensureContent } from '@/db/content';
import type { Profile, Settings, ThemePref } from '@/types';

interface AppState {
  ready: boolean;
  bootError: string | null;
  bootStatus: string;
  profile: Profile;
  settings: Settings;
  online: boolean;
  resolvedTheme: 'dark' | 'light';
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  updateProfile: (patch: Partial<Profile>) => Promise<void>;
  retryBoot: () => void;
}

const Ctx = createContext<AppState | null>(null);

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

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootStatus, setBootStatus] = useState('Preparing your study space…');
  const [bootKey, setBootKey] = useState(0);
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [systemDark, setSystemDark] = useState(systemPrefersDark());

  const profile = useLiveQuery(() => db.profile.get('me'), [], undefined);
  const settings = useLiveQuery(() => db.settings.get('app'), [], undefined);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setBootError(null);
        await db.open();
        await db.transaction('rw', db.profile, db.settings, async () => {
          if (!(await db.profile.get('me'))) await db.profile.put(defaultProfile());
          const s = await db.settings.get('app');
          // Merge so settings added in later versions get defaults.
          await db.settings.put({ ...defaultSettings(), ...(s ?? {}) });
        });
        await ensureContent((s) => !cancelled && setBootStatus(s));
        if (!cancelled) setReady(true);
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

  const effectiveSettings = settings ?? defaultSettings();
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
    bootStatus,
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
