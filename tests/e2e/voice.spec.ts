import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { MOCK_SPEECH, skipOnboarding, speechState } from './helpers';

/**
 * HIMMEL's male voice.
 *
 * Device voices: the speech engine is a test double reporting the voice lists real browsers
 * report (names and URIs in each platform's format). This checks which voice the app chooses
 * and that every part of the app speaks with it — not how a voice sounds, which depends on the
 * device and has to be heard on it.
 *
 * Cloud voice: the server voice is replaced by real recorded speech (two espeak-ng recordings,
 * generated with `espeak-ng -v en-us -s 170` and `-v en-us+f3`), which the browser actually
 * plays; the app measures the pitch of what it played.
 */

const v = (name: string, lang: string, localService = false) => ({ name, lang, voiceURI: name, localService, default: false });
const EDGE_WINDOWS = [
  v('Microsoft David - English (United States)', 'en-US', true),
  v('Microsoft Zira - English (United States)', 'en-US', true),
  v('Microsoft Aria Online (Natural) - English (United States)', 'en-US'),
  v('Microsoft Andrew Online (Natural) - English (United States)', 'en-US'),
  v('Microsoft Rosa Online (Natural) - English (Philippines)', 'en-PH'),
  v('Microsoft James Online (Natural) - English (Philippines)', 'en-PH'),
  v('Microsoft Angelo Online (Natural) - Filipino (Philippines)', 'fil-PH'),
  v('Microsoft Blessica Online (Natural) - Filipino (Philippines)', 'fil-PH'),
];
const JAMES = 'Microsoft James Online (Natural) - English (Philippines)';
const ANDREW = 'Microsoft Andrew Online (Natural) - English (United States)';
const ANGELO = 'Microsoft Angelo Online (Natural) - Filipino (Philippines)';
const FEMALE = new Set(['Microsoft Zira - English (United States)', 'Microsoft Aria Online (Natural) - English (United States)', 'Microsoft Rosa Online (Natural) - English (Philippines)', 'Microsoft Blessica Online (Natural) - Filipino (Philippines)']);

type Utterance = { text: string; voice: string | null; lang: string; pitch: number; rate: number; volume: number };
const utterances = (page: Page) => page.evaluate(() => (window.speechSynthesis as unknown as { utterances: Utterance[] }).utterances);

async function withVoices(page: Page, voices: unknown[]) {
  await page.addInitScript((list) => { (window as unknown as { __mockVoices: unknown }).__mockVoices = list; }, voices);
  await page.addInitScript({ path: MOCK_SPEECH });
}

async function spoken(page: Page, from: number, atLeast = 1) {
  await expect.poll(async () => (await utterances(page)).length, { timeout: 20_000 }).toBeGreaterThanOrEqual(from + atLeast);
  return (await utterances(page)).slice(from);
}

test.describe('HIMMEL’s male voice (device voices)', () => {
  test('first launch: the introduction is spoken with the best voice listed as male, at the voice’s own pitch', async ({ page }) => {
    await withVoices(page, EDGE_WINDOWS);
    await page.goto('/');
    await page.getByTestId('kyle-intro').getByRole('button', { name: /Play introduction/ }).click();
    const said = await spoken(page, 0, 2);
    expect(said[0].voice).toBe(JAMES);
    for (const u of said) {
      expect(u.voice === JAMES || u.voice === ANGELO, `${u.voice} for “${u.text}”`).toBe(true);
      expect(u.pitch).toBeGreaterThanOrEqual(0.85);
      expect(u.pitch).toBeLessThanOrEqual(1.1);
    }
  });

  test('settings: male voices with the maker’s description, preview, choice kept after reload, volume', async ({ page }) => {
    await withVoices(page, EDGE_WINDOWS);
    await page.goto('/');
    await skipOnboarding(page);
    await page.goto('/settings#voice');
    const list = page.getByTestId('voice-list');
    await expect(page.getByTestId('voice-auto')).toContainText('Best voice listed as male: James · English (Philippines)');
    await expect(list).toContainText('Andrew');
    await expect(list).toContainText('David');
    await expect(list).toContainText('Listed as male voice by Microsoft');
    for (const name of ['Zira', 'Aria', 'Rosa', 'Blessica']) await expect(list).not.toContainText(name);
    // Voices not listed as male are only shown on request, labelled as such.
    await page.getByLabel(/Also show voices not listed as male/).check();
    await expect(list).toContainText('Zira');
    await expect(list).toContainText('Listed as female voice by Microsoft');
    await page.getByLabel(/Also show voices not listed as male/).uncheck();
    await expect(page.getByText(/Uses Angelo \(Filipino, listed as male by Microsoft\)/)).toBeVisible();

    // Preview a voice without choosing it.
    let n = (await utterances(page)).length;
    await page.getByRole('button', { name: `Preview ${ANDREW}` }).click();
    let said = await spoken(page, n);
    expect(said[0].voice).toBe(ANDREW);
    await expect(page.getByTestId('voice-preview-status')).toContainText('Previewing: Microsoft Andrew');
    await expect(page.getByTestId('voice-preview-status')).toContainText('can’t measure them');
    await page.getByTestId('voice-preview-status').getByTestId('kyle-stop').click();

    // Choose Andrew and half volume; both survive a reload and apply everywhere HIMMEL speaks.
    // The radio follows the saved setting, which updates a moment after the click.
    await list.locator('div.rounded-xl', { hasText: 'Andrew' }).getByRole('radio').click();
    await expect(list.locator('div.rounded-xl', { hasText: 'Andrew' }).getByRole('radio')).toBeChecked();
    await page.getByTestId('voice-volume').fill('0.5');
    // The setting is saved to IndexedDB a moment after the change (a person cannot reload faster).
    await expect.poll(() => page.evaluate(() => new Promise<unknown>((resolve) => {
      const req = indexedDB.open('aflr-rpm');
      req.onsuccess = () => {
        const get = req.result.transaction('settings', 'readonly').objectStore('settings').get('app');
        get.onsuccess = () => { req.result.close(); resolve((get.result as { voiceVolume?: number } | undefined)?.voiceVolume); };
      };
    }))).toBe(0.5);
    await page.reload();
    await expect(list.locator('div.rounded-xl', { hasText: 'Andrew' }).getByRole('radio')).toBeChecked();
    await expect(page.getByTestId('voice-volume')).toHaveValue('0.5');
    await page.goto('/help');
    n = (await utterances(page)).length;
    await page.getByTestId('kyle-play').first().click();
    said = await spoken(page, n);
    expect(said[0]).toMatchObject({ voice: ANDREW, volume: 0.5 });
  });

  test('chat replies, spoken guidance and exam encouragement use the same male voice; Filipino sentences use the Filipino male voice', async ({ page }) => {
    await withVoices(page, EDGE_WINDOWS);
    // A stand-in for the server AI gateway (the real one runs on Netlify).
    await page.route('**/api/ai/status', (r) => r.fulfill({ json: { providers: [{ id: 'groq', configured: true }] } }));
    await page.route('**/api/ai', (r) => r.fulfill({ json: { ok: true, model: 'test-double', content: 'Test-retest reliability is the consistency of scores over time. Kaya mo yan, galingan mo sa pagsusulit!' } }));
    await page.goto('/');
    await skipOnboarding(page);

    await page.goto('/himmel');
    await page.getByRole('textbox', { name: 'Message HIMMEL' }).fill('What is test-retest reliability?');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByText('Test-retest reliability is the consistency')).toBeVisible();
    let n = (await utterances(page)).length;
    await page.getByTestId('kyle-listen').last().click();
    let said = await spoken(page, n, 2);
    expect(said.slice(0, 2).map((u) => u.voice)).toEqual([JAMES, ANGELO]);
    expect(said[1].lang).toBe('fil-PH');

    await page.goto('/help');
    n = (await utterances(page)).length;
    await page.getByTestId('kyle-play').first().click();
    said = await spoken(page, n);
    expect(said[0].voice).toBe(JAMES);

    await page.goto('/exams');
    await page.getByRole('radio', { name: /Random Examination/ }).click();
    await page.getByRole('spinbutton', { name: 'Questions' }).fill('2');
    await page.getByRole('spinbutton', { name: 'Time limit (min)' }).fill('');
    await page.getByRole('button', { name: 'Start examination' }).click();
    const choices = page.getByRole('radiogroup', { name: 'Answer choices' }).getByRole('radio');
    await choices.nth(0).click();
    await page.getByRole('button', { name: /Next/ }).click();
    await choices.nth(1).click();
    await page.getByRole('button', { name: /Finish/ }).click();
    await page.getByRole('button', { name: 'Submit now' }).click();
    await expect(page).toHaveURL(/\/exams\/results\//);
    n = (await utterances(page)).length;
    await page.getByTestId('kyle-play').first().click();
    said = await spoken(page, n);
    expect(said[0].voice).toBe(JAMES);

    for (const u of await utterances(page)) expect(FEMALE.has(u.voice ?? ''), `female voice used for “${u.text}”`).toBe(false);
  });

  test('a device whose voices are all listed as female: no female voice is chosen, and the settings say how to add a male one', async ({ page }) => {
    await withVoices(page, [
      v('Samantha', 'en-US', true), v('Karen', 'en-AU', true), v('Google UK English Female', 'en-GB'),
    ]);
    await page.goto('/');
    await skipOnboarding(page);
    await page.goto('/settings#voice');
    await expect(page.getByTestId('no-male-voice')).toContainText('No voice on this device is listed as male by its maker.');
    const n = (await utterances(page)).length;
    await page.getByRole('button', { name: 'Preview the automatic voice' }).click();
    const said = await spoken(page, n);
    expect(said[0].voice).toBeNull(); // the device default, not a voice listed as female
  });

  test('Android Chrome (voices without names or gender): explains how to pick a male voice in Android settings', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' }));
    await withVoices(page, [v('English United States', 'en-US', true), v('Filipino Philippines', 'fil-PH', true)]);
    await page.goto('/');
    await skipOnboarding(page);
    await page.goto('/settings#voice');
    await expect(page.getByTestId('no-male-voice')).toContainText('Text-to-speech output');
    await expect(page.getByTestId('voice-auto')).toContainText('English United States');
  });
});

test.describe('HIMMEL’s male voice (cloud voice, real audio)', () => {
  const recording = (name: string) => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)));

  for (const [file, expectBand, low, high] of [
    ['voice-low.wav', /typical adult male speaking range/, 80, 125],
    ['voice-high.wav', /above the typical adult male speaking range/, 170, 240],
  ] as const) {
    test(`preview plays the audio, moves the mouth with it, and measures its pitch (${file})`, async ({ page }) => {
      await withVoices(page, EDGE_WINDOWS);
      await page.route('**/api/kyle-tts/status', (r) => r.fulfill({ json: { ok: true, configured: true, providers: ['groq'], voices: [{ provider: 'groq', model: 'canopylabs/orpheus-v1-english', voice: 'troy', listedGender: 'male' }] } }));
      let requests = 0;
      await page.route('**/api/kyle-tts', (r) => { requests++; return r.fulfill({ body: recording(file), contentType: 'audio/wav' }); });
      await page.goto('/');
      await skipOnboarding(page);
      await page.goto('/settings#voice');
      await expect(page.getByTestId('cloud-voice-card')).toContainText('Cloud voice: troy');
      await expect(page.getByTestId('cloud-voice-card')).toContainText('listed as male by the provider');
      const before = (await utterances(page)).length;
      await page.getByTestId('cloud-voice-preview').click();
      await expect.poll(async () => (await speechState(page)).state, { timeout: 15_000 }).toBe('speaking');
      expect((await speechState(page)).engine).toBe('cloud');
      expect((await speechState(page)).lipSync).toBe('amplitude');
      const measured = page.getByTestId('voice-measured-pitch');
      await expect(measured).toBeVisible({ timeout: 60_000 });
      await expect(measured).toContainText(expectBand);
      const hz = Number(await measured.getAttribute('data-hz'));
      expect(hz).toBeGreaterThan(low);
      expect(hz).toBeLessThan(high);
      expect(requests).toBeGreaterThanOrEqual(3); // one request per sentence
      expect((await utterances(page)).length).toBe(before); // the device voice was not used
    });
  }

  test('a cloud voice the provider lists as female is refused on the server; the settings show why', async ({ page }) => {
    await withVoices(page, EDGE_WINDOWS);
    await page.route('**/api/kyle-tts/status', (r) => r.fulfill({ json: { ok: true, configured: false, providers: [], voices: [], issues: [{ provider: 'groq', code: 'VOICE_NOT_MALE', message: 'The groq voice "hannah" is listed by the provider as a female voice. HIMMEL uses a male voice: choose one listed as male (for canopylabs/orpheus-v1-english: austin, daniel or troy).' }] } }));
    await page.goto('/');
    await skipOnboarding(page);
    await page.goto('/settings#voice');
    await expect(page.getByText(/listed by the provider as a female voice/)).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Cloud voice' })).toBeDisabled();
  });
});
