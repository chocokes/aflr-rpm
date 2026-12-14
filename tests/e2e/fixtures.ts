import { test as base, expect } from '@playwright/test';

/**
 * Every test runs under the production security headers (vite preview applies netlify.toml).
 * This fixture fails a test if the page reports a Content-Security-Policy violation or throws an
 * uncaught error, so a header change that breaks a feature cannot pass unnoticed.
 */
export const test = base.extend<{ guard: void }>({
  guard: [async ({ page }, use) => {
    const problems: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error' && /Content Security Policy|Refused to (load|execute|connect|apply|create|frame)/i.test(m.text())) problems.push(m.text());
    });
    page.on('pageerror', (e) => problems.push(`Uncaught: ${e.message}`));
    await use();
    expect(problems, 'CSP violations or uncaught page errors').toEqual([]);
  }, { auto: true }],
});

export { expect };
