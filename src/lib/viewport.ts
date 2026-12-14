/**
 * Viewport measurements for full-height pages (HIMMEL chat), published as CSS variables on
 * <html> so layouts never rely on guessed pixel heights:
 *
 *   --top-bar-h          height of the sticky top bar (includes the safe-area top inset)
 *   --bottom-nav-space   room taken by the mobile bottom navigation (0.75rem when there is none;
 *                        not reserved while the keyboard is open, when the navigation is hidden)
 *   --app-h              visible viewport height while the on-screen keyboard is open
 *                        (otherwise the CSS default, 100dvh)
 *   html[data-keyboard="open"]  while the on-screen keyboard is open
 *
 * Keyboards: Chrome on Android resizes the page (viewport meta interactive-widget=
 * resizes-content), so 100dvh shrinks by itself. Safari on iOS only shrinks the *visual*
 * viewport, which is why the visual viewport height is used while the keyboard is open. The
 * keyboard is detected as "an editable field has focus and the visible height is more than
 * 120px below the height measured while nothing editable had focus" (per orientation).
 */
import { useEffect } from 'react';

const KEYBOARD_MIN_PX = 120;

function editableFocused(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') return !/^(checkbox|radio|range|button|submit|reset|file|color|image)$/i.test((el as HTMLInputElement).type);
  return false;
}

export function useAppViewport(topBar: React.RefObject<HTMLElement | null>, bottomNav: React.RefObject<HTMLElement | null>, navShown: boolean) {
  // Top bar and bottom navigation heights.
  useEffect(() => {
    const root = document.documentElement.style;
    const update = () => {
      const top = topBar.current?.getBoundingClientRect().height ?? 0;
      root.setProperty('--top-bar-h', `${Math.round(top)}px`);
      const nav = navShown ? bottomNav.current : null;
      if (!nav) { root.setProperty('--bottom-nav-space', '0.75rem'); return; }
      const rect = nav.getBoundingClientRect();
      // Hidden while the keyboard is open (CSS stops reserving its room then): keep the last
      // height, so the layout is right the moment the keyboard closes.
      if (rect.height === 0 || getComputedStyle(nav).display === 'none') return;
      // The nav floats 0.5rem above the bottom edge; keep a 0.5rem gap above it.
      root.setProperty('--bottom-nav-space', `${Math.round(rect.height + 16)}px`);
    };
    update();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    if (topBar.current) ro?.observe(topBar.current);
    if (navShown && bottomNav.current) ro?.observe(bottomNav.current);
    window.addEventListener('resize', update);
    return () => { ro?.disconnect(); window.removeEventListener('resize', update); };
  }, [topBar, bottomNav, navShown]);

  // On-screen keyboard.
  useEffect(() => {
    const html = document.documentElement;
    let base = 0;
    let width = window.innerWidth;
    const update = () => {
      const vv = window.visualViewport;
      if (vv && vv.scale > 1.05) return; // pinch-zoomed: leave the layout alone
      const h = vv ? vv.height : window.innerHeight;
      if (window.innerWidth !== width) { width = window.innerWidth; base = 0; } // rotation
      const focused = editableFocused();
      // The height with no keyboard: measured whenever nothing editable has focus.
      if (!focused || base === 0) base = h;
      const open = focused && base - h > KEYBOARD_MIN_PX;
      if (open) {
        html.dataset.keyboard = 'open';
        html.style.setProperty('--app-h', `${Math.round(h)}px`);
        // iOS may pan the page to reveal the field; the layout already fits, so pan back.
        if (vv && vv.offsetTop > 0 && window.scrollY > 0) window.scrollTo(0, 0);
      } else {
        delete html.dataset.keyboard;
        html.style.removeProperty('--app-h');
      }
    };
    update();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    document.addEventListener('focusin', update);
    // Focus moving between fields fires focusout then focusin; check after the move settles.
    const onOut = () => setTimeout(update, 60);
    document.addEventListener('focusout', onOut);
    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', onOut);
      delete html.dataset.keyboard;
      html.style.removeProperty('--app-h');
    };
  }, []);
}
