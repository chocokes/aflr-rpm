import { readFileSync } from 'node:fs';
import { jsPDF } from 'jspdf';
import sharp from 'sharp';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openApp, skipOnboarding } from './helpers';

/** Notes, bookmarks, PDF reports, backup/restore and reviewer import (text, PDF, and OCR on an image). */

test.skip(({ isMobile }) => isMobile, 'covered on desktop');

// An original practice item (not from any PRC exam) used to make the import files.
const ITEM = [
  '1. Which index shows the consistency of scores across two administrations of the same test?',
  'A. Test-retest reliability',
  'B. Content validity',
  'C. Item difficulty',
  'D. Standard error of estimate',
  'Answer: A',
];
const TEXT = [...ITEM, '', '2. In classical test theory, an observed score is the sum of the true score and what?', 'A. Error', 'B. Bias', 'C. Norm', 'D. Percentile', 'Answer: A'].join('\n');

/** All visible text plus the values of form fields (low-confidence candidates open in edit mode). */
const pageText = (page: Page) => page.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll('input, textarea')].map((e) => (e as HTMLInputElement).value)].join('\n'));

async function start(page: Page, path = '/') {
  await openApp(page);
  await skipOnboarding(page);
  if (path !== '/') await page.goto(path);
}

test('notes are saved, searchable, tagged and still there after a reload', async ({ page }) => {
  await start(page, '/notes');
  await page.getByRole('button', { name: 'New note' }).click();
  const dialog = page.getByRole('dialog', { name: 'New note' });
  await dialog.getByLabel('Title').fill('Reliability types');
  await dialog.getByLabel('Note').fill('Test-retest = stability over time; internal consistency = Cronbach alpha.');
  await dialog.getByLabel('Tags (comma-separated)').fill('assessment, reliability');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Reliability types')).toBeVisible();

  await page.reload();
  await expect(page.getByText('Reliability types')).toBeVisible();
  await page.getByLabel('Search notes').fill('cronbach');
  await expect(page.getByText('Reliability types')).toBeVisible();
  await page.getByLabel('Search notes').fill('erikson');
  await expect(page.getByText('Reliability types')).toBeHidden();
  await page.getByLabel('Search notes').fill('');
  await page.getByRole('button', { name: '#reliability' }).click();
  await expect(page.getByText('Reliability types')).toBeVisible();
});

test('a bookmarked lesson appears under Bookmarks and can be removed', async ({ page }) => {
  await start(page, '/lessons/pas-02');
  await page.getByRole('button', { name: 'Bookmark', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Bookmarked' })).toBeVisible();
  await page.goto('/notes?tab=bookmarks');
  await expect(page.getByText('Statistics for Measurement')).toBeVisible();
  await page.getByRole('button', { name: 'Remove bookmark' }).first().click();
  await expect(page.getByText('Statistics for Measurement')).toBeHidden();
});

test('PDF reports download as real PDF files', async ({ page }) => {
  await start(page, '/reports');
  for (const title of ['Progress report', 'Subject performance', 'Study summary (30 days)']) {
    const card = page.getByRole('heading', { name: title }).locator('xpath=ancestor::*[.//button[contains(., "Download PDF")]][1]');
    const [download] = await Promise.all([page.waitForEvent('download'), card.getByRole('button', { name: 'Download PDF' }).click()]);
    const bytes = readFileSync((await download.path())!);
    expect(bytes.subarray(0, 5).toString(), title).toBe('%PDF-');
    expect(bytes.length, title).toBeGreaterThan(2000);
    expect(download.suggestedFilename(), title).toMatch(/\.pdf$/);
  }
});

test('an exam report downloads as a PDF from the results page', async ({ page }) => {
  await start(page, '/exams');
  await page.getByRole('radio', { name: /Random Examination/ }).click();
  await page.getByRole('spinbutton', { name: 'Questions' }).fill('5');
  await page.getByRole('button', { name: 'Start examination' }).click();
  const choices = page.getByRole('radiogroup', { name: 'Answer choices' }).getByRole('radio');
  for (let i = 0; i < 5; i++) {
    await choices.nth(i % 4).click();
    if (i < 4) await page.getByRole('button', { name: /Next/ }).click();
  }
  await page.getByRole('button', { name: /Finish/ }).click();
  await page.getByRole('button', { name: 'Submit now' }).click();
  await expect(page).toHaveURL(/\/exams\/results\//);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /PDF report/ }).click()]);
  const bytes = readFileSync((await download.path())!);
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(bytes.length).toBeGreaterThan(2000);
});

test('backup and restore: plain and encrypted files bring deleted notes back', async ({ page }) => {
  await start(page, '/notes');
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByRole('dialog', { name: 'New note' }).getByLabel('Title').fill('Keep me');
  await page.getByRole('dialog', { name: 'New note' }).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog', { name: 'New note' })).toBeHidden(); // stored
  await expect(page.getByText('Keep me')).toBeVisible();

  for (const passphrase of [null, 'correct horse battery']) {
    await page.goto('/settings#backup');
    const encrypt = page.getByRole('checkbox', { name: /Encrypt with a passphrase/ });
    if (passphrase) {
      await encrypt.check();
      await page.getByLabel('Backup passphrase', { exact: true }).fill(passphrase);
      await page.getByLabel('Repeat backup passphrase').fill(passphrase);
    }
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
    const file = readFileSync((await download.path())!, 'utf8');
    if (passphrase) expect(file).not.toContain('Keep me');
    else expect(file).toContain('Keep me');

    // Lose the note, then restore it from the file.
    await page.goto('/notes');
    await page.getByText('Keep me').click();
    await page.getByRole('dialog', { name: 'Edit note' }).getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('dialog', { name: 'Delete note?' }).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Keep me')).toBeHidden();

    await page.goto('/settings#backup');
    await page.getByLabel('Choose backup file').setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/json', buffer: Buffer.from(file) });
    const restore = page.getByRole('dialog', { name: 'Restore backup' });
    if (passphrase) {
      await restore.getByLabel('Backup passphrase').fill('wrong passphrase');
      await restore.getByRole('button', { name: 'Unlock' }).click();
      await expect(restore.getByRole('alert')).toBeVisible();
      await restore.getByLabel('Backup passphrase').fill(passphrase);
      await restore.getByRole('button', { name: 'Unlock' }).click();
    }
    await expect(restore.getByText('Integrity check passed.')).toBeVisible();
    await restore.getByRole('button', { name: /Merge into my/ }).click();
    await expect(restore).toBeHidden();
    await page.goto('/notes');
    await expect(page.getByText('Keep me')).toBeVisible();
  }
});

async function importFile(page: Page, file: { name: string; mimeType: string; buffer: Buffer }, ocr = false) {
  await page.goto('/import');
  await page.getByLabel('Choose a reviewer file').setInputFiles(file);
  if (ocr) {
    const toggle = page.getByRole('switch', { name: /Read scanned pages and images \(OCR\)/ });
    if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click();
  }
  await page.getByRole('checkbox', { name: /I own this material/ }).check();
  await page.getByRole('button', { name: 'Extract questions' }).click();
}

test('reviewer import: a text file yields questions that can be approved and saved', async ({ page }) => {
  await start(page, '/import');
  await importFile(page, { name: 'reviewer.txt', mimeType: 'text/plain', buffer: Buffer.from(TEXT) });
  await expect(page.getByText(/Found 2 possible questions/)).toBeVisible({ timeout: 30_000 });
  // The question list renders a moment after the summary line.
  await expect.poll(() => pageText(page)).toContain('consistency of scores across two administrations');
  await page.getByRole('button', { name: 'Approve high-confidence' }).click();
  await page.getByRole('button', { name: /Save approved \(2\)/ }).click();
  await expect(page.getByText(/2 questions saved/)).toBeVisible();
});

test('reviewer import: text is extracted from a PDF', async ({ page }) => {
  const doc = new jsPDF();
  doc.setFontSize(11);
  doc.text(TEXT.split('\n'), 15, 20);
  await start(page, '/import');
  await importFile(page, { name: 'reviewer.pdf', mimeType: 'application/pdf', buffer: Buffer.from(doc.output('arraybuffer')) });
  await expect(page.getByText(/Found 2 possible questions/)).toBeVisible({ timeout: 60_000 });
  // The question list renders a moment after the summary line.
  await expect.poll(() => pageText(page)).toContain('Test-retest reliability');
});

test('reviewer import: OCR reads a question from a photo-like image, on the device', async ({ page }) => {
  test.setTimeout(180_000);
  const lines = ITEM.map((l, i) => `<text x="40" y="${70 + i * 52}" font-family="DejaVu Sans" font-size="30" fill="#111">${l}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1500" height="420"><rect width="100%" height="100%" fill="#fbfaf5"/>${lines}</svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();

  const external: string[] = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (!['localhost', '127.0.0.1'].includes(u.hostname) && !u.protocol.startsWith('blob') && !u.protocol.startsWith('data')) external.push(r.url()); });
  await start(page, '/import');
  await importFile(page, { name: 'scan.png', mimeType: 'image/png', buffer: png }, true);
  await expect(page.getByText(/Found 1 possible question/)).toBeVisible({ timeout: 150_000 });
  const text = await pageText(page);
  expect(text).toMatch(/two\s+administrations/);
  expect(text).toMatch(/Test-retest reliability/);
  expect(external, 'OCR runs on the device with self-hosted engine files').toEqual([]);
});
