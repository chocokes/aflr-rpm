/**
 * The browser recommendation's own record, in the app's IndexedDB (meta table, key
 * 'browserReminder'). It is separate from the launch-screen record ('launch') and HIMMEL's
 * introduction ('onboarding'): finishing one never changes another. Restoring a backup leaves it
 * alone, because it describes this browser, not the user's studies.
 *
 * Every browser keeps its own database, so this record says nothing about any other browser.
 */
import { BROWSER_META_KEY, getMeta, setMeta } from '@/db/db';
import type { BrowserInfo } from './detect';

/** Raise it when the recommendation says something new that people should see once more. */
export const BROWSER_RECOMMENDATION_VERSION = 1;

export interface BrowserRecord {
  /** Nothing left to ask here: the app runs in Chrome or Safari, or the user chose to stay. */
  browserReminderCompleted: boolean;
  /** The Chrome, Safari or installed app this database was last really opened in ("chrome-android"). */
  lastConfirmedBrowser?: string;
  browserRecommendationVersion: number;
  /** The other browser the user chose to continue in ("facebook-android"). */
  continuedIn?: string;
  updatedAt: string;
}

/** Storage that never answers must not keep the app from opening. */
const READ_TIMEOUT_MS = 2500;
const WRITE_TIMEOUT_MS = 800;
/** Only a second line of defence, for a browser that refuses IndexedDB: no repeat within this tab. */
const SESSION_KEY = 'aflr-browser-continued';

const within = <T,>(work: Promise<T>, ms: number): Promise<T | undefined> =>
  Promise.race([work, new Promise<undefined>((r) => { setTimeout(() => r(undefined), ms); })]);

export function needsReminder(info: BrowserInfo, rec: BrowserRecord | undefined): boolean {
  if (info.recommended) return false;
  return !(rec?.browserReminderCompleted && rec.browserRecommendationVersion >= BROWSER_RECOMMENDATION_VERSION && rec.continuedIn === info.id);
}

export async function shouldShowReminder(info: BrowserInfo): Promise<boolean> {
  if (info.recommended) return false;
  try { if (sessionStorage.getItem(SESSION_KEY) === info.id) return false; } catch { /* no session storage */ }
  const rec = await within(getMeta<BrowserRecord>(BROWSER_META_KEY), READ_TIMEOUT_MS).catch(() => undefined);
  return needsReminder(info, rec);
}

const save = async (patch: Partial<BrowserRecord>) => {
  const rec = await getMeta<BrowserRecord>(BROWSER_META_KEY);
  await setMeta(BROWSER_META_KEY, {
    ...rec, ...patch, browserReminderCompleted: true, browserRecommendationVersion: BROWSER_RECOMMENDATION_VERSION, updatedAt: new Date().toISOString(),
  } satisfies BrowserRecord);
};

/** The app is running in Chrome, Safari or as an installed app: this is the only confirmation there is. */
export async function confirmBrowser(info: BrowserInfo): Promise<void> {
  if (!info.recommended) return;
  try {
    const rec = await getMeta<BrowserRecord>(BROWSER_META_KEY);
    if (rec?.lastConfirmedBrowser === info.id && rec.browserRecommendationVersion === BROWSER_RECOMMENDATION_VERSION) return;
    await save({ lastConfirmedBrowser: info.id });
  } catch (err) { console.warn('Could not save the browser record.', err); }
}

/** The user chose to stay in this browser. Never waits long, and never stops the app from opening. */
export async function continueHere(info: BrowserInfo): Promise<void> {
  try { sessionStorage.setItem(SESSION_KEY, info.id); } catch { /* no session storage */ }
  await within(save({ continuedIn: info.id }), WRITE_TIMEOUT_MS).catch((err) => { console.warn('Could not save the browser record.', err); });
}
