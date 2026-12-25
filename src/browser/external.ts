/**
 * Opening AFLR RPm in the device's real browser, as far as each platform allows.
 *
 * Android: an "intent:" link, documented by Google (https://developer.chrome.com/docs/android/intents):
 * scheme and package name Google Chrome, and browser_fallback_url is where Chrome-based browsers go
 * when it cannot be opened. Apps with their own browser window decide themselves whether they
 * follow it, and a web page is never told what happened.
 *
 * iPhone and iPad: Apple documents no address that opens Safari from a web page inside another
 * app, so none is tried. Computers have none either. There, the button copies the link and shows
 * the steps.
 */
import type { BrowserInfo } from './detect';

const CHROME_PACKAGE = 'com.android.chrome';
/** Added to the address when a browser reports that Chrome could not be opened. */
export const FALLBACK_HASH = '#open-in-browser';

/** The Subjects page of this site: https://aflr-rpm.netlify.app/subjects on the live site. */
export const subjectsUrl = (origin = window.location.origin) => `${origin}/subjects`;

export function chromeIntentUrl(target: string, fallback: string): string {
  const { host, pathname, protocol } = new URL(target);
  return `intent://${host}${pathname}#Intent;scheme=${protocol.replace(':', '')};package=${CHROME_PACKAGE};S.browser_fallback_url=${encodeURIComponent(fallback)};end`;
}

/** The link that asks Android to open Chrome; null where no documented way exists. */
export function externalLink(info: BrowserInfo, loc: Pick<Location, 'origin' | 'href'> = window.location): string | null {
  if (info.platform !== 'android') return null;
  // Falls back to this very page (only the part after # changes), so nothing on it is lost.
  return chromeIntentUrl(subjectsUrl(loc.origin), loc.href.replace(/#.*$/, '') + FALLBACK_HASH);
}

/** Copies text; false when this browser does not let the page do it. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* not allowed, or not supported: the older way */ }
  const field = document.createElement('textarea');
  field.value = text;
  field.readOnly = true;
  field.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px';
  document.body.appendChild(field);
  const back = document.activeElement as HTMLElement | null;
  try {
    field.select();
    field.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch { return false; } finally {
    field.remove();
    back?.focus?.({ preventScroll: true });
  }
}
