import type { Browser, Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { expect, test } from './fixtures';
import { GREETING, MOCK_SPEECH, skipOnboarding } from './helpers';
import { seedHistory, TYPICAL } from './seed';

/**
 * Looks at every screen at the sizes of real phones, foldables, tablets, laptops and monitors and
 * reports what a person would notice: text running over a button, buttons on top of each other or
 * covered, labels spilling out, words cut off, anything leaving the screen (fixtures/layout-audit.js).
 *
 * Phone and tablet heights are what is left under the browser's address bar, where layouts are
 * tightest. This is Chromium with emulated sizes: it does not replace trying the real devices.
 */
const AUDIT = fileURLToPath(new URL('./fixtures/layout-audit.js', import.meta.url));

type Size = [name: string, width: number, height: number];
const DEVICES: Record<string, { touch: boolean; sizes: Size[] }> = {
  'phones held upright': { touch: true, sizes: [
    ['small phone (iPhone SE 1st gen)', 320, 454], ['Galaxy Z Fold, closed', 344, 740], ['Android 360, address bar', 360, 651], ['iPhone SE', 375, 553],
    ['iPhone 14/15/16', 390, 664], ['Pixel / Galaxy', 412, 785], ['iPhone Pro Max', 440, 760], ['large Android phone', 480, 900],
    ['iPhone SE, installed app', 375, 667], ['iPhone 13/14, installed app', 390, 844], ['iPhone 15 Pro Max, installed app', 430, 932], ['Android compact', 360, 800], ['Android standard', 393, 873], ['Android large', 432, 960],
  ] },
  'phones held sideways': { touch: true, sizes: [
    ['iPhone SE 1st gen, sideways', 568, 232], ['Android 360, sideways', 740, 300], ['iPhone SE, sideways', 667, 331], ['iPhone 14/15/16, sideways', 844, 340], ['iPhone Pro Max, sideways', 956, 390],
  ] },
  'tablets and foldables': { touch: true, sizes: [
    ['Galaxy Z Fold, open', 673, 760], ['small Android tablet', 600, 880], ['iPad mini', 744, 1026], ['iPad', 820, 1090], ['iPad Pro 13', 1032, 1290],
    ['small Android tablet, sideways', 960, 520], ['iPad mini, sideways', 1133, 650], ['iPad, sideways', 1180, 730], ['iPad Pro 13, sideways', 1376, 945], ['iPad half screen', 507, 730], ['iPad slide over', 375, 1050],
    ['iPad mini, installed app', 768, 1024], ['iPad Air, installed app', 820, 1180], ['iPad Pro, installed app', 1024, 1366], ['Android tablet', 800, 1280],
  ] },
  'laptops and monitors': { touch: false, sizes: [
    ['small laptop', 1280, 585], ['laptop 1366', 1366, 633], ['laptop 1440', 1440, 780], ['Windows laptop 150 %', 1536, 730], ['Full HD', 1920, 945], ['1440p monitor', 2560, 1300], ['half a Full HD screen', 960, 945], ['narrow window', 500, 700],
    ['small laptop, full screen', 1280, 720], ['laptop 1366, full screen', 1366, 768], ['Full HD, full screen', 1920, 1080], ['1440p, full screen', 2560, 1440],
  ] },
};

const REPLY = [
  'If you’d like to hear my full introduction again, you can replay it in Settings, under HIMMEL AI, with the button called Replay Introduction, whenever you want to.', '',
  '| Theorist | Theory | Stages | Key concepts |', '|---|---|---|---|', '| Jean Piaget | Cognitive development | Sensorimotor, preoperational, concrete operational, formal operational | Schemas, assimilation, accommodation |', '',
  'Last line after the table.',
].join('\n');

const REVIEWER = [1, 2, 3].map((i) => `${i}. Which statement about test-retest reliability number ${i} is the most accurate one?\nA. It measures the consistency of scores over time\nB. It measures internal consistency only\nC. It is a kind of validity\nD. It needs two different raters\nAnswer: A\n`).join('\n');

async function start(browser: Browser, touch: boolean, first: Size) {
  const context = await browser.newContext({ viewport: { width: first[1], height: first[2] }, isMobile: touch, hasTouch: touch, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const w = window as unknown as { __aflrLaunchMinMs: number; __mockSpeechScale: number; __mockNoWordTiming: boolean };
    w.__aflrLaunchMinMs = 0; w.__mockSpeechScale = 40; w.__mockNoWordTiming = true;
  });
  await page.addInitScript({ path: MOCK_SPEECH });
  await page.addInitScript({ path: AUDIT });
  // Layout only: the portrait stands in for the 3D figure, in the same box.
  await page.route('**/himmel/avatar.json*', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { providers: [{ id: 'groq', configured: true }] } }));
  await page.route('**/api/ai', (r) => r.fulfill({ json: { ok: true, model: 'test-double', content: REPLY } }));
  return page;
}

for (const [group, { touch, sizes }] of Object.entries(DEVICES)) {
  test.describe(`layout on ${group}`, () => {
    test.describe.configure({ timeout: 420_000 });
    test.beforeEach(({}, info) => { test.skip(info.project.name !== 'desktop', 'sizes are set per test'); });

    /** Opens a screen once and looks at it at every size of the group. */
    const auditor = (page: Page) => {
      const found = new Map<string, string[]>();
      return {
        async look(screen: string, opts: { hitTest?: boolean } = {}) {
          await expect(page.getByTestId('toast'), 'short messages have gone').toHaveCount(0, { timeout: 15_000 });
          for (const [device, width, height] of sizes) {
            await page.setViewportSize({ width, height });
            await page.waitForTimeout(400); // longer than the layout transitions (0.25 s)
            const defects = await page.evaluate((o) => (window as unknown as { __layoutAudit: (o: object) => string[] }).__layoutAudit(o), opts);
            for (const d of defects) found.set(`${screen}: ${d}`, [...(found.get(`${screen}: ${d}`) ?? []), `${device} ${width}×${height}`]);
            if (defects.length) await page.screenshot({ path: test.info().outputPath(`${screen.replace(/\W+/g, '-')}-${width}x${height}.png`) });
          }
          await page.setViewportSize({ width: sizes[0][1], height: sizes[0][2] });
        },
        done() { expect([...found].map(([d, at]) => `${d}  [${at.join('; ')}]`)).toEqual([]); },
      };
    };
    const ready = async (page: Page) => {
      await expect(page.locator('main')).not.toHaveText(/^\s*(Loading(…|\.\.\.)?)?\s*$/, { timeout: 15_000 });
      await page.waitForTimeout(400);
    };

    test('introduction, walkthrough and every page', async ({ browser }) => {
      const page = await start(browser, touch, sizes[0]);
      const a = auditor(page);
      await page.goto('/');
      await expect(page.getByTestId('kyle-intro')).toBeVisible();
      await a.look('introduction');
      await page.getByTestId('intro-skip').click();
      await page.getByTestId('walkthrough').waitFor();
      await page.waitForTimeout(400);
      await a.look('walkthrough', { hitTest: false });
      await page.getByTestId('tour-skip').click();
      await page.getByTestId('walkthrough').waitFor({ state: 'detached' });
      for (const path of ['/', '/subjects', '/subjects/assessment', '/lessons/pas-02', '/exams', '/flashcards', '/weakness', '/analytics', '/achievements', '/planner', '/notes', '/import', '/reports', '/review', '/settings', '/help', '/no-such-page']) {
        await page.goto(path);
        await ready(page);
        await a.look(path);
      }
      await page.context().close();
      a.done();
    });

    test('with a study history: greeting, readiness, plan, cards, statistics, explanation', async ({ browser }) => {
      const page = await start(browser, touch, sizes[0]);
      const a = auditor(page);
      await page.goto('/');
      await skipOnboarding(page);
      await seedHistory(page, TYPICAL);
      await page.goto('/');
      await expect(page.getByTestId('toast')).toBeVisible(); // the badges earned by the history, said once
      await page.addInitScript(GREETING);
      await page.goto('/');
      await expect(page.getByTestId('welcome-greeting')).toBeVisible();
      await expect(page.getByTestId('readiness-score')).toBeVisible();
      await a.look('dashboard with greeting');
      await page.getByRole('button', { name: 'Close the welcome' }).click();
      await a.look('dashboard');
      await page.getByRole('button', { name: 'How it works' }).click();
      await a.look('how readiness works', { hitTest: false });
      await page.keyboard.press('Escape');
      const go = async (path: string) => { await page.goto(path); await ready(page); const close = page.getByRole('button', { name: 'Close the welcome' }); if (await close.isVisible()) await close.click(); };
      await go('/planner');
      await page.getByRole('button', { name: 'Make my plan' }).first().click();
      await a.look('plan preferences', { hitTest: false });
      await page.getByRole('dialog').getByRole('button', { name: /plan/i }).last().click();
      await expect(page.getByRole('dialog')).toBeHidden();
      await page.getByRole('button', { name: 'Next week' }).click();
      await a.look('planner with a plan');
      await go('/flashcards');
      await page.getByTestId('cards-earlier').getByRole('button', { name: /^Make/ }).click();
      await expect(page.getByTestId('cards-earlier')).toBeHidden();
      await go('/flashcards?source=mistake');
      await page.getByRole('button', { name: 'Show answer' }).click();
      await a.look('flashcard, answer');
      await page.getByRole('tab', { name: /^Browse/ }).click();
      await a.look('flashcards, browse');
      await go('/weakness');
      await page.getByRole('button', { name: 'Ask Himmel to Explain My Weaknesses' }).click();
      await expect(page.getByTestId('weakness-explanation').locator('section')).toHaveCount(6);
      await a.look('weakness, explained');
      for (const path of ['/achievements', '/analytics']) { await go(path); await a.look(`${path} with history`); }
      await page.context().close();
      a.done();
    });

    test('HIMMEL’s chat: empty, answering, speaking in 3D view, settings', async ({ browser }) => {
      const page = await start(browser, touch, sizes[0]);
      const a = auditor(page);
      await page.goto('/');
      await skipOnboarding(page);
      await page.goto('/himmel');
      await ready(page);
      await a.look('chat, empty');
      await page.getByRole('textbox', { name: 'Message HIMMEL' }).fill('Introduce the settings, please.');
      await page.getByRole('button', { name: 'Send message' }).click();
      await expect(page.getByText('Last line after the table.')).toBeAttached();
      await a.look('chat, answered');
      await page.getByTestId('kyle-listen').last().click();
      await expect(page.getByTestId('kyle-speech-state').first()).toHaveAttribute('data-state', 'speaking');
      await a.look('chat, speaking');
      if ((await page.getByTestId('kyle-panel').count()) === 0) await page.getByTestId('chat-stage-toggle').click();
      await expect(page.getByTestId('kyle-panel')).toBeVisible();
      await a.look('chat, speaking, 3D view');
      await page.getByTestId('chat-options-toggle').click();
      await a.look('chat, settings open', { hitTest: false });
      await page.context().close();
      a.done();
    });

    test('examinations: choosing, answering, navigator, submitting, results, reviewer', async ({ browser }) => {
      const page = await start(browser, touch, sizes[0]);
      const a = auditor(page);
      await page.goto('/');
      await skipOnboarding(page);
      await page.goto('/exams');
      await page.getByRole('radio', { name: /Random Examination/ }).click();
      await page.getByRole('spinbutton', { name: 'Questions' }).fill('5');
      await page.getByRole('spinbutton', { name: 'Time limit (min)' }).fill('');
      await page.getByRole('button', { name: 'Start examination' }).click();
      const choices = page.getByRole('radiogroup', { name: 'Answer choices' }).getByRole('radio');
      await expect(choices.first()).toBeVisible();
      await choices.first().click();
      await page.getByRole('button', { name: 'Mark for review' }).click();
      await a.look('exam question');
      await page.getByRole('button', { name: 'Submit', exact: true }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.waitForTimeout(300);
      await a.look('exam, submit?', { hitTest: false });
      await page.getByRole('button', { name: 'Submit now' }).click();
      await expect(page).toHaveURL(/\/exams\/results\//);
      await ready(page);
      await a.look('exam results');
      for (const path of ['/weakness', '/analytics', '/reports', '/']) {
        await page.goto(path);
        await ready(page);
        await a.look(`${path} after an exam`);
      }
      // A reviewer's extracted questions, waiting to be checked.
      await page.goto('/import');
      await page.getByLabel('Choose a reviewer file').setInputFiles({ name: 'assessment-reviewer-with-a-rather-long-file-name.txt', mimeType: 'text/plain', buffer: Buffer.from(REVIEWER) });
      await page.getByRole('checkbox', { name: /I own this material/ }).check();
      await page.getByRole('button', { name: 'Extract questions' }).click();
      await expect(page.getByText(/Found 3 possible questions/)).toBeVisible({ timeout: 30_000 });
      await a.look('reviewer import, extracted');
      await page.goto('/exams');
      await page.getByRole('radio', { name: /Reviewer Import/ }).click();
      await page.waitForTimeout(300);
      await a.look('reviewer exam setup');
      await page.context().close();
      a.done();
    });
  });
}
