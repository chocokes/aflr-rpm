import { expect, test } from './fixtures';
import { openApp, skipOnboarding } from './helpers';

/**
 * Genuine on-device inference, end to end in the browser: download a real model from Hugging Face
 * through the model manager (SHA-256 checked), then go offline and get an answer from it.
 *
 * Opt-in, because it downloads about 365 MB: LOCAL_AI_E2E=1 npm run test:e2e -- tests/e2e/local-ai.spec.ts
 * Behind an HTTPS proxy, the browser uses HTTPS_PROXY for the download.
 */
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
test.use({ actionTimeout: 30_000, ...(proxy ? { proxy: { server: proxy, bypass: 'localhost,127.0.0.1' } } : {}) });

test('offline: HIMMEL answers with the installed on-device model and makes no cloud request', async ({ page, context, isMobile }) => {
  test.skip(!process.env.LOCAL_AI_E2E, 'opt-in: set LOCAL_AI_E2E=1 (downloads ~365 MB)');
  test.skip(isMobile, 'run once');
  test.setTimeout(20 * 60_000);

  await openApp(page);
  await skipOnboarding(page);
  await page.goto('/settings#kyle-ai');

  // CPU engine: headless Chromium has no WebGPU. Smallest model in the catalog.
  await page.getByRole('combobox', { name: 'Inference engine' }).selectOption('wasm');
  const card = page.locator('li', { hasText: 'SmolLM2 360M Instruct' });
  await card.getByRole('button', { name: 'Download' }).click();
  const dialog = page.getByRole('dialog', { name: 'Download offline AI model?' });
  await dialog.getByRole('button', { name: /^Download/ }).click();
  await expect(card.getByText('Installed (CPU)')).toBeVisible({ timeout: 15 * 60_000 });

  // From here on, no network at all, and nothing may be sent to the AI gateway.
  const cloud: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/ai')) cloud.push(r.url()); });
  await context.setOffline(true);

  await page.getByRole('navigation', { name: 'Primary' }).filter({ visible: true }).getByRole('link', { name: 'Ask HIMMEL' }).click();
  await expect(page).toHaveURL(/\/himmel$/);
  await page.getByPlaceholder('Ask HIMMEL anything about psychology…').fill('In one sentence, what is test-retest reliability?');
  await page.getByRole('button', { name: 'Send message' }).click();

  const chat = page.getByRole('region', { name: 'Chat with HIMMEL' });
  const badge = chat.getByText(/On-device/).first();
  await expect(badge).toBeVisible({ timeout: 5 * 60_000 });
  // HIMMEL's reply is the last message; it must be a real answer, not an error or the question.
  const reply = (await chat.getByRole('listitem').last().innerText()).replace(/\s+/g, ' ');
  console.log('LOCAL ANSWER:', reply.slice(0, 400));
  expect(reply).not.toMatch(/could not answer|unavailable/i);
  expect(reply.replace('In one sentence, what is test-retest reliability?', '')).toMatch(/reliab|consisten|repeat|same (test|results|people)/i);
  await expect(page.getByTestId('chat-header')).toContainText('Offline — Local AI');
  expect(cloud).toEqual([]);

  await context.setOffline(false);
});
