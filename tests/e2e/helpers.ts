import type { Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

export const MOCK_SPEECH = fileURLToPath(new URL('./fixtures/mock-speech.js', import.meta.url));

/**
 * Init script: keep the launch screen's real minimum (10 s on the first launch, 5 s afterwards).
 * Other tests shorten it to 0 (fixtures.ts); the value only ever lowers the minimum, so Infinity
 * caps nothing. It is fixed (not writable), so the order of the init scripts does not matter.
 */
export const REAL_LAUNCH = () => { Object.defineProperty(window, '__aflrLaunchMinMs', { value: Infinity, writable: false, configurable: false }); };

/** Init script: let HIMMEL's welcome greeting appear (fixtures.ts turns it off for other tests). */
export const GREETING = () => { Object.defineProperty(window, '__aflrNoGreeting', { value: false, writable: false, configurable: false }); };

/** Installs the speech-engine double and the debug hooks, then opens the app. */
export async function openApp(page: Page, path = '/') {
  await page.addInitScript({ path: MOCK_SPEECH });
  await page.goto(path);
}

/** Skips the first-launch introduction and walkthrough. */
export async function skipOnboarding(page: Page) {
  await page.getByTestId('intro-skip').click();
  await page.getByTestId('walkthrough').waitFor();
  await page.waitForTimeout(400);
  await page.getByTestId('tour-skip').click();
  await page.getByTestId('walkthrough').waitFor({ state: 'detached' });
}

export type AvatarState = { mouth: number; gesture: string | null; actions: Record<string, number>; morphs: Record<string, number>; frames: number };

export const avatarState = (page: Page, id: string) =>
  page.evaluate((i) => (globalThis as unknown as { __kyleAvatar: Record<string, { state: () => AvatarState }> }).__kyleAvatar[i].state(), id);

export const speechState = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { __kyleSpeech: { getSnapshot: () => { state: string; engine: string; lipSync: string; index: number } } }).__kyleSpeech.getSnapshot());

/** Highest mouth opening seen over a period. */
export async function maxMouth(page: Page, id: string, ms = 1500, step = 120) {
  let max = 0;
  for (let t = 0; t < ms; t += step) {
    await page.waitForTimeout(step);
    max = Math.max(max, (await avatarState(page, id)).mouth);
  }
  return max;
}

/** Reads a row of the app's own IndexedDB meta table (the first-launch and onboarding records). */
export const readMeta = <T,>(page: Page, key: string) => page.evaluate((k) => new Promise<T | undefined>((resolve, reject) => {
  const req = indexedDB.open('aflr-rpm');
  req.onerror = () => reject(req.error);
  req.onsuccess = () => {
    const idb = req.result;
    const get = idb.transaction('meta', 'readonly').objectStore('meta').get(k);
    get.onsuccess = () => { idb.close(); resolve((get.result as { value?: T } | undefined)?.value); };
    get.onerror = () => { idb.close(); reject(get.error); };
  };
}), key);
