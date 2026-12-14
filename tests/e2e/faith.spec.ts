import type { Page, Request } from '@playwright/test';
import { expect, test } from './fixtures';
import { MOCK_SPEECH, skipOnboarding } from './helpers';

/**
 * HIMMEL's Christ-centered persona in the running app: what reaches the AI provider (the system
 * prompt is the same for every online provider; the on-device prompt is covered by unit tests),
 * the verse box under replies, the Scripture setting, "no religious content" in chat, prayer
 * requests, the Help page and the exam results.
 *
 * The AI provider is a test double that answers from what it was sent: it quotes the first
 * checked verse in its system prompt, word for word, as a real model is instructed to.
 */

type Sent = { system: string; user: string };

async function openChat(page: Page, reply: (s: Sent) => string) {
  const sent: Sent[] = [];
  await page.addInitScript({ path: MOCK_SPEECH });
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { providers: [{ id: 'groq', configured: true }] } }));
  await page.route('**/api/ai', (r) => {
    const body = (r.request() as Request).postDataJSON() as { messages: { role: string; content: string }[] };
    const s = { system: body.messages[0].content, user: body.messages[body.messages.length - 1].content };
    sent.push(s);
    return r.fulfill({ json: { ok: true, model: 'test-double', content: reply(s) } });
  });
  await page.goto('/');
  await skipOnboarding(page);
  await page.goto('/himmel');
  await expect(page.getByTestId('chat-composer')).toBeVisible();
  return sent;
}

async function ask(page: Page, text: string, sent: Sent[]) {
  const n = sent.length;
  await page.getByRole('textbox', { name: 'Message HIMMEL' }).fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect.poll(() => sent.length).toBe(n + 1);
  await expect(page.getByTestId('chat-messages').locator('li').last()).not.toContainText('HIMMEL is thinking');
  return sent[n];
}

/** The verses the prompt offered, as `Reference: "exact text"`. */
const offered = (system: string) => [...system.matchAll(/^ {2}• (.+?): "(.+)"$/gm)].map((m) => ({ ref: m[1], text: m[2] }));

/** A reply that quotes the first offered verse exactly, as instructed. */
const quoteFirst = (s: Sent) => {
  const v = offered(s.system)[0];
  return v ? `That sounds heavy. Take a deep breath. One step at a time.\n\n"${v.text}" — ${v.ref} (WEB)\n\nThis means you can bring your worries to God and rest.` : 'Here is an academic answer.';
};

test.describe('HIMMEL faith persona', () => {
  test.beforeEach(({}, info) => { test.skip(info.project.name !== 'desktop', 'one run is enough: the phone layout is covered elsewhere'); });

  test('discouraged student: checked verses are offered, quoted word for word and shown with their exact text', async ({ page }) => {
    const sent = await openChat(page, quoteFirst);
    const s = await ask(page, "I'm so anxious about the board exam next week", sent);
    // The permanent persona and this message's guidance reach the provider.
    expect(s.system).toContain('Christ-centered companion');
    expect(s.system).toContain("Teach with wisdom. Speak with kindness. Encourage with hope. Let God's Word be a source of light along the journey.");
    expect(s.system).toMatch(/Faith and Scripture for this message:/);
    expect(s.system).toMatch(/seems to be feeling anxious or worried/);
    expect(s.system).toMatch(/Quote no other Bible text/);
    const verses = offered(s.system);
    expect(verses.length).toBeGreaterThanOrEqual(1);
    expect(verses.length).toBeLessThanOrEqual(2);

    const card = page.getByTestId('verse-card').first();
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-ref', verses[0].ref);
    await expect(card).toHaveAttribute('data-exact', 'true');
    await expect(card).toContainText('Quoted word for word');
    await expect(card).toContainText('World English Bible');
    await expect(card.locator('blockquote')).toContainText(verses[0].text.slice(0, 40));
  });

  test('a study question gets no Scripture', async ({ page }) => {
    const sent = await openChat(page, () => 'Generalized anxiety disorder involves excessive worry for at least 6 months.');
    const s = await ask(page, 'What is generalized anxiety disorder?', sent);
    expect(s.system).toContain('Christ-centered companion');
    // Told explicitly: live models otherwise added a remembered verse to study answers.
    expect(s.system).toMatch(/No Bible verse or prayer in this reply/);
    expect(offered(s.system)).toEqual([]);
    await expect(page.getByTestId('chat-messages').getByText('excessive worry')).toBeVisible();
    await expect(page.getByTestId('verse-notes')).toHaveCount(0);
  });

  test('misquoted and unchecked verses are never passed off as Scripture', async ({ page }) => {
    const sent = await openChat(page, () => 'Remember: "Do not be anxious about anything" (Philippians 4:6). And Hebrews 11:1 speaks of faith.');
    await ask(page, 'Can you share a Bible verse?', sent);
    const card = page.getByTestId('verse-card');
    await expect(card).toHaveAttribute('data-ref', 'Philippians 4:6–7');
    await expect(card).toHaveAttribute('data-exact', 'false');
    await expect(card).toContainText('In nothing be anxious, but in everything');
    await expect(card).toContainText('The exact text of the verse HIMMEL cited');
    await expect(page.getByTestId('verse-unchecked')).toContainText("Hebrews 11:1 is not in HIMMEL's checked verse list");
  });

  test('"Only when I ask": no unasked Scripture, but a request is still answered', async ({ page }) => {
    const sent = await openChat(page, quoteFirst);
    await page.goto('/settings#faith');
    const setting = page.getByTestId('faith-setting');
    await setting.getByRole('radio', { name: /Only when I ask/ }).click();
    await expect(setting.getByRole('radio', { name: /Only when I ask/ })).toBeChecked();
    await page.reload();
    await expect(page.getByTestId('faith-setting').getByRole('radio', { name: /Only when I ask/ })).toBeChecked();

    await page.goto('/himmel');
    let s = await ask(page, "I'm so anxious about the board exam next week", sent);
    expect(s.system).toMatch(/only when they request them\. Keep this reply free of religious content/);
    expect(offered(s.system)).toEqual([]);
    await expect(page.getByTestId('verse-notes')).toHaveCount(0);

    s = await ask(page, 'Can you give me a verse about anxiety?', sent);
    expect(s.system).toMatch(/asked for Scripture/);
    expect(offered(s.system).length).toBeGreaterThan(0);
    await expect(page.getByTestId('verse-card')).toHaveCount(1);
  });

  test('"no religious content" in chat is respected for the rest of the conversation', async ({ page }) => {
    const sent = await openChat(page, quoteFirst);
    let s = await ask(page, 'Please, no religious content. Keep it academic.', sent);
    expect(s.system).toMatch(/asked for no religious content in this conversation/);
    s = await ask(page, "I'm so stressed and tired about the exam", sent);
    expect(s.system).toMatch(/asked for no religious content in this conversation/);
    expect(offered(s.system)).toEqual([]);
    await expect(page.getByTestId('verse-notes')).toHaveCount(0);
  });

  test('prayer request, in Filipino: a sincere prayer is asked for, with no promised results', async ({ page }) => {
    const sent = await openChat(page, () => 'Narito ang isang maikling panalangin para sa iyo… In Jesus\' name, Amen.');
    await page.getByLabel('Reply language').selectOption('fil');
    const s = await ask(page, 'Pwede mo ba akong ipagdasal? Kinakabahan ako sa board exam.', sent);
    expect(s.system).toMatch(/asked for a prayer/);
    expect(s.system).toMatch(/do not promise outcomes such as passing the exam/);
    expect(s.system).toMatch(/Keep each verse in English exactly as given, then explain it in Filipino/);
  });

  test('Help explains the faith persona; a result that falls short comes with a checked verse', async ({ page }) => {
    await page.addInitScript({ path: MOCK_SPEECH });
    await page.goto('/');
    await skipOnboarding(page);
    await page.goto('/help');
    const help = page.getByTestId('help-faith');
    await expect(help).toContainText('Christ-centered companion');
    await expect(help).toContainText('World English Bible');
    await expect(help).toContainText('not a pastor, a prophet, a divine messenger, or a replacement for God');

    // Submit an unanswered exam: not yet passing.
    await page.goto('/exams');
    await page.getByRole('radio', { name: /Random Examination/ }).click();
    await page.getByRole('spinbutton', { name: 'Questions' }).fill('5');
    await page.getByRole('spinbutton', { name: 'Time limit (min)' }).fill('');
    await page.getByRole('button', { name: 'Start examination' }).click();
    await expect(page.getByText('Question 1 of 5 · 0 answered')).toBeVisible();
    for (let i = 1; i < 5; i++) await page.getByRole('button', { name: /Next/ }).click();
    await page.getByRole('button', { name: /Finish/ }).click();
    await page.getByRole('button', { name: 'Submit now' }).click();
    await expect(page).toHaveURL(/\/exams\/results\//);
    const verse = page.getByTestId('results-verse');
    await expect(verse).toBeVisible();
    await expect(verse).toContainText('(WEB)');
    // The verse is part of what HIMMEL reads aloud, with the reference spoken in words.
    await expect.poll(() => page.evaluate(() => (globalThis as unknown as { __kyleSpeech: { getSnapshot: () => { segments: { text: string }[] } } }).__kyleSpeech.getSnapshot().segments.map((x) => x.text).join(' '))).toMatch(/Here's a verse to carry with you, from [1-3A-Z][a-z]* ?[A-Za-z]* chapter \d+, verses? \d+/);

    // "Only when I ask": the same result, no verse.
    const results = page.url();
    await page.goto('/settings#faith');
    await page.getByTestId('faith-setting').getByRole('radio', { name: /Only when I ask/ }).click();
    await expect(page.getByTestId('faith-setting').getByRole('radio', { name: /Only when I ask/ })).toBeChecked();
    await page.goto(results);
    await expect(page.getByTestId('kyle-encouragement')).toBeVisible();
    await expect(page.getByTestId('results-verse')).toHaveCount(0);
  });
});
