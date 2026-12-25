// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BROWSER_META_KEY, db, getMeta, isDeviceMetaKey, LAUNCH_META_KEY, setMeta } from '@/db/db';
import { ONBOARDING_META_KEY } from '@/components/onboarding/Onboarding';
import { detect, type BrowserInfo } from './detect';
import { BROWSER_RECOMMENDATION_VERSION, confirmBrowser, continueHere, needsReminder, shouldShowReminder, type BrowserRecord } from './record';

const info = (over: Partial<BrowserInfo>): BrowserInfo => ({ ...detect({ ua: '' }), ...over });
const FACEBOOK = info({ kind: 'facebook', id: 'facebook-android', inApp: true });
const MESSENGER = info({ kind: 'messenger', id: 'messenger-android', inApp: true });
const CHROME = info({ kind: 'chrome', id: 'chrome-android', recommended: true });
const saved = () => getMeta<BrowserRecord>(BROWSER_META_KEY);

beforeEach(async () => { sessionStorage.clear(); await db.delete(); await db.open(); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('browser recommendation record', () => {
  it('first visit: shown in an in-app browser, never in Chrome or Safari', async () => {
    expect(await shouldShowReminder(FACEBOOK)).toBe(true);
    expect(await shouldShowReminder(CHROME)).toBe(false);
  });

  it('records Chrome or Safari only when the app really runs there', async () => {
    await confirmBrowser(FACEBOOK);
    expect(await saved()).toBeUndefined();
    await confirmBrowser(CHROME);
    expect(await saved()).toMatchObject({ browserReminderCompleted: true, lastConfirmedBrowser: 'chrome-android', browserRecommendationVersion: BROWSER_RECOMMENDATION_VERSION });
    const put = vi.spyOn(db.meta, 'put');
    await confirmBrowser(CHROME);
    expect(put).not.toHaveBeenCalled(); // nothing new to write on later openings
  });

  it('staying in this browser is remembered in the database, and never counts as a confirmed browser', async () => {
    await continueHere(FACEBOOK);
    sessionStorage.clear(); // the app was closed: only IndexedDB is left
    expect(await shouldShowReminder(FACEBOOK)).toBe(false);
    expect((await saved())?.lastConfirmedBrowser).toBeUndefined();
    expect(await shouldShowReminder(MESSENGER)).toBe(true); // another in-app browser
  });

  it('a newer recommendation is shown once more', () => {
    const rec: BrowserRecord = { browserReminderCompleted: true, browserRecommendationVersion: BROWSER_RECOMMENDATION_VERSION - 1, continuedIn: FACEBOOK.id, updatedAt: '' };
    expect(needsReminder(FACEBOOK, rec)).toBe(true);
    expect(needsReminder(FACEBOOK, { ...rec, browserRecommendationVersion: BROWSER_RECOMMENDATION_VERSION })).toBe(false);
    expect(needsReminder(CHROME, undefined)).toBe(false);
  });

  it('is independent of the launch-screen and introduction records, and a backup never replaces it', async () => {
    await setMeta(LAUNCH_META_KEY, { hasCompletedFirstLaunch: false });
    await setMeta(ONBOARDING_META_KEY, { introVersion: 2 });
    await continueHere(FACEBOOK);
    await confirmBrowser(CHROME);
    expect(await getMeta(LAUNCH_META_KEY)).toEqual({ hasCompletedFirstLaunch: false });
    expect(await getMeta(ONBOARDING_META_KEY)).toEqual({ introVersion: 2 });
    expect(isDeviceMetaKey(BROWSER_META_KEY)).toBe(true);
    expect(new Set([BROWSER_META_KEY, LAUNCH_META_KEY, ONBOARDING_META_KEY]).size).toBe(3);
  });

  it('a browser without a working database still lets the user in, and does not ask again in this tab', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(db.meta, 'get').mockRejectedValue(new Error('no database'));
    expect(await shouldShowReminder(FACEBOOK)).toBe(true);
    await continueHere(FACEBOOK);
    expect(await shouldShowReminder(FACEBOOK)).toBe(false);
  });

  it('a database that never answers does not hold the app back', async () => {
    vi.useFakeTimers();
    vi.spyOn(db.meta, 'get').mockReturnValue(new Promise(() => {}) as never);
    const show = shouldShowReminder(FACEBOOK);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await show).toBe(true);
    let through = false;
    void continueHere(FACEBOOK).then(() => { through = true; });
    await vi.advanceTimersByTimeAsync(1000);
    expect(through).toBe(true);
  });
});
