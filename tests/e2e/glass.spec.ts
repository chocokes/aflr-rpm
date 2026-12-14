import { expect, test } from './fixtures';
import { MOCK_SPEECH, skipOnboarding } from './helpers';

/**
 * Guards the glassmorphism design system: panels must really be frosted (backdrop blur), the
 * ambient light behind them must not be painted over, and the active navigation item must use
 * the luminous gradient. Visual review itself is done on screenshots (docs/TESTING_REPORT.md).
 */
test.describe('glass design system', () => {
  test.skip(({ isMobile }) => isMobile, 'checked at explicit sizes below');

  for (const colorScheme of ['dark', 'light'] as const) {
    test(`${colorScheme}: frosted panels over visible ambient light`, async ({ browser }) => {
      const context = await browser.newContext({ colorScheme, viewport: { width: 1280, height: 800 } });
      const page = await context.newPage();
      await page.addInitScript({ path: MOCK_SPEECH });
      await page.goto('/');
      await skipOnboarding(page);
      await expect(page.getByText('FUTURE ANNE FRANCINE LOVENARIO RODANILLO, RPm.')).toBeVisible();

      const style = await page.evaluate(() => {
        const css = (el: Element, pseudo?: string) => getComputedStyle(el, pseudo);
        const sidebar = document.querySelector('aside')!;
        const hero = document.querySelector('[data-tour="dashboard-hero"]')!;
        const active = document.querySelector('aside a[aria-current="page"] .nav-active');
        return {
          dark: document.documentElement.classList.contains('dark'),
          sidebarBlur: css(sidebar).backdropFilter,
          heroBlur: css(hero).backdropFilter,
          bodyBg: css(document.body).backgroundColor,
          ambientBase: css(document.body, '::before').backgroundImage,
          ambientOrbs: css(document.body, '::after').backgroundImage,
          activeFill: active ? css(active).backgroundImage : null,
        };
      });
      expect(style.dark).toBe(colorScheme === 'dark');
      expect(style.sidebarBlur).toMatch(/blur\(\d+px\)/);
      expect(style.heroBlur).toMatch(/blur\(\d+px\)/);
      // An opaque body background would hide the ambient layers (z-index -1) completely.
      expect(style.bodyBg).toBe('rgba(0, 0, 0, 0)');
      expect(style.ambientBase).toContain('radial-gradient');
      expect(style.ambientOrbs).toContain('radial-gradient');
      expect(style.activeFill).toContain('linear-gradient');
      await page.screenshot({ path: test.info().outputPath(`dashboard-${colorScheme}.png`) });
      await context.close();
    });
  }

  test('phone: floating translucent bottom navigation with a luminous active item', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await page.addInitScript({ path: MOCK_SPEECH });
    await page.goto('/');
    await skipOnboarding(page);
    const nav = page.getByRole('navigation', { name: 'Primary' }).filter({ visible: true });
    const s = await nav.evaluate((el) => {
      const c = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { position: c.position, blur: c.backdropFilter, gapBelow: innerHeight - r.bottom, activeFill: getComputedStyle(el.querySelector('a[aria-current="page"] .nav-active')!).backgroundImage };
    });
    expect(s.position).toBe('fixed');
    expect(s.blur).toMatch(/blur\(\d+px\)/);
    expect(s.gapBelow).toBeGreaterThan(0); // floats above the screen edge
    expect(s.activeFill).toContain('linear-gradient');
    await context.close();
  });
});
