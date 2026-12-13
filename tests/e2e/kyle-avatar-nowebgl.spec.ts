import { expect, test } from '@playwright/test';
import { openApp, skipOnboarding } from './helpers';

// A browser without WebGL: the 3D avatar must fall back honestly.
test.use({ launchOptions: { args: ['--disable-webgl', '--disable-3d-apis'] } });

test('falls back to the 2D portrait and says why', async ({ page, isMobile }) => {
  test.skip(isMobile, 'covered on desktop');
  await openApp(page);
  await skipOnboarding(page);
  await page.goto('/settings');
  await expect(page.locator('#avatar [data-avatar-mode="2d"]')).toBeVisible();
  await expect(page.locator('#avatar')).toContainText('WebGL unavailable');
});
