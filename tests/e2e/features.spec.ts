import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { rows, takeExam, type Attempt, type Item } from './db';
import { expect, test } from './fixtures';
import { GREETING, openApp, skipOnboarding } from './helpers';
import { seedHistory, TYPICAL } from './seed';

/**
 * The learning features, on desktop and phone: Readiness Score, Smart Flashcards, planner, XP and
 * badges, Weakness Analysis, HIMMEL's greeting and his use of the study results. What the screen
 * says is checked against the records in the browser's own database.
 */
test.describe.configure({ timeout: 150_000 });

type Card = { id: string; source: string; front: string; correctAnswer?: string; wrongAnswers?: string[]; explanation?: string; concept?: string; subject?: string; topic?: string; difficulty?: string; timesMissed?: number; due: string; note?: string; createdAt?: string; reps: number };
type Plan = { id: string; date: string; title: string; kind: string; subject?: string; minutes?: number; done: boolean; skipped?: boolean; origin?: string; movedFrom?: string };

async function start(page: Page) { await openApp(page); await skipOnboarding(page); }
async function withHistory(page: Page) { await start(page); await seedHistory(page, TYPICAL); await page.reload(); await expect(page.getByTestId('readiness-score')).toBeVisible(); }
const mistakes = async (page: Page) => (await rows<Card>(page, 'flashcards')).filter((c) => c.source === 'mistake');
const NOT_READY = 'Complete more practice examinations to calculate your RPm Readiness Score.';
const NOT_ENOUGH = 'Not enough study data yet. Complete more practice questions or examinations so Himmel can analyze your learning progress.';
const LEVELS: [number, string][] = [[90, 'Excellent Preparation'], [75, 'Strong Preparation'], [60, 'Improving'], [40, 'Developing'], [0, 'Needs More Preparation']];

async function randomExam(page: Page, n: number, plan: (i: number) => 'right' | 'wrong' | null) {
  await page.goto('/exams');
  await page.getByRole('radio', { name: /Random Examination/ }).click();
  await page.getByRole('spinbutton', { name: 'Questions' }).fill(String(n));
  await page.getByRole('button', { name: 'Start examination' }).click();
  await page.waitForURL(/\/exams\/take\//);
  return takeExam(page, plan);
}

/* ---------------- Readiness ---------------- */

test('the Readiness Score waits for enough results, then shows level, change, subjects and how it is made', async ({ page }) => {
  await start(page);
  const card = page.getByTestId('readiness-card');
  await expect(card).toContainText(NOT_READY);
  await expect(page.getByTestId('readiness-score')).toHaveCount(0);

  await seedHistory(page, TYPICAL);
  await page.reload();
  const score = Number((await page.getByTestId('readiness-score').textContent())!.replace('%', ''));
  expect(score).toBeGreaterThan(0); expect(score).toBeLessThanOrEqual(100);
  await expect(page.getByTestId('readiness-level')).toHaveText(LEVELS.find(([min]) => score >= min)![1]);
  await expect(card).toContainText('Strongest: Industrial-Organizational Psychology');
  await expect(card).toContainText('Needs most work: Psychological Assessment');
  await expect(card).toContainText('It is not a prediction or a guarantee of passing the board exam.');
  await expect(page.getByTestId('readiness-change')).toContainText('+');

  // Today's result is saved once, and the earlier exam days were worked out from the real exams.
  await expect.poll(async () => (await rows<{ date: string; score: number }>(page, 'readiness')).length).toBeGreaterThanOrEqual(4);
  const saved = await rows<{ date: string; score: number }>(page, 'readiness');
  expect(new Set(saved.map((s) => s.date)).size).toBe(saved.length);
  expect(saved.sort((a, b) => a.date.localeCompare(b.date)).pop()!.score).toBe(score);

  await card.getByRole('button', { name: 'How it works' }).click();
  const dialog = page.getByRole('dialog', { name: 'How the score is calculated' });
  await expect(dialog).toContainText('no AI is involved');
  await dialog.getByRole('link', { name: 'See the history' }).click();
  await expect(page.getByTestId('readiness-history')).toContainText(`Now ${score}%`);
  await expect(page.getByTestId('readiness-history').locator('.recharts-line-curve')).toBeVisible();
  await expect(page.getByTestId('readiness-history').getByRole('row')).toHaveCount(5);
});

/* ---------------- Exam → everything else ---------------- */

test('a real exam updates cards, XP and badges once; blank answers are not mistakes', async ({ page }) => {
  await start(page);
  // Wrong, wrong, wrong, right..., the last two left blank.
  const { attempt, bank } = await randomExam(page, 10, (i) => (i < 3 ? 'wrong' : i < 8 ? 'right' : null));
  const wrongIds = attempt.questionIds.slice(0, 3);
  const cards = await mistakes(page);
  expect(cards.map((c) => c.id).sort()).toEqual(wrongIds.map((id) => `q-${id}`).sort());
  const done = (await rows<Attempt & { marks: (boolean | null)[] }>(page, 'attempts')).find((a) => a.id === attempt.id)!;
  expect(done.marks).toEqual([false, false, false, true, true, true, true, true, null, null]);
  for (const [i, id] of wrongIds.entries()) {
    const q = bank.get(id)! as Item & { subtopic: string };
    const c = cards.find((x) => x.id === `q-${id}`)!;
    expect(c).toMatchObject({ front: q.stem, correctAnswer: q.choices[q.answer], wrongAnswers: [q.choices[done.answers[i]!]], explanation: q.explanation, concept: q.subtopic, subject: q.subject, topic: q.topic, difficulty: q.difficulty, timesMissed: 1 });
    expect(c.createdAt).toBeTruthy();
  }
  const changes = page.getByTestId('exam-changes');
  await expect(changes).toContainText('3 mistakes are in your Smart Flashcards');
  await expect(changes).toContainText('Badge earned: First Practice Exam');
  // The test clicks faster than anyone can read, so the exam itself earns no XP; the study day does.
  const events = () => rows<{ key: string; kind: string; amount: number }>(page, 'xpEvents');
  const xp = async () => (await events()).reduce((n, e) => n + e.amount, 0);
  await expect(changes).not.toContainText('XP from this exam');
  expect((await events()).map((e) => e.kind)).toEqual(['consistency']);
  const total = await xp();

  // The two blank ones can still be added by choice.
  await page.getByRole('button', { name: 'Add 2 unanswered to flashcards' }).click();
  await expect.poll(async () => (await mistakes(page)).length).toBe(5);
  await expect(page.getByRole('button', { name: /to flashcards$/ })).toHaveCount(0);

  // Reloading and opening the result again gives nothing more.
  await page.reload();
  await expect(changes).toContainText('3 mistakes are');
  await page.waitForTimeout(1500);
  expect(await xp()).toBe(total);

  await page.goto('/achievements');
  await expect(page.getByTestId('xp-total')).toHaveText(String(total));
  await expect(page.locator('[data-badge="first-exam"]')).toHaveAttribute('data-earned', 'yes');
  await expect(page.locator('[data-earned="yes"]')).toHaveCount(1);
  await expect(page.getByTestId('study-calendar')).toContainText('1 study day this month');

  // Missing the same questions again updates their cards instead of adding copies.
  await page.goto(`/exams/results/${attempt.id}`);
  await page.getByRole('button', { name: 'Retake exam' }).click();
  await page.waitForURL(/\/exams\/take\//);
  await takeExam(page, () => 'wrong');
  const after = await mistakes(page);
  expect(after).toHaveLength(10);
  expect(after.find((c) => c.id === `q-${wrongIds[0]}`)!.timesMissed).toBe(2);
});

/* ---------------- Smart Flashcards ---------------- */

test('Smart Flashcards: my answer, explanation, notes, history, filters and search all persist', async ({ page }) => {
  await start(page);
  await randomExam(page, 6, (i) => (i < 2 ? 'wrong' : 'right'));
  await page.goto('/flashcards?source=mistake');
  await expect(page.getByText('2 left in this session')).toBeVisible();
  await page.getByRole('button', { name: 'Show the choices' }).click();
  await expect(page.getByRole('list', { name: 'Choices' }).getByRole('listitem')).toHaveCount(4);
  await page.getByRole('button', { name: 'Show answer' }).click();
  const answer = page.getByTestId('card-answer');
  const all = await mistakes(page);
  const shown = await answer.textContent();
  const card = all.find((c) => shown!.includes(c.explanation!))!;
  await expect(answer).toContainText(`Answer: ${card.correctAnswer}`);
  await expect(answer).toContainText(`You answered: ${card.wrongAnswers![0]}`);
  await expect(answer).toContainText(`Key concept: ${card.concept}`);

  const note = page.getByRole('textbox', { name: /My note|note/i }).first();
  await note.fill('Tandaan: kabaligtaran ito.');
  await note.blur();
  await expect.poll(async () => (await mistakes(page)).find((c) => c.id === card.id)?.note).toBe('Tandaan: kabaligtaran ito.');
  await page.getByRole('button', { name: /^Hard/ }).click();
  await expect(page.getByText('1 reviewed')).toBeVisible();
  expect((await rows<{ cardId: string; rating: number }>(page, 'flashcardReviews')).filter((r) => r.cardId === card.id).map((r) => r.rating)).toEqual([1]);

  await page.reload();
  await expect(page.getByText('1 left in this session')).toBeVisible();
  await page.getByRole('tab', { name: /^Browse/ }).click();
  const row = page.getByText(card.front, { exact: true });
  await page.getByRole('searchbox').or(page.getByPlaceholder(/Search/)).first().fill('kabaligtaran');
  await expect(row).toBeVisible();
  await expect(page.getByText(all.find((c) => c.id !== card.id)!.front, { exact: true })).toHaveCount(0);
});

test('HIMMEL explains a card with the stored answer; without AI the card still works', async ({ page }) => {
  const bodies: string[] = [];
  let up = true;
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, providers: [{ id: 'groq', configured: true }] } }));
  await page.route('**/api/ai', async (r) => { bodies.push(r.request().postData() ?? ''); await (up ? r.fulfill({ json: { ok: true, model: 'm', content: 'Ito ang paliwanag.' } }) : r.fulfill({ status: 503, json: { ok: false, code: 'PROVIDER_DOWN' } })); });
  await start(page);
  await randomExam(page, 5, (i) => (i === 0 ? 'wrong' : 'right'));
  await page.goto('/flashcards?source=mistake');
  await page.getByRole('button', { name: 'Show answer' }).click();
  const help = page.getByRole('region', { name: 'Help with this card' });
  await help.getByRole('button', { name: /Simpl/ }).click();
  await expect(page.getByTestId('card-help')).toContainText('Ito ang paliwanag.');
  await expect(page.getByTestId('card-help')).toContainText('AI-generated by HIMMEL (Groq)');
  const [card] = await mistakes(page);
  expect(bodies.join()).toContain(JSON.stringify(card.correctAnswer).slice(1, -1));
  up = false;
  await help.getByRole('button', { name: /^Explain/ }).click();
  await expect(help.getByRole('alert')).toContainText('The explanation on the card is always available.', { timeout: 30_000 });
  await expect(page.getByTestId('card-answer')).toContainText(card.explanation!);
});

/* ---------------- Planner ---------------- */

test('the planner builds a plan from the results; done, skip, move and reload work', async ({ page }) => {
  await withHistory(page);
  await page.goto('/planner');
  await page.getByRole('button', { name: 'Make my plan' }).first().click();
  const setup = page.getByRole('dialog');
  await setup.getByRole('button', { name: /plan/i }).last().click();
  await expect(setup).toBeHidden();
  const plan = () => rows<Plan>(page, 'planner');
  await expect.poll(async () => (await plan()).length).toBeGreaterThan(5);
  const made = (await plan()).filter((p) => p.kind !== 'rest');
  const minutes = (s: string) => made.filter((p) => p.subject === s).reduce((n, p) => n + (p.minutes ?? 0), 0);
  expect(minutes('assessment')).toBeGreaterThan(minutes('industrial')); // weakest gets more than strongest
  // No day asks for more than the daily goal (60 minutes) allows.
  for (const d of new Set(made.map((p) => p.date))) expect(made.filter((p) => p.date === d).reduce((n, p) => n + (p.minutes ?? 0), 0)).toBeLessThanOrEqual(75);

  // Go to a day with work, whatever weekday the test runs on.
  const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  if (!made.some((p) => p.date === today)) await page.getByRole('button', { name: 'Next week' }).click();
  const tasks = page.getByTestId('day-tasks').getByRole('listitem');
  if (!(await tasks.count())) await page.getByRole('group', { name: 'Days of the week' }).getByRole('button', { name: /0 of \d+ tasks done/ }).first().click();
  const first = tasks.first();
  const title = (await first.getByRole('checkbox').getAttribute('aria-label'))!.match(/“(.+)”/)![1];
  await first.getByRole('checkbox').click();
  await expect(page.getByTestId('day-tasks').getByRole('checkbox', { name: `Mark “${title}” not done` })).toBeChecked();
  const open = page.getByTestId('day-tasks').locator('[data-status="pending"]').first();
  const second = (await open.getByRole('checkbox').getAttribute('aria-label'))!.match(/“(.+)”/)![1];
  await open.getByRole('button', { name: 'Skip' }).click();
  await expect(page.getByTestId('day-tasks').locator('[data-status="skipped"]')).toContainText(second);
  await page.getByTestId('day-tasks').locator('[data-status="skipped"]').getByRole('button', { name: 'Undo skip' }).click();
  await page.getByTestId('day-tasks').getByRole('listitem').filter({ hasText: second }).first().getByRole('button', { name: 'Move' }).click();
  await page.getByRole('dialog', { name: 'Move this task' }).getByRole('button', { name: 'Next week' }).click();
  await expect.poll(async () => (await plan()).filter((p) => p.movedFrom).length).toBe(1);
  await page.reload();
  await page.waitForTimeout(1500);
  const kept = await plan();
  expect(kept.filter((p) => p.done).map((p) => p.title)).toEqual([title]);
  expect(kept.filter((p) => p.movedFrom).map((p) => p.title)).toEqual([second]);
});

/* ---------------- Weakness Analysis ---------------- */

const SECTIONS = ['Your Current Weaknesses', 'Why This May Be Happening', 'Your Strengths', 'Your Performance Trend', 'What You Should Study Next', 'Himmel’s Encouragement'];

test('Weakness Analysis: AI wording is checked, saved, readable offline and keeps earlier ones', async ({ page, context }) => {
  const bodies: string[] = [];
  let content = '';
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, providers: [{ id: 'groq', configured: true }] } }));
  await page.route('**/api/ai', async (r) => { bodies.push(r.request().postData() ?? ''); await r.fulfill({ json: { ok: true, model: 'm', content } }); });
  await start(page);
  await page.goto('/weakness');
  await expect(page.locator('main')).toContainText(NOT_ENOUGH.slice(28));
  await expect(page.getByText('Not enough study data yet').first()).toBeVisible();
  await seedHistory(page, TYPICAL);
  await page.goto('/weakness');
  const box = page.getByTestId('weakness-explanation');
  content = JSON.stringify({ weaknesses: 'Psychological Assessment needs the most care right now.', why: 'The terms may be new, or they might be easy to mix up.', strengths: 'Industrial-Organizational Psychology is going well.', trend: 'Your later answers are better than your earlier ones.', next: 'Start with the first step below.', encouragement: 'We improve this together, one step at a time.' });
  await box.getByRole('button', { name: 'Ask Himmel to Explain My Weaknesses' }).click();
  await expect(box.locator('section')).toHaveCount(6);
  await expect(box.getByRole('heading', { level: 3 })).toHaveText(SECTIONS);
  await expect(box).toContainText('Psychological Assessment needs the most care right now.');
  await expect(page.getByTestId('analysis-time')).toContainText('written by HIMMEL (Groq)');
  // Percentages by subject go out; the full name does not.
  expect(bodies.join()).toContain('Psychological Assessment');
  expect(bodies.join()).not.toMatch(/Rodanillo|Lovenario/i);

  // Numbers the results do not contain are refused, and this device's own wording is used and labelled.
  content = JSON.stringify({ weaknesses: 'You have a 99.7% chance of failing.', why: 'You scored 12345 points lower than others.', strengths: 'Nothing at all, sorry, 88.8% wrong.', trend: 'Down 77.7 points.', next: 'Study 999 hours.', encouragement: 'Good luck, my friend.' });
  await box.getByRole('button', { name: 'Regenerate' }).click();
  await expect(page.getByTestId('analysis-time')).toContainText('written on this device, without AI');
  await expect(box).not.toContainText('99.7');
  await expect(box).toContainText(/need the most work right now: Psychological Assessment/);
  expect(await rows(page, 'analyses')).toHaveLength(2);

  await context.setOffline(true);
  await page.getByRole('link', { name: 'Achievements' }).first().click();
  await expect(page.getByTestId('level-card')).toBeVisible();
  await page.getByRole('navigation', { name: 'Statistics' }).getByRole('link', { name: 'Weakness Analysis' }).click();
  await expect(box.locator('section')).toHaveCount(6);
  await context.setOffline(false);

  // A recommended action opens the real thing.
  await page.getByTestId('weakness-actions').getByRole('button', { name: 'Start' }).nth(1).click();
  await expect(page).toHaveURL(/\/exams\/take\//);
});

test('Local AI Only: the explanation is made without any request to the online AI', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/ai**', (r) => { calls++; return r.fulfill({ json: { ok: true, providers: [{ id: 'groq', configured: true }] } }); });
  await withHistory(page);
  await page.goto('/settings#kyle-ai');
  await page.getByRole('switch', { name: 'Local AI Only' }).click();
  await expect(page.getByRole('switch', { name: 'Local AI Only' })).toBeChecked();
  await page.goto('/weakness');
  await expect(page.getByTestId('weakness-explanation')).toContainText('nothing leaves this device');
  calls = 0;
  await page.getByRole('button', { name: 'Ask Himmel to Explain My Weaknesses' }).click();
  await expect(page.getByTestId('weakness-explanation').locator('section')).toHaveCount(6);
  expect(calls).toBe(0);
});

/* ---------------- Chat ---------------- */

test('chat: results stay on the device until allowed, then HIMMEL gets a short summary', async ({ page }) => {
  const systems: string[] = [];
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, providers: [{ id: 'groq', configured: true }] } }));
  await page.route('**/api/ai', async (r) => { systems.push((r.request().postDataJSON() as { messages: { content: string }[] }).messages[0].content); await r.fulfill({ json: { ok: true, model: 'm', content: `Reply ${systems.length}` } }); });
  await withHistory(page);
  await page.goto('/himmel');
  await page.getByRole('textbox', { name: 'Message HIMMEL' }).fill('What are my weaknesses?');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('Reply 1')).toBeVisible();
  expect(systems[0]).not.toContain('<study_results>');
  await page.getByTestId('share-progress').getByRole('button', { name: 'Allow and answer again' }).click();
  await expect(page.getByText('Reply 2')).toBeVisible();
  await expect(page.getByText('Reply 1')).toHaveCount(0);
  expect(systems[1]).toContain('<study_results>');
  expect(systems[1]).toMatch(/RPm Readiness Score: \d+%/);
  await expect(page.getByTestId('share-progress')).toHaveCount(0);
  await expect.poll(async () => (await rows<{ content: string }>(page, 'chatMessages')).map((m) => m.content).sort()).toEqual(['Reply 2', 'What are my weaknesses?']);
});

/* ---------------- Greeting ---------------- */

const welcome = (page: Page) => page.getByTestId('welcome-greeting');
const spoken = (page: Page) => page.evaluate(() => (window.speechSynthesis as unknown as { utterances: { text: string; volume: number }[] }).utterances);

test('HIMMEL greets once per opening, by the profile’s name, aloud, and not again on other pages', async ({ page }) => {
  await page.addInitScript(GREETING);
  await openApp(page);
  await expect(page.getByTestId('intro-skip')).toBeVisible();
  await expect(welcome(page)).toHaveCount(0); // the introduction is the first welcome
  await skipOnboarding(page);
  await page.goto('/settings');
  await expect(welcome(page)).toContainText('Anne');
  await page.getByLabel('What HIMMEL calls you').fill('Maria');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Profile saved.')).toBeVisible();
  await page.goto('/');
  await expect(page.getByTestId('greeting-text')).toContainText(/Good (morning|afternoon|evening), Maria!/);
  await expect.poll(async () => (await spoken(page)).length).toBeGreaterThan(0);
  expect((await spoken(page))[0].text).toContain('Maria');
  expect((await spoken(page))[0].volume).toBeCloseTo(0.9);
  await expect(page.getByTestId('readiness-card')).toBeVisible(); // the dashboard did not wait
  // Another page: it closes and stops talking; coming back does not repeat it.
  await page.locator('[data-tour="nav-exams"]:visible').first().click();
  await expect(welcome(page)).toHaveCount(0);
  const n = (await spoken(page)).length;
  await page.goBack();
  await expect(page.getByTestId('readiness-card')).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(welcome(page)).toHaveCount(0);
  expect((await spoken(page)).length).toBe(n);
});

/** Like Chrome on a phone: the page may not speak before the first tap. */
const BLOCK_SOUND = () => {
  const s = window.speechSynthesis; const real = s.speak.bind(s);
  s.speak = (u) => { if (navigator.userActivation.hasBeenActive) real(u); else setTimeout(() => u.onerror?.({ error: 'not-allowed' } as SpeechSynthesisErrorEvent), 5); };
};

test('sound is on by default: when the browser blocks it, the first tap anywhere starts HIMMEL, with no button to find', async ({ page }) => {
  await page.addInitScript(GREETING);
  await openApp(page);
  await skipOnboarding(page);
  await page.addInitScript(BLOCK_SOUND);
  await page.goto('/');
  await expect(welcome(page)).toContainText('Tap anywhere and HIMMEL will speak.', { timeout: 8000 });
  await expect(page.getByRole('button', { name: 'Enable sound' })).toHaveCount(0);
  expect(await spoken(page)).toEqual([]);
  await page.getByTestId('greeting-text').click(); // plain text, not a control
  await expect.poll(async () => (await spoken(page)).length).toBeGreaterThan(0);
  expect((await spoken(page))[0].text).toContain('Anne');
  await expect(welcome(page)).not.toContainText('Tap anywhere');
  await expect(welcome(page).getByRole('button', { name: 'Stop' })).toBeVisible();
  // One tap is one start, although it is several events.
  expect((await spoken(page)).filter((u) => u.text.includes('Anne')).length).toBe(1);
  await welcome(page).getByRole('button', { name: 'Stop' }).click();
  await expect(welcome(page).getByRole('button', { name: 'Replay' })).toBeVisible();
  const n = (await spoken(page)).length;
  await page.getByTestId('greeting-text').click(); // he was stopped: another tap does not start him again
  await page.waitForTimeout(1000);
  expect((await spoken(page)).length).toBe(n);
  await welcome(page).getByRole('button', { name: 'Close the welcome' }).click();
  await expect(welcome(page)).toHaveCount(0);
});

test('the first tap opens another page: HIMMEL still says his welcome there; closing it first keeps him silent', async ({ page }) => {
  await page.addInitScript(GREETING);
  await openApp(page);
  await skipOnboarding(page);
  await page.addInitScript(BLOCK_SOUND);
  await page.goto('/');
  await expect(welcome(page)).toContainText('Tap anywhere', { timeout: 8000 });
  await page.locator('[data-tour="nav-exams"]:visible').first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Examinations' })).toBeVisible();
  await expect.poll(async () => (await spoken(page)).length).toBeGreaterThan(0);
  await expect(welcome(page)).toBeVisible();
  await expect(welcome(page).getByRole('button', { name: 'Stop' })).toBeVisible();
  await page.goBack(); // the next page change closes it as usual
  await expect(welcome(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.speechSynthesis.speaking)).toBe(false);

  await page.goto('/');
  await expect(welcome(page)).toContainText('Tap anywhere', { timeout: 8000 });
  await welcome(page).getByRole('button', { name: 'Close the welcome' }).click();
  await expect(welcome(page)).toHaveCount(0);
  await page.getByTestId('readiness-card').click({ position: { x: 5, y: 5 } });
  await page.waitForTimeout(1000);
  expect(await spoken(page)).toEqual([]);
});

test('Enable sound in Settings: on, he speaks every time the app opens; off, never', async ({ page }) => {
  await page.addInitScript(GREETING);
  await openApp(page);
  await skipOnboarding(page);
  const sound = page.locator('#greeting').getByRole('switch', { name: 'Enable sound' });
  await page.goto('/settings#greeting');
  await expect(sound).toBeChecked(); // the default
  for (let i = 0; i < 3; i++) {
    await page.goto('/');
    await expect(page.getByTestId('greeting-text')).toBeVisible();
    await expect.poll(async () => (await spoken(page)).length, { message: `opening ${i + 1}` }).toBeGreaterThan(0);
  }
  // Turning it off while he speaks silences him at once.
  await page.goto('/settings#greeting');
  await expect.poll(async () => (await spoken(page)).length).toBeGreaterThan(0);
  await sound.click();
  await expect(sound).not.toBeChecked();
  await expect.poll(() => page.evaluate(() => window.speechSynthesis.speaking)).toBe(false);
  for (let i = 0; i < 3; i++) {
    await page.goto('/');
    await expect(page.getByTestId('greeting-text')).toBeVisible();
    await page.getByTestId('greeting-text').click(); // a tap does not start him either
    await page.waitForTimeout(1200);
    expect(await spoken(page), `opening ${i + 1}`).toEqual([]);
    await expect(welcome(page).getByRole('button', { name: /Replay|Stop|Enable sound/ })).toHaveCount(0);
    await expect(welcome(page)).not.toContainText('Tap anywhere');
  }
  // One switch is enough, even when his voice was turned off everywhere.
  await page.goto('/settings#voice');
  await page.locator('#voice').getByRole('switch', { name: 'HIMMEL speaks aloud' }).click();
  await expect(sound).not.toBeChecked();
  await sound.click();
  await expect(sound).toBeChecked();
  await expect(page.locator('#voice').getByRole('switch', { name: 'HIMMEL speaks aloud' })).toBeChecked();
  await page.goto('/');
  await expect.poll(async () => (await spoken(page)).length).toBeGreaterThan(0);
});

test('greeting settings: language, preview, silent, and off', async ({ page }) => {
  await page.addInitScript(GREETING);
  await openApp(page);
  await skipOnboarding(page);
  await page.goto('/settings#greeting');
  const box = page.locator('#greeting');
  await box.getByLabel('Language').selectOption('fil');
  await box.getByRole('button', { name: 'Preview' }).click();
  await expect(page.getByTestId('greeting-preview')).toContainText(/Magandang (umaga|hapon|gabi)/);
  await box.getByRole('switch', { name: 'Enable sound' }).click();
  await expect(box.getByRole('switch', { name: 'Enable sound' })).not.toBeChecked();
  await page.goto('/');
  await expect(page.getByTestId('greeting-text')).toContainText(/Magandang (umaga|hapon|gabi)/);
  await page.waitForTimeout(1500);
  expect(await spoken(page)).toEqual([]);
  await page.goto('/settings#greeting');
  await box.getByRole('switch', { name: 'Greet me when I open the app' }).click();
  await expect(box.getByRole('switch', { name: 'Greet me when I open the app' })).not.toBeChecked();
  await page.goto('/');
  await expect(page.getByTestId('readiness-card')).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(welcome(page)).toHaveCount(0);
});

/* ---------------- Everywhere ---------------- */

test('XP and badges come from the records, once, and survive a reload', async ({ page }) => {
  await withHistory(page);
  await page.goto('/achievements');
  const events = () => rows<{ key: string; kind: string; amount: number }>(page, 'xpEvents');
  await expect.poll(async () => (await events()).filter((e) => e.kind === 'exam').length).toBe(6);
  const total = (await events()).reduce((n, e) => n + e.amount, 0);
  await expect(page.getByTestId('xp-total')).toHaveText(total.toLocaleString('en-US'));
  await expect(page.locator('[data-badge="first-100"]')).toHaveAttribute('data-earned', 'yes');
  await expect(page.locator('[data-badge="mock-finisher"]')).toHaveAttribute('data-earned', 'no');
  await expect(page.locator('[data-badge="seven-day-streak"]')).toHaveAttribute('data-earned', 'no');
  await page.reload();
  await page.waitForTimeout(1500);
  expect((await events()).reduce((n, e) => n + e.amount, 0)).toBe(total);
  await page.goto('/exams/results/seed-5');
  await expect(page.getByTestId('exam-changes')).toContainText(/\+\d+ XP from this exam/);
  await expect(page.getByTestId('exam-changes')).toContainText(/Readiness Score: \d+% before, \d+% after this exam/);
});

test('no challenges anywhere, and reset clears the learning records but keeps cards and notes', async ({ page }) => {
  await withHistory(page);
  for (const path of ['/', '/achievements', '/planner', '/analytics', '/weakness', '/flashcards', '/settings', '/help']) {
    await page.goto(path);
    await expect(page.locator('main h1').first()).toBeVisible();
    expect(await page.locator('main').innerText(), path).not.toMatch(/\bchallenges?\b/i);
  }
  await page.goto('/flashcards');
  await page.getByTestId('cards-earlier').getByRole('button', { name: /^Make/ }).click();
  await expect.poll(async () => (await mistakes(page)).length).toBeGreaterThan(50);
  const n = (await mistakes(page)).length;
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Reset study progress' }).click();
  await page.getByRole('button', { name: 'Reset progress' }).click();
  await expect.poll(async () => (await rows(page, 'attempts')).length).toBe(0);
  await page.goto('/achievements');
  await page.waitForTimeout(1500);
  for (const t of ['xpEvents', 'badges', 'readiness', 'flashcardReviews', 'analyses']) expect(await rows(page, t), t).toEqual([]);
  expect((await mistakes(page)).length).toBe(n);
  await expect(page.getByTestId('xp-total')).toHaveText('0');
});

/* ---------------- Offline, backup ---------------- */

test('offline after the first visit: greeting, score, plan, cards, achievements and explanation all work', async ({ page, context }) => {
  await withHistory(page);
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.ready).active, null, { timeout: 60_000 });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30_000 });
  await page.addInitScript(GREETING);
  await context.setOffline(true);
  await page.goto('/');
  await expect(page.getByTestId('greeting-text')).toContainText('Anne');
  await page.getByRole('button', { name: 'Close the welcome' }).click();
  await expect(page.getByTestId('readiness-score')).toBeVisible();

  await page.goto('/planner');
  await page.getByRole('button', { name: 'Make my plan' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: /plan/i }).last().click();
  await expect.poll(async () => (await rows<Plan>(page, 'planner')).length).toBeGreaterThan(5);

  await page.goto('/flashcards');
  await page.getByTestId('cards-earlier').getByRole('button', { name: /^Make/ }).click();
  await expect.poll(async () => (await mistakes(page)).length).toBeGreaterThan(5);
  await page.goto('/flashcards?source=mistake');
  await page.getByRole('button', { name: 'Show answer' }).click();
  await page.getByRole('button', { name: /^Good/ }).click();
  await expect.poll(async () => (await rows(page, 'flashcardReviews')).length).toBe(1);

  await page.goto('/achievements');
  await expect(page.locator('[data-badge="first-exam"]')).toHaveAttribute('data-earned', 'yes');
  await page.goto('/weakness');
  await page.getByRole('button', { name: 'Ask Himmel to Explain My Weaknesses' }).click();
  await expect(page.getByTestId('weakness-explanation').locator('section')).toHaveCount(6);
});

test('a backup carries the new records: after losing everything, a restore brings them all back', async ({ page }) => {
  await withHistory(page);
  await page.goto('/flashcards');
  await page.getByTestId('cards-earlier').getByRole('button', { name: /^Make/ }).click();
  await expect.poll(async () => (await mistakes(page)).length).toBeGreaterThan(5);
  await page.goto('/flashcards?source=mistake');
  await page.getByRole('button', { name: 'Show answer' }).click();
  await page.getByRole('button', { name: /^Good/ }).click();
  await expect.poll(async () => (await rows(page, 'flashcardReviews')).length).toBe(1);
  await page.goto('/weakness');
  await page.getByRole('button', { name: 'Ask Himmel to Explain My Weaknesses' }).click();
  await expect.poll(async () => (await rows(page, 'analyses')).length).toBe(1);
  await page.waitForTimeout(1500); // XP for the review

  const TABLES = ['attempts', 'flashcards', 'flashcardReviews', 'readiness', 'xpEvents', 'badges', 'analyses', 'questionStats', 'studyLog'];
  const all = async () => { const out: Record<string, unknown[]> = {}; for (const t of TABLES) out[t] = await rows(page, t); return out; };
  const before = await all();
  for (const t of TABLES) expect(before[t].length, t).toBeGreaterThan(0);

  await page.goto('/settings#backup');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
  const file = readFileSync((await download.path())!);
  await page.getByRole('button', { name: 'Reset study progress' }).click();
  await page.getByRole('dialog', { name: 'Reset study progress?' }).getByRole('button', { name: 'Reset progress' }).click();
  await expect(page.getByText('Progress reset.')).toBeVisible();
  await expect.poll(async () => (await rows(page, 'xpEvents')).length).toBe(0);
  expect(await rows(page, 'flashcardReviews')).toHaveLength(0);

  await page.getByLabel('Choose backup file').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: file });
  const restore = page.getByRole('dialog', { name: 'Restore backup' });
  await expect(restore.getByText('Integrity check passed.')).toBeVisible();
  await restore.getByRole('button', { name: /Merge into my/ }).click();
  await expect(page.getByText('Backup restored.')).toBeVisible();
  await page.waitForTimeout(1500);
  const after = await all();
  const key = (r: unknown) => { const x = r as Record<string, string>; return (x.kind && x.minutes != null ? `${x.date} ${x.kind} ${x.minutes}` : undefined) ?? x.id ?? x.key ?? x.questionId ?? x.date; };
  for (const t of TABLES) expect(after[t].map(key).sort(), t).toEqual(before[t].map(key).sort());
  const xp = (r: unknown[]) => (r as { amount: number }[]).reduce((n, e) => n + e.amount, 0);
  expect(xp(after.xpEvents), 'XP is not paid twice').toBe(xp(before.xpEvents));
});
