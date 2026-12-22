import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import sharp from 'sharp';
import type { Page } from '@playwright/test';
import { rows, type Item } from './db';
import { expect, test } from './fixtures';
import { openApp, skipOnboarding } from './helpers';

/** Reviewer import, flashcards, notes, bookmarks, lessons, profile and settings, checked against the database. */

test.skip(({ isMobile }) => isMobile, 'covered on desktop; phone layouts are in layout-audit');
test.describe.configure({ timeout: 240_000 });

async function start(page: Page, path = '/') { await openApp(page); await skipOnboarding(page); if (path !== '/') await page.goto(path); }

// Original practice items (not from any PRC exam).
const Q1 = ['1. Which index shows the consistency of scores across two administrations of the same test?', 'A. Content validity', 'B. Test-retest reliability', 'C. Item difficulty', 'D. Standard error of estimate', 'Answer: B'];
const Q2 = ['2. In classical test theory, an observed score is the sum of the true score and what?', 'A. Error', 'B. Bias', 'C. Norm', 'D. Percentile', 'Answer: A'];
const TEXT = [...Q1, '', ...Q2].join('\n');
type Upload = { name: string; mimeType: string; buffer: Buffer };
const txt = (name: string, text: string): Upload => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });

async function upload(page: Page, file: Upload) {
  await page.goto('/import');
  await page.getByLabel('Choose a reviewer file').setInputFiles(file);
  await page.getByRole('checkbox', { name: /I own this material/ }).check();
  await page.getByRole('button', { name: 'Extract questions' }).click();
}
const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
async function docx(lines: string[]) {
  const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${lines.map((l) => `<w:p><w:r><w:t xml:space="preserve">${xml(l)}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`);
  return z.generateAsync({ type: 'nodebuffer' });
}
async function pptx(slides: string[][]) {
  const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>');
  z.file('ppt/presentation.xml', '<?xml version="1.0"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>');
  slides.forEach((lines, i) => z.file(`ppt/slides/slide${i + 1}.xml`, `<?xml version="1.0"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody>${lines.map((l) => `<a:p><a:r><a:t>${xml(l)}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`));
  return z.generateAsync({ type: 'nodebuffer' });
}
const candidate = (page: Page, n: number) => page.locator('li.glass-soft').filter({ has: page.getByText(`#${n}`, { exact: true }) });
const saved = async (page: Page) => (await rows<Item & { importId?: string; page?: number; references: string[] }>(page, 'questions')).filter((q) => q.source === 'import');

test('reviewer import reads Word and PowerPoint files, with page numbers', async ({ page }) => {
  await start(page);
  await upload(page, { name: 'reviewer.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: await docx([...Q1, '', ...Q2]) });
  await expect(page.getByText(/Found 2 possible questions/)).toBeVisible({ timeout: 60_000 });
  await upload(page, { name: 'slides.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: await pptx([Q1, Q2]) });
  await expect(page.getByText(/Found 2 possible questions in 2 pages/)).toBeVisible({ timeout: 60_000 });
  const recs = await rows<{ fileName: string; candidateList: { stem: string; answer: number; choices: string[]; page: number }[] }>(page, 'imports');
  expect(recs).toHaveLength(2);
  for (const r of recs) expect(r.candidateList.map((c) => c.choices[c.answer]), r.fileName).toEqual(['Test-retest reliability', 'Error']);
  expect(recs.find((r) => r.fileName === 'slides.pptx')!.candidateList.map((c) => c.page)).toEqual([1, 2]);
});

test('reviewer import reads a JPG photo on the device', async ({ page }) => {
  const lines = Q1.map((l, i) => `<text x="40" y="${70 + i * 52}" font-family="DejaVu Sans" font-size="30" fill="#111">${l}</text>`).join('');
  const buffer = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1500" height="420"><rect width="100%" height="100%" fill="#fbfaf5"/>${lines}</svg>`)).jpeg({ quality: 88 }).toBuffer();
  await start(page);
  await upload(page, { name: 'photo.jpg', mimeType: 'image/jpeg', buffer });
  // Cancel works while the photo is being read, and the same file can then be read.
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Import cancelled.' })).toBeVisible({ timeout: 5_000 });
  await page.getByRole('button', { name: 'Extract questions' }).click();
  await expect(page.getByText(/Found 1 possible question/)).toBeVisible({ timeout: 150_000 });
  expect(await rows(page, 'imports')).toHaveLength(1);
});

test('files that cannot be read say why, and leave nothing behind', async ({ page }) => {
  await start(page);
  const pdf = Buffer.from(new jsPDF().output('arraybuffer'));
  const cases: [Upload, RegExp][] = [
    [{ name: 'empty.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(0) }, /“empty\.pdf” is empty/],
    [{ name: 'program.exe', mimeType: 'application/octet-stream', buffer: Buffer.from([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0]) }, /not a supported file|not supported|supported/i],
    [{ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([pdf.subarray(0, 60), Buffer.from('garbage')]) }, /damaged|could not|corrupt|cannot|invalid/i],
    [{ name: 'broken.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from([0x50, 0x4b, 3, 4, 1, 2, 3, 4, 5, 6, 7, 8]) }, /damaged|could not|corrupt|cannot|not a/i],
    [{ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]) }, /damaged|could not|corrupt|cannot/i],
    [txt('huge.txt', 'a'.repeat(5 * 1024 * 1024 + 10)), /too large \(limit 5 MB/],
  ];
  for (const [file, message] of cases) {
    await upload(page, file);
    const alert = page.getByRole('alert').filter({ hasText: /./ });
    await expect(alert, file.name).toContainText(message, { timeout: 40_000 });
    test.info().annotations.push({ type: file.name, description: await alert.innerText() });
    await expect(page.getByRole('button', { name: 'Extract questions' }), `${file.name}: can try again`).toBeEnabled();
  }
  expect(await rows(page, 'imports')).toHaveLength(0);
});

test('a corrected import saves the marked answer, once, and stays saved', async ({ page }) => {
  await start(page);
  await upload(page, txt('reviewer.txt', TEXT));
  await expect(page.getByText(/Found 2 possible questions/)).toBeVisible({ timeout: 30_000 });

  // Empty the choice before the correct one: the key must still point at "Test-retest reliability".
  const first = candidate(page, 1);
  const edit = first.getByRole('button', { name: 'Edit' });
  // Wait for the card itself: "Found 2" can appear a moment before the list.
  await expect(edit.or(first.getByRole('textbox', { name: 'Choice A' })).first()).toBeVisible({ timeout: 30_000 });
  if (await edit.count()) await edit.click();
  await first.getByRole('textbox', { name: 'Choice A' }).fill('');
  await first.getByLabel('Subject').selectOption('assessment');
  await first.getByLabel('Difficulty').selectOption('easy');
  await first.getByRole('checkbox', { name: 'I checked the answer is correct' }).check();
  await first.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('button', { name: /Save approved \(1\)/ }).click(); // at once, before the autosave runs
  await expect(page.getByText(/1 questions saved/)).toBeVisible();
  const [q] = await saved(page);
  expect(q.choices).toEqual(['Test-retest reliability', 'Item difficulty', 'Standard error of estimate']);
  expect(q.choices[q.answer]).toBe('Test-retest reliability');
  expect(q).toMatchObject({ subject: 'assessment', difficulty: 'easy', status: 'VERIFIED', page: 1 });

  await page.waitForTimeout(700);
  await page.reload();
  await expect(candidate(page, 1).getByText('Saved', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Save approved \(0\)/ }).click();
  await expect(page.getByText('Approve some questions first.')).toBeVisible();
  expect(await saved(page)).toHaveLength(1);

  // An edit made just before leaving the page is kept.
  const second = candidate(page, 2);
  if (await second.getByRole('button', { name: 'Edit' }).count()) await second.getByRole('button', { name: 'Edit' }).click();
  await second.getByLabel('Explanation (optional)').fill('True score plus error.');
  await page.getByRole('link', { name: 'Subjects' }).first().click();
  await expect.poll(async () => (await rows<{ candidateList: { explanation: string }[] }>(page, 'imports'))[0].candidateList[1].explanation).toBe('True score plus error.');
});

test('import history, duplicates, delete and re-import', async ({ page }) => {
  await start(page);
  await upload(page, txt('reviewer.txt', TEXT));
  await expect(page.getByText(/Found 2 possible questions/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Approve high-confidence' }).click();
  await page.getByRole('button', { name: /Save approved \(2\)/ }).click();
  await expect(page.getByText(/2 questions saved/)).toBeVisible();

  await upload(page, txt('same-again.txt', TEXT));
  await expect(page.getByText(/already in your saved questions/).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/already in your saved questions/)).toHaveCount(2);
  await page.goto('/import');
  await expect(page.getByText('reviewer.txt')).toBeVisible();
  await expect(page.getByText('same-again.txt')).toBeVisible();

  // Deleting goes back to the list without restarting the app.
  await page.getByText('reviewer.txt').first().click();
  await expect(page).toHaveURL(/id=/);
  await page.evaluate(() => { (window as unknown as { __alive: boolean }).__alive = true; });
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('dialog', { name: 'Delete this import?' }).getByRole('button', { name: 'Delete import' }).click();
  await page.getByRole('dialog', { name: 'Also delete saved questions?' }).getByRole('button', { name: 'Delete them too' }).click();
  await expect(page.getByText('Import deleted.')).toBeVisible();
  await expect(page.getByLabel('Choose a reviewer file')).toBeAttached();
  expect(await page.evaluate(() => (window as unknown as { __alive?: boolean }).__alive), 'the app was not reloaded').toBe(true);
  expect((await rows<{ fileName: string }>(page, 'imports')).map((r) => r.fileName)).toEqual(['same-again.txt']);
  expect(await saved(page)).toHaveLength(0);

  await upload(page, txt('reviewer.txt', TEXT));
  await expect(page.getByText(/Found 2 possible questions/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/already in your saved questions/)).toHaveCount(0);
});

test('flashcards: create, edit, bookmark, move, filter by deck, keyboard, delete', async ({ page }) => {
  await start(page, '/flashcards');
  const tab = (name: RegExp) => page.getByRole('tab', { name });
  await tab(/Create/).click();
  await page.getByLabel('Front (question / term)').fill('Cronbach alpha');
  await page.getByLabel('Back (answer / definition)').fill('Internal consistency');
  await page.locator('#fc-sub').selectOption('assessment');
  await page.getByRole('button', { name: 'Add card' }).click();
  await expect(page.getByText('Card added')).toBeVisible();

  await tab(/Browse/).click();
  await page.getByPlaceholder(/^Search questions, answers/).fill('Cronbach alpha');
  const mine = page.locator('.glass').filter({ has: page.getByRole('button', { name: 'Edit card' }) }).last();
  await mine.getByRole('button', { name: 'Edit card' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit card' });
  await expect(dialog.getByLabel(/^Front/)).toBeFocused();
  await dialog.getByLabel(/^Back/).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' of the items', { delay: 20 });
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Internal consistency of the items')).toBeVisible();
  await mine.getByRole('button', { name: 'Bookmark this card' }).click();
  await expect(mine.getByRole('button', { name: 'Remove bookmark' })).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/notes?tab=bookmarks');
  await expect(page.getByText('Cronbach alpha')).toBeVisible();
  await page.goto('/flashcards');
  await tab(/Browse/).click();
  await page.getByLabel('Status').selectOption('bookmarked');
  await expect(page.getByRole('button', { name: 'Edit card' })).toHaveCount(1);

  // Previous/next look at cards without rating them.
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await tab(/Review/).click();
  const front = page.locator('.flip-face').first();
  const one = await front.innerText();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(front).not.toHaveText(one, { useInnerText: true });
  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(front).toHaveText(one, { useInnerText: true });
  await expect(page.getByText('0 reviewed')).toBeVisible();

  // The subject filter changes the cards under review.
  const filters = page.locator('[aria-label="Filter cards"]');
  await filters.getByLabel(/^Subject/).selectOption('abnormal');
  const due = (await rows<{ subject?: string; due: string }>(page, 'flashcards')).filter((c) => c.subject === 'abnormal').length;
  await expect(page.getByText(`${due} left in this session`)).toBeVisible();
  await expect(front).toContainText('Abnormal');

  // Keyboard only: a focused button does its own job.
  await page.getByRole('button', { name: 'Show answer' }).focus();
  await page.keyboard.press('Enter');
  const hard = page.getByRole('button', { name: /^Hard/ });
  await hard.focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('1 reviewed')).toBeVisible();
  await expect.poll(async () => (await rows<{ kind: string; questions?: number }>(page, 'studyLog')).find((l) => l.kind === 'flashcards')?.questions).toBe(1);

  await filters.getByLabel(/^Subject/).selectOption('all');
  await tab(/Browse/).click();
  await page.getByPlaceholder(/^Search questions, answers/).fill('Cronbach alpha');
  await mine.getByRole('button', { name: 'Delete card' }).click();
  await page.getByRole('dialog', { name: 'Delete this card?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('button', { name: 'Edit card' })).toHaveCount(0);
  expect(await rows(page, 'bookmarks'), 'its bookmark goes with it').toHaveLength(0);
});

test('notes can be typed on a real keyboard, tagged, filtered, edited and deleted', async ({ page }) => {
  await start(page, '/notes');
  const write = async (title: string, body: string, tags: string) => {
    await page.getByRole('button', { name: 'New note' }).click();
    const d = page.getByRole('dialog', { name: 'New note' });
    await expect(d.getByLabel('Title')).toBeFocused();
    await page.keyboard.type(title, { delay: 25 });
    await d.getByLabel('Note').click();
    await page.keyboard.type(body, { delay: 25 });
    await d.getByLabel('Tags (comma-separated)').click();
    await page.keyboard.type(tags, { delay: 25 });
    await d.getByRole('button', { name: 'Save' }).click();
    await expect(d).toBeHidden();
  };
  await write('Reliability', 'Consistency of scores', 'assessment, reliability');
  await write('Erikson', 'Eight stages', 'developmental');
  const notes = await rows<{ title: string; body: string; tags: string[] }>(page, 'notes');
  expect(notes.map(({ title, body, tags }) => ({ title, body, tags })).sort((a, b) => b.title.localeCompare(a.title))).toEqual([
    { title: 'Reliability', body: 'Consistency of scores', tags: ['assessment', 'reliability'] }, { title: 'Erikson', body: 'Eight stages', tags: ['developmental'] }]);

  await page.getByRole('button', { name: '#reliability' }).click();
  await expect(page.getByText('Eight stages')).toBeHidden();
  await page.getByText('Consistency of scores').click();
  const d = page.getByRole('dialog', { name: 'Edit note' });
  await expect(d.getByLabel('Tags (comma-separated)')).toHaveValue('assessment, reliability');
  await d.getByLabel('Note').fill('Consistency of scores over time');
  await d.getByRole('button', { name: 'Save' }).click();
  await expect(d).toBeHidden();
  await page.reload();
  await expect(page.getByText('Consistency of scores over time')).toBeVisible();
  await page.getByText('Eight stages').click();
  await page.getByRole('dialog', { name: 'Edit note' }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog', { name: 'Delete note?' }).getByRole('button', { name: 'Cancel' }).click();
  expect(await rows(page, 'notes'), 'Cancel deletes nothing').toHaveLength(2);
  await page.getByRole('dialog', { name: 'Edit note' }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog', { name: 'Delete note?' }).getByRole('button', { name: 'Delete' }).click();
  await expect.poll(async () => (await rows(page, 'notes')).length).toBe(1);
});

test('all four subjects open, and a completed lesson counts on every screen', async ({ page }) => {
  await start(page);
  const lessons = await rows<{ id: string; subject: string; title: string; order: number }>(page, 'lessons');
  const subjects = [...new Set(lessons.map((l) => l.subject))];
  expect(subjects.sort()).toEqual(['abnormal', 'assessment', 'developmental', 'industrial']);
  for (const s of subjects) {
    const mine = lessons.filter((l) => l.subject === s).sort((a, b) => a.order - b.order);
    await page.goto(`/subjects/${s}`);
    await expect(page.locator('main a[href^="/lessons/"]'), s).toHaveCount(mine.length);
    await page.locator('main a[href^="/lessons/"]').first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(mine[0].title);
    await page.getByRole('button', { name: 'Mark complete' }).click();
    await expect(page.getByRole('button', { name: 'Completed' })).toBeVisible();
    await page.goto(`/subjects/${s}`);
    await expect(page.getByLabel('Completed'), s).toHaveCount(1);
  }
  await page.goto('/');
  for (const s of subjects) await expect(page.locator(`main a[href="/subjects/${s}"]`).first()).toContainText(`1/${lessons.filter((l) => l.subject === s).length}`);
  await page.goto('/lessons/pas-01');
  await page.getByRole('button', { name: 'Completed' }).click();
  await expect(page.getByRole('button', { name: 'Mark complete' })).toBeVisible();
});

test('profile, exam date, language and goals are kept; numbers can be retyped', async ({ page }) => {
  await start(page, '/settings');
  await page.getByLabel('Full name').fill('Test Examinee');
  await page.getByLabel('What HIMMEL calls you').fill('Tess');
  const day = new Date(Date.now() + 30 * 86_400_000);
  const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  await page.getByLabel('Board exam date (optional)').fill(iso);
  await page.getByRole('button', { name: /^Save/ }).first().click();
  const goal = page.getByLabel('Daily questions');
  await goal.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace');
  await page.keyboard.type('30');
  await expect(goal).toHaveValue('30');
  await page.getByLabel(/^HIMMEL's language/).selectOption('fil');
  await expect.poll(async () => (await rows<{ dailyGoalQuestions: number; language: string }>(page, 'settings'))[0]).toMatchObject({ dailyGoalQuestions: 30, language: 'fil' });
  await page.goto('/');
  await expect(page.getByText(/Good (morning|afternoon|evening), Tess/)).toBeVisible();
  await expect(page.getByText(/^30days$/)).toBeVisible();
  await expect(page.getByText('0/30')).toBeVisible();
});

test('reset progress keeps notes; deleting everything needs the typed word and clears the device', async ({ page }) => {
  await start(page, '/lessons/pas-01');
  await page.getByRole('button', { name: 'Mark complete' }).click();
  await page.goto('/notes');
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByRole('dialog', { name: 'New note' }).getByLabel('Title').fill('Keep me');
  await page.getByRole('dialog', { name: 'New note' }).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog', { name: 'New note' })).toBeHidden(); // stored
  await expect(page.getByText('Keep me')).toBeVisible();
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Reset study progress' }).click();
  await page.getByRole('dialog', { name: 'Reset study progress?' }).getByRole('button', { name: 'Reset progress' }).click();
  await expect(page.getByText('Progress reset.')).toBeVisible();
  expect(await rows(page, 'lessonProgress')).toHaveLength(0);
  expect(await rows(page, 'notes')).toHaveLength(1);

  await page.getByRole('button', { name: 'Delete all data on this device' }).click();
  const erase = page.getByRole('dialog', { name: 'Delete everything?' });
  await expect(erase.getByRole('button', { name: 'Delete everything' })).toBeDisabled();
  await erase.getByLabel('Type DELETE to confirm').click();
  await page.keyboard.type('DELETE', { delay: 30 });
  await erase.getByRole('button', { name: 'Delete everything' }).click();
  await expect(page.getByTestId('intro-skip')).toBeVisible({ timeout: 60_000 });
  expect(await rows(page, 'notes')).toHaveLength(0);
});
