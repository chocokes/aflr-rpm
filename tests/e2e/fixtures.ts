import { test as base, expect } from '@playwright/test';

/**
 * Every test runs under the production security headers (vite preview applies netlify.toml).
 * This fixture fails a test if the page reports a Content-Security-Policy violation or throws an
 * uncaught error, so a header change that breaks a feature cannot pass unnoticed.
 */
export const test = base.extend<{ allowPageErrors: boolean; guard: void }>({
  /** For tests that break something on purpose. */
  allowPageErrors: [false, { option: true }],
  guard: [async ({ page, allowPageErrors }, use) => {
    // Skip the launch screen's minimum time (10 s first launch, 5 s after); launch-screen tests opt back in with REAL_LAUNCH.
    await page.addInitScript(() => { if (!('__aflrLaunchMinMs' in window)) (window as unknown as { __aflrLaunchMinMs: number }).__aflrLaunchMinMs = 0; });
    // No welcome greeting (it speaks and moves the page down); its own tests opt back in with GREETING.
    await page.addInitScript(() => { if (!('__aflrNoGreeting' in window)) (window as unknown as { __aflrNoGreeting: boolean }).__aflrNoGreeting = true; });
    const problems: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error' && /Content Security Policy|Refused to (load|execute|connect|apply|create|frame)/i.test(m.text())) problems.push(m.text());
    });
    page.on('pageerror', (e) => { if (!allowPageErrors) problems.push(`Uncaught: ${e.message}`); });
    await use();
    expect(problems, 'CSP violations or uncaught page errors').toEqual([]);
  }, { auto: true }],
});

export { expect };
