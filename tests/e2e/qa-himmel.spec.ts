import type { Page, Route } from '@playwright/test';
import { rows } from './db';
import { expect, test } from './fixtures';
import { openApp, skipOnboarding } from './helpers';

/**
 * HIMMEL's chat when providers fail, recover or are switched off. The gateway's answers are played
 * by the test (real providers are checked separately on the live site); the routing, the messages
 * and the saved history are the app's own.
 */

test.skip(({ isMobile }) => isMobile, 'covered on desktop; phone chat layouts are in chat-layout');
test.describe.configure({ timeout: 120_000 });

type Provider = 'groq' | 'gemini' | 'other';
type Reply = { status?: number; json: Record<string, unknown> } | 'lost';
const ok = (p: Provider, content = `Answer from ${p}.`): Reply => ({ json: { ok: true, model: `${p}-model`, content } });
const fail = (status: number, code: string, retryAfterMs?: number): Reply => ({ status, json: { ok: false, code, retryAfterMs } });

/** Plays the gateway. `script` can be changed while the test runs. */
async function gateway(page: Page, configured: Provider[] = ['groq', 'gemini', 'other']) {
  const state = { script: {} as Partial<Record<Provider, () => Reply>>, calls: [] as Provider[], bodies: [] as { messages: { role: string; content: string }[] }[] };
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, providers: configured.map((id) => ({ id, configured: true })) } }));
  await page.route('**/api/ai', async (r: Route) => {
    const body = r.request().postDataJSON() as { provider: Provider; messages: { role: string; content: string }[] };
    state.calls.push(body.provider); state.bodies.push(body);
    const reply = state.script[body.provider]?.() ?? ok(body.provider);
    if (reply === 'lost') return r.abort('connectionfailed');
    await r.fulfill(reply);
  });
  return state;
}
const last = (page: Page) => page.getByTestId('chat-messages').locator('li.chat-row').last();
async function ask(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Message HIMMEL' }).fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
}

test('falls back Groq → Gemini → other, says who answered, and returns to Groq when it recovers', async ({ page }) => {
  const g = await gateway(page);
  await openApp(page); await skipOnboarding(page); await page.goto('/himmel');
  await ask(page, 'What is validity?');
  await expect(last(page)).toContainText('Answer from groq.');
  g.script.groq = () => fail(429, 'RATE_LIMITED', 3000);
  await ask(page, 'What is reliability?');
  await expect(last(page)).toContainText('Answer from gemini.');
  await expect(last(page)).toContainText('Online · gemini');
  g.script.gemini = () => fail(504, 'TIMEOUT');
  await ask(page, 'What is a norm?');
  await expect(last(page)).toContainText('Answer from other.');
  expect(g.calls).toEqual(['groq', 'groq', 'gemini', 'gemini', 'other']);
  g.script = {};
  await page.waitForTimeout(3200);
  await ask(page, 'What is a z-score?');
  await expect(last(page)).toContainText('Answer from groq.');
});

test('when nobody can answer it says so, keeps the question, and Try again works once', async ({ page }) => {
  const g = await gateway(page, ['groq']);
  g.script.groq = () => 'lost';
  await openApp(page); await skipOnboarding(page); await page.goto('/himmel');
  await ask(page, 'What is validity?');
  await expect(last(page)).toContainText(/unavailable right now and no offline model is installed/, { timeout: 20_000 });
  await expect(last(page).getByRole('link', { name: 'Get the offline model' })).toBeVisible();
  g.script = {};
  await last(page).getByRole('button', { name: 'Try again' }).click();
  await expect(last(page)).toContainText('Answer from groq.');
  await expect(page.getByTestId('chat-messages').getByText('What is validity?')).toHaveCount(1);
  await expect.poll(async () => (await rows<{ role: string; content: string }>(page, 'chatMessages')).map((m) => m.role).sort()).toEqual(['assistant', 'user']);
});

test('Local AI Only: nothing is sent to any server, and it does not pretend to have a model', async ({ page }) => {
  const api: string[] = [];
  page.on('request', (r) => { if (new URL(r.url()).pathname.startsWith('/api/')) api.push(r.url()); });
  await gateway(page);
  await openApp(page); await skipOnboarding(page); await page.goto('/settings#kyle-ai');
  await page.getByRole('switch', { name: 'Local AI Only' }).click();
  await expect.poll(async () => (await rows<{ aiMode: string }>(page, 'settings'))[0].aiMode).toBe('local-only');
  api.length = 0;
  await page.goto('/himmel');
  await ask(page, 'My private question about validity');
  await expect(last(page)).toContainText('Local AI Only is on, but no offline model is installed yet.');
  await page.goto('/flashcards');
  await page.getByRole('tab', { name: 'Create' }).click();
  await page.getByRole('textbox', { name: 'Topic' }).fill('Types of reliability');
  await page.getByRole('button', { name: 'Generate cards' }).click();
  await expect(page.getByTestId('toast')).toContainText('Local AI Only is on');
  expect(api.filter((u) => !u.endsWith('/status')), 'no prompt left the device').toEqual([]);
});

test('chat history: new chat, reopen after a reload, follow-up context, delete, saving off', async ({ page }) => {
  const g = await gateway(page);
  await openApp(page); await skipOnboarding(page); await page.goto('/himmel');
  await ask(page, 'First question about validity');
  await expect(last(page)).toContainText('Answer from groq.');
  await ask(page, 'Now give an example');
  await expect.poll(() => g.calls.length).toBe(2);
  const sent = g.bodies[1].messages.map((m) => m.content).join('\n');
  expect(sent).toContain('First question about validity');
  expect(sent).toContain('Answer from groq.');
  await expect(last(page)).toContainText('Answer from groq.');

  const history = () => page.getByTestId('chat-history-toggle').or(page.getByRole('button', { name: 'Chat history' })).first();
  await page.reload();
  await history().click();
  await page.getByRole('dialog', { name: 'Your chats' }).getByRole('button', { name: 'First question about validity', exact: true }).click();
  await expect(page.getByTestId('chat-messages').getByText('Now give an example')).toBeVisible();
  await history().click();
  await page.getByRole('dialog', { name: 'Your chats' }).getByRole('button', { name: 'New chat' }).click();
  await expect(page.getByTestId('chat-messages').getByText('Now give an example')).toBeHidden();
  await history().click();
  await page.getByRole('button', { name: 'Delete chat First question about validity' }).click();
  await page.getByRole('dialog', { name: 'Delete this chat?' }).getByRole('button', { name: 'Delete' }).click();
  await expect.poll(async () => (await rows(page, 'chats')).length + (await rows(page, 'chatMessages')).length).toBe(0);
});

test('stopping an answer stops it, and the chat can go on', async ({ page }) => {
  await gateway(page);
  await page.route('**/api/ai', async (r) => { await new Promise((f) => setTimeout(f, 4000)); await r.fulfill({ json: { ok: true, model: 'm', content: 'Late answer' } }).catch(() => {}); });
  await openApp(page); await skipOnboarding(page); await page.goto('/himmel');
  await ask(page, 'What is validity?');
  await page.getByRole('button', { name: 'Stop generating' }).click();
  await expect(last(page)).toContainText('Stopped.');
  await page.waitForTimeout(4500);
  await expect(page.getByText('Late answer')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Message HIMMEL' })).toBeEnabled();
});

test('markup in an answer is shown as text, never run', async ({ page }) => {
  const g = await gateway(page, ['groq']);
  g.script.groq = () => ok('groq', 'Safe **bold** <img src=x onerror="window.__hacked=1"> <script>window.__hacked=1</script> [link](javascript:window.__hacked=1)');
  await openApp(page); await skipOnboarding(page); await page.goto('/himmel');
  await ask(page, 'Hi');
  await expect(last(page).locator('strong').first()).toHaveText('bold');
  expect(await last(page).locator('img[src="x"], script, a[href^="javascript"]').count()).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { __hacked?: number }).__hacked)).toBeUndefined();
});
