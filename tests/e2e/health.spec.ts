import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openApp, skipOnboarding } from './helpers';

/** Every page: no console error, no failed request, no broken picture, no unhandled rejection, and no link that leads nowhere. */

test.describe.configure({ timeout: 240_000 });

const PAGES = ['/', '/subjects', '/subjects/abnormal', '/subjects/developmental', '/subjects/industrial', '/subjects/assessment', '/lessons/dev-01', '/lessons/pas-12',
  '/exams', '/exams?mode=reviewer-import', '/flashcards', '/himmel', '/weakness', '/analytics', '/achievements', '/planner', '/notes', '/import', '/reports', '/review', '/settings', '/help'];

function watch(page: Page) {
  const problems: string[] = [];
  let where = '/';
  // The AI gateway is a Netlify function: the local preview server does not have it, so its status check fails here by design.
  const gateway = (url: string) => /\/api\/(ai|tts)/.test(url);
  // Known warnings that are not faults of the app: software graphics, a computer without WebGPU, and a deprecation notice inside @react-three/fiber.
  const known = /GPU stall|WebGL|GL Driver|No available adapters|THREE\.Clock: This module has been deprecated/i;
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !gateway(m.location().url) && !(m.type() === 'warning' && known.test(m.text()))) problems.push(`${where} · console ${m.type()}: ${m.text().slice(0, 300)}`); });
  page.on('requestfailed', (r) => { if (!gateway(r.url()) && r.failure()?.errorText !== 'net::ERR_ABORTED') problems.push(`${where} · request failed: ${r.url()} ${r.failure()?.errorText}`); });
  page.on('response', (r) => { if (r.status() >= 400 && !gateway(r.url())) problems.push(`${where} · HTTP ${r.status()}: ${r.url()}`); });
  return { problems, at: (p: string) => { where = p; } };
}

test('every page opens from its address without console errors, failed requests, broken pictures or unhandled rejections', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __rejections: string[] }; w.__rejections = [];
    addEventListener('unhandledrejection', (e) => w.__rejections.push(String((e.reason as Error)?.message ?? e.reason)));
  });
  const { problems, at } = watch(page);
  await openApp(page); await skipOnboarding(page);
  const links = new Set<string>();
  for (const p of PAGES) {
    at(p);
    await page.goto(p);
    await expect(page.locator('h1, h2').first(), p).toBeVisible();
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(400);
    await expect(page.getByText('Page not found'), p).toHaveCount(0);
    const state = await page.evaluate(() => ({
      rejections: (window as unknown as { __rejections: string[] }).__rejections,
      broken: [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.src).map((i) => i.src),
      links: [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].filter((a) => a.origin === location.origin && !a.hasAttribute('download')).map((a) => a.pathname + a.search),
    }));
    for (const r of state.rejections) problems.push(`${p} · unhandled rejection: ${r}`);
    for (const b of state.broken) problems.push(`${p} · broken picture: ${b}`);
    for (const l of state.links) links.add(l);
  }
  expect(problems).toEqual([]);

  // Follow every different link found above (one address per page is enough; query strings only preselect things).
  const targets = [...new Set([...links].map((l) => l.split('?')[0]))].filter((l) => !PAGES.includes(l));
  test.info().annotations.push({ type: 'links', description: `${links.size} addresses, ${targets.length} further pages` });
  for (const l of targets) {
    at(l);
    await page.goto(l);
    await expect(page.locator('h1, h2').first(), l).toBeVisible();
    await expect(page.getByText('Page not found'), l).toHaveCount(0);
  }
  expect(problems).toEqual([]);
});

test('an unknown address shows the Not Found page with a way back', async ({ page }) => {
  await openApp(page); await skipOnboarding(page);
  await page.goto('/no/such/page');
  await expect(page.getByText(/page not found/i).first()).toBeVisible();
  await page.getByRole('link', { name: /dashboard|home/i }).first().click();
  await expect(page).toHaveURL(/\/$/);
});

test('every file that the installed app needs is served', async ({ request, baseURL, isMobile }) => {
  test.skip(isMobile, 'same files on every device');
  const sw = await (await request.get('/sw.js')).text();
  const urls = [...sw.matchAll(/url:"([^"]+)"/g)].map((m) => m[1]);
  expect(urls.length).toBeGreaterThan(80);
  const manifest = await (await request.get('/manifest.webmanifest')).json() as { icons: { src: string }[]; screenshots?: { src: string }[]; shortcuts?: { url: string }[] };
  const all = [...urls, ...manifest.icons.map((i) => i.src), ...(manifest.screenshots ?? []).map((i) => i.src), '/robots.txt'];
  const bad: string[] = [];
  for (const u of all) {
    const r = await request.get(new URL(u, `${baseURL}/`).href);
    // A missing file would come back as the app's index.html with status 200, so the type is checked too.
    if (!r.ok() || (!/\.html$/.test(u) && (r.headers()['content-type'] ?? '').includes('text/html'))) bad.push(`${u} ${r.status()} ${r.headers()['content-type']}`);
  }
  expect(bad).toEqual([]);
});
