// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { bestBrowser, detect, type BrowserSignals } from './detect';

const themeInit = readFileSync('public/theme-init.js', 'utf8');

/** Does the head script, run as the browser would, hold the launch screen back? */
function heldBack(s: BrowserSignals): boolean {
  delete document.documentElement.dataset.browser;
  const nav = { userAgent: s.ua, maxTouchPoints: s.touchPoints ?? 0, userAgentData: s.brands && { brands: s.brands.map((brand) => ({ brand })) }, brave: s.brave ? {} : undefined };
  new Function('navigator', 'matchMedia', themeInit)(nav, (q: string) => ({ matches: !!s.standalone && q === '(display-mode: standalone)' }));
  return document.documentElement.dataset.browser === 'ask';
}
afterEach(() => { delete document.documentElement.dataset.browser; });

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const IPAD_OLD = 'Mozilla/5.0 (iPad; CPU OS 12_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko)';
const WEBVIEW = 'Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.122 Mobile Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)';
const CHROME_BRANDS = ['Not/A)Brand', 'Chromium', 'Google Chrome'];

// [what it is, signals, id, name]
const BROWSERS: [string, BrowserSignals, string, string?][] = [
  // Google Chrome
  ['Chrome on Android', { ua: `${ANDROID} Chrome/126.0.0.0 Mobile Safari/537.36`, brands: CHROME_BRANDS, touchPoints: 5 }, 'chrome-android', 'Google Chrome'],
  ['Chrome on an Android tablet', { ua: `${ANDROID} Chrome/126.0.0.0 Safari/537.36`, brands: CHROME_BRANDS, touchPoints: 5 }, 'chrome-android'],
  ['older Chrome on Android, no brand list', { ua: 'Mozilla/5.0 (Linux; Android 8.1.0; SM-J701F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/80.0.3987.99 Mobile Safari/537.36' }, 'chrome-android'],
  ['Chrome on Windows', { ua: `${WINDOWS} Chrome/126.0.0.0 Safari/537.36`, brands: CHROME_BRANDS }, 'chrome-computer'],
  ['Chrome on Windows with a touch screen', { ua: `${WINDOWS} Chrome/126.0.0.0 Safari/537.36`, brands: CHROME_BRANDS, touchPoints: 10 }, 'chrome-computer'],
  ['Chrome on a Mac', { ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36', brands: CHROME_BRANDS }, 'chrome-mac'],
  ['Chrome on a Chromebook', { ua: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36', brands: CHROME_BRANDS }, 'chrome-computer'],
  ['Chrome on iPhone', { ua: `${IPHONE} CriOS/126.0.6478.108 Mobile/15E148 Safari/604.1`, touchPoints: 5 }, 'chrome-iphone', 'Google Chrome'],
  ['Chrome on iPad asking for desktop pages', { ua: `${MAC} CriOS/126 Version/11.1.1 Safari/605.1.15`, touchPoints: 5 }, 'chrome-ipad'],
  // Safari
  ['Safari on iPhone', { ua: `${IPHONE} Version/17.5 Mobile/15E148 Safari/604.1`, touchPoints: 5 }, 'safari-iphone', 'Safari'],
  ['Safari on iPad (says Macintosh)', { ua: `${MAC} Version/17.5 Safari/605.1.15`, touchPoints: 5 }, 'safari-ipad'],
  ['Safari on an older iPad', { ua: `${IPAD_OLD} Version/12.1.2 Mobile/15E148 Safari/604.1`, touchPoints: 5 }, 'safari-ipad'],
  ['Safari on a Mac', { ua: `${MAC} Version/17.5 Safari/605.1.15`, touchPoints: 0 }, 'safari-mac'],
  // Installed app: on iPhone it has no "Safari/" token, like any web view
  ['installed on iPhone', { ua: `${IPHONE} Mobile/15E148`, touchPoints: 5, standalone: true }, 'installed-iphone'],
  ['installed with Edge on Windows', { ua: `${WINDOWS} Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0`, brands: ['Chromium', 'Microsoft Edge'], standalone: true }, 'installed-computer'],
  // Facebook and Messenger
  ['Facebook on Android', { ua: `${WEBVIEW} [FB_IAB/FB4A;FBAV/470.0.0.40.84;]`, brands: ['Android WebView', 'Chromium'] }, 'facebook-android', 'Facebook'],
  ['Facebook on Android (2019)', { ua: 'Mozilla/5.0 (Linux; Android 10; Pixel 3a Build/QQ2A.191125.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/78.0.3904.108 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/250.0.0.14.241;]' }, 'facebook-android'],
  ['Facebook on iPhone', { ua: `${IPHONE} Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.36.100;FBBV/610;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5]` }, 'facebook-iphone'],
  ['Facebook on iPad', { ua: `Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0;FBDV/iPad13,4;FBMD/iPad]` }, 'facebook-ipad'],
  ['an iPhone app running on an iPad', { ua: `Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0;FBDV/iPhone14,5;FBMD/iPhone]` }, 'facebook-ipad'],
  ['Messenger on Android', { ua: `${WEBVIEW} [FB_IAB/MESSENGER;FBAV/465.0.0.44.108;]` }, 'messenger-android', 'Messenger'],
  ['Messenger on Android (Orca)', { ua: `${WEBVIEW} [FB_IAB/Orca-Android;FBAV/465.0.0.44.108;]` }, 'messenger-android'],
  ['Messenger on iPhone', { ua: `${IPHONE} Mobile/15E148 [FBAN/MessengerForiOS;FBAV/465.0.0.40.109;FBDV/iPhone14,5]` }, 'messenger-iphone', 'Messenger'],
  ['Messenger Lite on iPhone', { ua: `${IPHONE} Mobile/15E148 [FBAN/MessengerLiteForiOS;FBAV/465.0]` }, 'messenger-iphone'],
  // Other embedded browsers
  ['Instagram on Android', { ua: `${WEBVIEW} Instagram 337.0.0.35.102 Android (34/14; 450dpi)` }, 'embedded-android', 'Instagram'],
  ['Instagram on iPhone', { ua: `${IPHONE} Mobile/15E148 Instagram 337.0.0.26.98 (iPhone14,5; iOS 17_5)` }, 'embedded-iphone', 'Instagram'],
  ['TikTok on Android', { ua: `${WEBVIEW} musical_ly_2023405030 JsSdk/1.0 NetType/WIFI Channel/googleplay BytedanceWebview/d8a21c6` }, 'embedded-android', 'TikTok'],
  ['LINE on iPhone', { ua: `${IPHONE} Mobile/15E148 Safari Line/14.8.0` }, 'embedded-iphone', 'LINE'],
  ['the Google app on iPhone', { ua: `${IPHONE} GSA/320.0.646 Mobile/15E148 Safari/604.1` }, 'embedded-iphone', 'the Google app'],
  ['an unknown app on Android', { ua: WEBVIEW }, 'embedded-android', 'another app'],
  ['an unknown app on Android that hides "wv"', { ua: `${ANDROID} Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36` }, 'embedded-android'],
  ['an unknown app on Android, by its brands', { ua: `${ANDROID} Chrome/126.0.0.0 Mobile Safari/537.36`, brands: ['Android WebView', 'Chromium'] }, 'embedded-android'],
  ['an unknown app on iPhone', { ua: `${IPHONE} Mobile/15E148` }, 'embedded-iphone', 'another app'],
  ['an unknown app on iPad', { ua: MAC, touchPoints: 5 }, 'embedded-ipad'],
  // Other browsers
  ['Edge on Windows', { ua: `${WINDOWS} Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0`, brands: ['Chromium', 'Microsoft Edge'] }, 'other-computer', 'Microsoft Edge'],
  ['Edge on Android', { ua: `${ANDROID} Chrome/126.0.0.0 Mobile Safari/537.36 EdgA/126.0.0.0` }, 'other-android', 'Microsoft Edge'],
  ['Edge on iPhone', { ua: `${IPHONE} Version/17.0 EdgiOS/126.0.2592.86 Mobile/15E148 Safari/605.1.15` }, 'other-iphone', 'Microsoft Edge'],
  ['Samsung Internet', { ua: `${ANDROID} SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36`, brands: ['Samsung Internet', 'Chromium'] }, 'other-android', 'Samsung Internet'],
  ['Opera on Android', { ua: `${ANDROID} Chrome/125.0.0.0 Mobile Safari/537.36 OPR/83.0.0.0` }, 'other-android', 'Opera'],
  ['Firefox on Windows', { ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0' }, 'other-computer', 'Firefox'],
  ['Firefox on Android', { ua: 'Mozilla/5.0 (Android 14; Mobile; rv:127.0) Gecko/127.0 Firefox/127.0' }, 'other-android', 'Firefox'],
  ['Firefox on iPhone', { ua: `${IPHONE} FxiOS/127.0 Mobile/15E148 Safari/605.1.15` }, 'other-iphone', 'Firefox'],
  ['Brave on Windows (Chrome’s user agent)', { ua: `${WINDOWS} Chrome/126.0.0.0 Safari/537.36`, brands: ['Not/A)Brand', 'Chromium', 'Brave'], brave: true }, 'other-computer', 'Brave'],
  ['Brave on iPhone (Safari’s user agent)', { ua: `${IPHONE} Version/17.5 Mobile/15E148 Safari/604.1`, brave: true }, 'other-iphone', 'Brave'],
  ['DuckDuckGo on Android', { ua: `${ANDROID} Chrome/126.0.0.0 Mobile DuckDuckGo/5 Safari/537.36` }, 'other-android', 'DuckDuckGo'],
  ['DuckDuckGo on iPhone', { ua: `${IPHONE} Version/17.5 Mobile/15E148 Safari/604.1 Ddg/17.5` }, 'other-iphone', 'DuckDuckGo'],
  ['UC Browser', { ua: 'Mozilla/5.0 (Linux; U; Android 13; en-US; CPH2467) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/100.0.4896.58 UCBrowser/13.7.0.1318 Mobile Safari/537.36' }, 'other-android', 'UC Browser'],
  ['plain Chromium (Chrome’s user agent, no Chrome brand)', { ua: `${WINDOWS} Chrome/126.0.0.0 Safari/537.36`, brands: ['Not/A)Brand', 'Chromium'] }, 'other-computer', 'Chromium'],
  ['an unknown Chromium browser with a token of its own', { ua: `${ANDROID} Chrome/126.0.0.0 Mobile Safari/537.36 NewBrowser/1.0` }, 'other-android', 'this browser'],
  ['an unknown iPhone browser with a token of its own', { ua: `${IPHONE} Version/17.5 Mobile/15E148 Safari/604.1 NewBrowser/1.0` }, 'other-iphone', 'this browser'],
  ['nothing at all', { ua: '' }, 'other-computer', 'this browser'],
];

describe('browser detection', () => {
  it.each(BROWSERS)('%s', (_what, signals, id, name) => {
    const info = detect(signals);
    expect(info.id).toBe(id);
    if (name) expect(info.name).toBe(name);
    expect(info.recommended).toBe(/^(chrome|safari|installed)-/.test(id));
    expect(info.inApp).toBe(/^(facebook|messenger|embedded)-/.test(id));
  });

  it.each(BROWSERS)('the head script agrees before the first paint: %s', (_what, signals) => {
    expect(heldBack(signals)).toBe(!detect(signals).recommended);
  });

  it('names the right browser to open', () => {
    expect(bestBrowser({ platform: 'android', device: 'android' })).toBe('Google Chrome');
    expect(bestBrowser({ platform: 'ios', device: 'ipad' })).toBe('Safari');
    expect(bestBrowser({ platform: 'desktop', device: 'computer' })).toBe('Google Chrome');
    expect(bestBrowser({ platform: 'desktop', device: 'mac' })).toBe('Safari or Google Chrome');
  });
});
