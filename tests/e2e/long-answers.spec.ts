import type { Page, Route } from '@playwright/test';
import { rows } from './db';
import { expect, test } from './fixtures';
import { openApp, skipOnboarding } from './helpers';
import { seedHistory } from './seed';

/**
 * Answers a provider stops at its length limit, and explanations written from few answers. The
 * provider's replies are played by the test; everything else is the app's own.
 */
test.describe.configure({ timeout: 120_000 });

interface Body { messages: { role: string; content: string }[]; maxTokens: number }
type Reply = { content: string; truncated?: boolean } | 'fail' | 'slow';
interface Saved { role: string; content: string; truncated?: boolean }

async function play(page: Page, replies: Reply[]) {
  const bodies: Body[] = [];
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, providers: [{ id: 'groq', configured: true }] } }));
  await page.route('**/api/ai', async (r: Route) => {
    bodies.push(r.request().postDataJSON() as Body);
    const next = replies.shift() ?? 'fail';
    if (next === 'fail') return r.fulfill({ status: 429, json: { ok: false, code: 'RATE_LIMITED', retryAfterMs: 1 } });
    if (next === 'slow') { await new Promise((f) => setTimeout(f, 5000)); return r.fulfill({ json: { ok: true, model: 'm', content: 'Too late.' } }).catch(() => {}); }
    return r.fulfill({ json: { ok: true, model: 'm', ...next } });
  });
  await openApp(page); await skipOnboarding(page);
  return bodies;
}
const last = (page: Page) => page.getByTestId('chat-messages').locator('li.chat-row').last();
async function ask(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Message HIMMEL' }).fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
}
const answer = async (page: Page) => (await rows<Saved>(page, 'chatMessages')).find((m) => m.role === 'assistant');

test('a cut answer says so, and Continue finishes it in the same message', async ({ page }) => {
  const bodies = await play(page, [
    { content: 'May tatlong uri ng reliability:\n\n1. Test-retest: parehong test sa dalawang araw.\n2. Split-half: hinahati ang te', truncated: true },
    { content: '2. Split-half: hinahati ang test sa dalawa.\n3. Internal consistency: magkakaugnay ang mga item. Ang Cronbach', truncated: true },
    { content: 'Ang Cronbach’s alpha ang karaniwang sukat nito.' },
  ]);
  await page.goto('/himmel');
  await ask(page, 'Ano ang mga uri ng reliability?');
  const notice = last(page).getByTestId('chat-truncated');
  await expect(notice).toContainText('This answer reached the length limit and is not finished.');
  expect(await answer(page)).toMatchObject({ truncated: true });
  await page.screenshot({ path: test.info().outputPath('cut.png') });

  await notice.getByRole('button', { name: 'Continue' }).click();
  await expect(last(page)).toContainText('Internal consistency: magkakaugnay ang mga item.');
  await expect(last(page).locator('ol').first().locator('li')).toHaveCount(3);
  // HIMMEL is given his own finished part and asked to go on; the unfinished words are left out.
  const sent = bodies[1].messages.slice(-3);
  expect(sent.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
  expect(sent[0].content).toContain('Ano ang mga uri ng reliability?');
  expect(sent[1].content.endsWith('sa dalawang araw.')).toBe(true);
  expect(sent[2].content).toContain('Go on from exactly where it stops');

  // Cut a second time: it says so again.
  await notice.getByRole('button', { name: 'Continue' }).click();
  await expect(last(page)).toContainText('Cronbach’s alpha ang karaniwang sukat nito.');
  await expect(notice).toHaveCount(0);
  await expect(page.getByTestId('chat-messages').locator('li.chat-row')).toHaveCount(2);
  const whole = 'May tatlong uri ng reliability:\n\n1. Test-retest: parehong test sa dalawang araw.\n2. Split-half: hinahati ang test sa dalawa.\n3. Internal consistency: magkakaugnay ang mga item. Ang Cronbach’s alpha ang karaniwang sukat nito.';
  await expect.poll(async () => (await answer(page))?.content).toBe(whole);
  expect((await answer(page))?.truncated).toBeFalsy();
  await page.screenshot({ path: test.info().outputPath('whole.png') });
  await page.reload();
  await expect(last(page)).toContainText('Cronbach’s alpha');
  await expect(page.getByTestId('chat-truncated')).toHaveCount(0);
});

test('when Continue fails or is stopped, the answer stays and can be continued later, also after a refresh', async ({ page }) => {
  await play(page, [{ content: 'Validity is accuracy. Reliability is cons', truncated: true }, 'fail', 'slow', { content: 'Reliability is consistency.' }]);
  await page.goto('/himmel');
  await ask(page, 'Validity or reliability?');
  const go = last(page).getByTestId('chat-truncated').getByRole('button', { name: 'Continue' });
  await go.click();
  await expect(page.getByText(/unavailable right now/).first()).toBeVisible();
  await expect(last(page)).toContainText('Validity is accuracy. Reliability is cons');
  await go.click();
  await expect(last(page)).toContainText('HIMMEL is writing the rest');
  await page.getByRole('button', { name: 'Stop generating' }).click();
  await expect(go).toBeVisible();
  await expect(last(page)).toContainText('Validity is accuracy. Reliability is cons');
  await page.reload();
  await go.click();
  await expect(last(page)).toContainText('Validity is accuracy. Reliability is consistency.');
  await expect(page.getByTestId('chat-truncated')).toHaveCount(0);
});

test('a complete answer shows no notice', async ({ page }) => {
  await play(page, [{ content: 'Validity is accuracy.', truncated: false }]);
  await page.goto('/himmel');
  await ask(page, 'What is validity?');
  await expect(last(page)).toContainText('Validity is accuracy.');
  await expect(page.getByTestId('chat-truncated')).toHaveCount(0);
});

test('with few answers, neither the page nor HIMMEL says there are no weak topics', async ({ page }) => {
  const bodies = await play(page, [{ content: JSON.stringify({
    weaknesses: 'Psychological Assessment ang kailangan mo pang balikan ngayon.', why: 'Baka bago pa lang sa iyo ang mga terms dito.',
    strengths: 'Overall 25% correct ka na, kaya wala ka pang major gaps.', trend: 'Kulang pa ang sagot para makita ang trend.', next: 'Mag-practice muna ng maikling exam.', encouragement: 'Kaya natin ito, paunti-unti.',
  }) }]);
  await seedHistory(page, [{ ago: 1, count: 20, right: { developmental: 0.25, abnormal: 0.25, industrial: 0.25, assessment: 0.25 } }]);
  const topics = (await rows<{ topic: string }>(page, 'questionStats')).reduce<Record<string, number>>((n, s) => ({ ...n, [s.topic]: (n[s.topic] ?? 0) + 1 }), {});
  expect(Math.max(...Object.values(topics))).toBeLessThan(4); // no topic can be judged
  await page.goto('/weakness');
  await expect(page.getByTestId('weak-topics-none')).toHaveText('Too early to tell: no topic has 4 answers yet. Answer more questions to see which topics need work.');
  const box = page.getByTestId('weakness-explanation');
  await box.getByRole('button', { name: 'Ask Himmel to Explain My Weaknesses' }).click();
  await expect(box.locator('section')).toHaveCount(6);
  await expect(box).toContainText('Psychological Assessment ang kailangan mo pang balikan ngayon.');
  await expect(box).not.toContainText('major gaps');
  await expect(box).toContainText('No subject or topic is at 75% yet');
  expect(bodies[0].messages[1].content).toContain('Topics: none can be judged yet');
  await box.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('few.png'), fullPage: true });
});
