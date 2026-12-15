import type { Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

export const MOCK_SPEECH = fileURLToPath(new URL('./fixtures/mock-speech.js', import.meta.url));

/**
 * Init script: keep the launch screen's real 5-second minimum. Other tests skip it (fixtures.ts,
 * mock-speech.js); this fixes the value so the order of the init scripts does not matter.
 */
export const REAL_LAUNCH = () => { Object.defineProperty(window, '__aflrLaunchMinMs', { value: 5000, writable: false, configurable: false }); };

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
