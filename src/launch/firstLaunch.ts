/**
 * Has this device completed its first launch? Decides between the full first-launch welcome
 * (10-second minimum, the whole book-opening sequence) and the shorter one (5 seconds).
 *
 * Stored in IndexedDB (the app's own database, meta table, key 'launch'), so it survives
 * refreshes and closing the installed app, and is cleared only with the app's data. It is kept
 * apart from the onboarding record ('onboarding'): finishing the launch screen never marks
 * HIMMEL's introduction as seen, and the other way round. Restoring a backup never replaces it.
 */
import { getMeta, LAUNCH_META_KEY, setMeta } from '@/db/db';

export interface LaunchRecord {
  hasCompletedFirstLaunch: boolean;
  /** When this device first started the app with this record in place. */
  firstSeenAt?: string;
  /** When the first launch finished (the welcome faded into the app). */
  completedAt?: string;
  /** Set when the app was already set up before this record existed. */
  inferredFromExistingSetup?: boolean;
}

/**
 * Reads the record after the database has opened and BEFORE the study materials are installed:
 *  - a record exists: it decides;
 *  - no record, but the study materials are already installed: the app was set up before this
 *    record existed, so this is not a first launch (recorded as such);
 *  - no record and nothing installed: a first launch (recorded as started, not completed).
 * Returns true for a first launch. A storage error never stops the app: it counts as a later
 * launch (the shorter screen).
 */
export async function readFirstLaunch(): Promise<boolean> {
  try {
    const rec = await getMeta<LaunchRecord>(LAUNCH_META_KEY);
    if (rec && typeof rec.hasCompletedFirstLaunch === 'boolean') return !rec.hasCompletedFirstLaunch;
    const now = new Date().toISOString();
    if (await getMeta<string>('contentVersion')) {
      await setMeta(LAUNCH_META_KEY, { hasCompletedFirstLaunch: true, firstSeenAt: now, completedAt: now, inferredFromExistingSetup: true } satisfies LaunchRecord);
      return false;
    }
    await setMeta(LAUNCH_META_KEY, { hasCompletedFirstLaunch: false, firstSeenAt: now } satisfies LaunchRecord);
    return true;
  } catch (err) {
    console.warn('Could not read the first-launch record; using the shorter launch screen.', err);
    return false;
  }
}

/**
 * Marks the first launch as completed. Called only once start-up has finished successfully and
 * the welcome has played to its end (the launch screen starts fading into the app). Errors are
 * logged, never thrown: the worst case is the long welcome once more.
 */
export async function markFirstLaunchComplete(): Promise<void> {
  try {
    const rec = await getMeta<LaunchRecord>(LAUNCH_META_KEY);
    if (rec?.hasCompletedFirstLaunch) return;
    await setMeta(LAUNCH_META_KEY, { ...rec, hasCompletedFirstLaunch: true, completedAt: new Date().toISOString() } satisfies LaunchRecord);
  } catch (err) {
    console.warn('Could not save the first-launch record.', err);
  }
}
