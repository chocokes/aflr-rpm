import { expect, test } from './fixtures';
import { avatarState, maxMouth, openApp, skipOnboarding, speechState } from './helpers';

/** The chat's 3D panel. */
const CHAT_VIEW = 'chat';

test.describe('HIMMEL 3D avatar', () => {
  test('intro: mouth follows speech, stops on pause/stop, resumes on resume', async ({ page, isMobile }) => {
    await openApp(page);
    await expect(page.getByTestId('kyle-intro')).toBeVisible();
    // Phones ask before downloading the model (mobile data cannot be ruled out).
    if (isMobile) await page.getByRole('button', { name: /Load 3D HIMMEL/ }).click();
    await page.locator('[data-testid=kyle-intro] [data-avatar-mode="3d"]').waitFor({ timeout: 60_000 });

    expect((await avatarState(page, 'intro')).mouth).toBe(0);
    await page.getByTestId('intro-play').click();
    expect(await maxMouth(page, 'intro')).toBeGreaterThan(0.3);
    expect((await speechState(page)).lipSync).toBe('text-timed');
    await expect(page.getByTestId('kyle-speech-state')).toHaveAttribute('data-state', 'speaking');

    await page.getByTestId('kyle-pause').click();
    await page.waitForTimeout(500);
    expect((await speechState(page)).state).toBe('paused');
    expect(await maxMouth(page, 'intro', 600)).toBeLessThan(0.01);

    await page.getByTestId('kyle-resume').click();
    expect(await maxMouth(page, 'intro')).toBeGreaterThan(0.3);

    await page.getByTestId('kyle-stop').click();
    await page.waitForTimeout(500);
    expect((await speechState(page)).state).toBe('stopped');
    expect(await maxMouth(page, 'intro', 600)).toBeLessThan(0.01);
  });

  test('greeting gesture and no missing rig parts', async ({ page, isMobile }) => {
    test.skip(isMobile, 'covered on desktop');
    await openApp(page);
    await page.locator('[data-testid=kyle-intro] [data-avatar-mode="3d"]').waitFor({ timeout: 60_000 });
    const caps = await page.evaluate(() => (globalThis as unknown as { __kyleAvatar: Record<string, { capabilities: () => { missing: unknown } }> }).__kyleAvatar.intro.capabilities());
    expect(caps.missing).toEqual({ morphs: [], clips: [], bones: [] });
    await page.getByTestId('intro-play').click();
    await expect.poll(async () => (await avatarState(page, 'intro')).gesture, { timeout: 5000 }).toBe('Greet');
  });

  test('only the new model is downloaded, and it is kept for the next visit', async ({ page, isMobile }) => {
    const requests: string[] = [];
    page.on('request', (r) => { if (/\.glb|\/kyle\//.test(new URL(r.url()).pathname)) requests.push(new URL(r.url()).pathname); });
    await openApp(page);
    if (isMobile) await page.getByRole('button', { name: /Load 3D HIMMEL/ }).click();
    await page.locator('[data-testid=kyle-intro] [data-avatar-mode="3d"]').waitFor({ timeout: 60_000 });
    expect(new Set(requests)).toEqual(new Set(['/assets/models/himmel.glb']));
    const manifest = await page.evaluate(async () => (await fetch('/himmel/avatar.json')).json() as Promise<{ source: { uploadedAs: string }; sha256: string }>);
    expect(manifest.source.uploadedAs).toBe('rg141uu1.glb');
    await expect.poll(() => page.evaluate(async (v) => !!(await caches.match(`/assets/models/himmel.glb?v=${v}`)), manifest.sha256.slice(0, 12))).toBe(true);
    // On the next visit phones do not ask again: nothing has to be downloaded.
    await page.reload();
    await page.locator('[data-testid=kyle-intro] [data-avatar-mode="3d"]').waitFor({ timeout: 60_000 });
  });

  test('chat: he listens while a message is written, then relaxes', async ({ page, isMobile }) => {
    test.skip(isMobile, 'covered on desktop');
    await openApp(page);
    await skipOnboarding(page);
    await page.goto('/himmel');
    await page.locator('[data-testid=kyle-panel] [data-avatar-mode="3d"]').waitFor({ timeout: 60_000 });
    const box = page.getByTestId('chat-composer').locator('textarea');
    await box.fill('Explain');
    await expect.poll(async () => (await avatarState(page, CHAT_VIEW)).gesture, { timeout: 8000 }).toBe('Listen');
    expect((await avatarState(page, CHAT_VIEW)).mouth).toBe(0);
    await box.fill('');
    await expect.poll(async () => (await avatarState(page, CHAT_VIEW)).gesture, { timeout: 8000 }).toBeNull();
  });

  test('losing the graphics context falls back to his portrait, and the page keeps working', async ({ page, isMobile }) => {
    test.skip(isMobile, 'covered on desktop');
    await openApp(page);
    await skipOnboarding(page);
    await page.goto('/help');
    await page.locator('[data-avatar-mode="3d"]').waitFor({ timeout: 60_000 });
    await page.locator('[data-avatar-mode="3d"] canvas').evaluate((c) => (c as HTMLCanvasElement).getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext());
    const portrait = page.locator('[data-avatar-mode="2d"] img');
    await expect(portrait).toHaveAttribute('src', /^\/himmel\/himmel-\d+\.webp$/);
    expect(await portrait.evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await page.getByTestId('kyle-play').click();
    await expect.poll(async () => (await speechState(page)).state).toBe('speaking');
  });

  test('muted: subtitles only, mouth stays closed', async ({ page, isMobile }) => {
    test.skip(isMobile, 'covered on desktop');
    await openApp(page);
    await skipOnboarding(page);
    await page.goto('/help');
    await page.locator('[data-avatar-mode="3d"]').waitFor({ timeout: 60_000 });
    await page.getByTestId('kyle-mute').click();
    await page.getByTestId('kyle-play').click();
    await page.waitForTimeout(300);
    const s = await speechState(page);
    expect(s.engine).toBe('text');
    expect(s.state).toBe('speaking');
    expect(await maxMouth(page, 'help', 1500)).toBe(0);
    await page.getByTestId('kyle-mute').click();
  });

  test('no avatar and no speech while taking an exam', async ({ page, isMobile }) => {
    test.skip(isMobile, 'covered on desktop');
    await openApp(page);
    await skipOnboarding(page);
    await page.evaluate(() => (globalThis as unknown as { __kyleSpeech: { load: (t: string, o: object) => void } }).__kyleSpeech.load('A long sentence that should stop when the exam begins, right away.', { autoplay: true }));
    await page.getByRole('button', { name: /Quick 20/ }).click();
    await page.waitForURL(/exams\/take/);
    await expect(page.locator('[data-avatar-mode]')).toHaveCount(0);
    await expect(page.locator('canvas')).toHaveCount(0);
    expect((await speechState(page)).state).not.toBe('speaking');
  });
});
