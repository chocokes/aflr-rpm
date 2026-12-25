/**
 * Which browser is the app running in, and does it keep study progress reliably?
 *
 * Google Chrome and Safari are recognised by the exact shape of their user agent: nothing may
 * stand between or after their own tokens. Every other browser built on the same engines adds a
 * token of its own ("Edg/", "SamsungBrowser/", "OPR/", "CriOS/", "[FB_IAB/…]"), so an unknown one
 * is never taken for Chrome or Safari. Where the user agent alone cannot tell, features decide:
 * the browser's own brand list (Chromium, Brave), touch points (an iPad says it is a Mac), and the
 * installed-app display mode (an installed iPhone app has no "Safari/" token at all).
 *
 * public/theme-init.js makes the same yes/no decision before the first paint; detect.test.ts runs
 * both on the same list of browsers so they cannot drift apart.
 *
 * What cannot be told apart from a web page: Safari's own sheet inside other iPhone apps
 * (SFSafariViewController) sends Safari's user agent, and so do a few browsers that copy Chrome's
 * or Safari's completely. They count as Chrome or Safari.
 */
export type BrowserKind = 'chrome' | 'safari' | 'installed' | 'messenger' | 'facebook' | 'embedded' | 'other';
export type Platform = 'android' | 'ios' | 'desktop';
export type Device = 'iphone' | 'ipad' | 'android' | 'mac' | 'computer';

export interface BrowserInfo {
  kind: BrowserKind;
  platform: Platform;
  device: Device;
  /** For people: "Google Chrome", "Facebook", "Samsung Internet". */
  name: string;
  /** Google Chrome, Safari or the installed app: no recommendation is shown. */
  recommended: boolean;
  /** Inside another app's window. */
  inApp: boolean;
  /** Stable key for the saved record, for example "chrome-android" or "facebook-iphone". */
  id: string;
}

export interface BrowserSignals {
  ua: string;
  /** navigator.userAgentData.brands (Chromium browsers only). */
  brands?: string[];
  touchPoints?: number;
  /** Opened from the home screen or desktop as an installed app. */
  standalone?: boolean;
  /** navigator.brave exists. */
  brave?: boolean;
}

const MESSENGER = /\b(?:FBAN|FB_IAB)\/(?:Messenger|Orca)/i;
const FACEBOOK = /\bFBAN\/|\bFBAV\/|\bFB_IAB\//;
/** Other apps that open links in a window of their own. */
const APPS: [string, RegExp][] = [
  ['Instagram', /\bInstagram\b/],
  ['Threads', /\bBarcelona\b/],
  ['TikTok', /musical_ly|BytedanceWebview|\bTikTok\b/i],
  ['X (Twitter)', /\bTwitter/],
  ['WhatsApp', /\bWhatsApp\//],
  ['Telegram', /\bTelegram/],
  ['Viber', /\bViber\//],
  ['LINE', /\bLine\/\d/],
  ['WeChat', /\bMicroMessenger\//],
  ['KakaoTalk', /\bKAKAOTALK\b/i],
  ['Snapchat', /\bSnapchat\b/],
  ['Pinterest', /\bPinterest\b/],
  ['LinkedIn', /\bLinkedInApp\b/],
  ['Discord', /\bDiscord\b/],
  ['the Google app', /\bGSA\//],
];
/** Browsers that are neither Google Chrome nor Safari, for their names only. */
const BROWSERS: [string, RegExp][] = [
  ['Microsoft Edge', /\bEdg(?:e|A|iOS)?\//],
  ['Opera', /\bOPR\/|\bOPT\/|\bOPiOS\/|\bOPX\/|\bOpera\b/],
  ['Samsung Internet', /\bSamsungBrowser\//],
  ['Firefox', /\bFirefox\/|\bFxiOS\/|\bFocus\/|\bKlar\//],
  ['Brave', /\bBrave\b/],
  ['DuckDuckGo', /\bDuckDuckGo\/|\bDdg\//],
  ['UC Browser', /\bUC ?Browser\b|\bUBrowser\/|\bUCWEB/],
  ['Mi Browser', /\bMiuiBrowser\//],
  ['Huawei Browser', /\bHuaweiBrowser\//],
  ['the phone’s built-in browser', /\bHeyTapBrowser\/|\bVivoBrowser\/|\bRealmeBrowser\//],
  ['Phoenix', /\bPHX\/|\bPhoenix\//],
  ['Yandex Browser', /\bYaBrowser\//],
  ['Vivaldi', /\bVivaldi\//],
  ['QQ Browser', /\bM?QQBrowser\//],
  ['Amazon Silk', /\bSilk\//],
  ['Cốc Cốc', /\bcoc_coc_browser\//],
  ['Whale', /\bWhale\//],
  ['Chromium', /\bChromium\//],
];

const ENGINE = String.raw`AppleWebKit\/[\d.]+ \(KHTML, like Gecko\) `;
/** Google Chrome on a computer or Android. "Version/4.0 Chrome/…" (a WebView) does not match. */
const CHROME_UA = new RegExp(`${ENGINE}(?:Headless)?Chrome\\/[\\d.]+ (?:Mobile )?Safari\\/[\\d.]+$`);
/** Google Chrome on iPhone and iPad (also with "Request Desktop Website"). */
const CHROME_IOS_UA = new RegExp(`${ENGINE}CriOS\\/[\\d.]+ (?:Version\\/[\\d.]+ )?(?:Mobile\\/\\w+ )?Safari\\/[\\d.]+$`);
const SAFARI_UA = new RegExp(`${ENGINE}Version\\/[\\d.]+ (?:Mobile\\/\\w+ )?Safari\\/[\\d.]+$`);

/** The browser's own brand list says something else than Google Chrome (null: it says Chrome, or there is no list). */
function otherBrand(brands: string[] | undefined): string | null {
  if (!brands?.length || brands.some((b) => b === 'Google Chrome' || b === 'HeadlessChrome')) return null;
  return brands.find((b) => b !== 'Chromium' && !/not.?a.?brand/i.test(b.replace(/[^\w]+/g, ' '))) ?? 'Chromium';
}

export function detect({ ua, brands, touchPoints = 0, standalone, brave }: BrowserSignals): BrowserInfo {
  // An iPad asks for desktop pages by default: its user agent says Macintosh, but no Mac has a touch screen.
  // The device is the first word in the brackets; apps also list model names further on.
  const is = (word: string) => ua.includes(`(${word}`);
  const device: Device = is('iPhone') || is('iPod') ? 'iphone' : is('iPad') || (is('Macintosh') && touchPoints > 1) ? 'ipad' : /Android/.test(ua) ? 'android' : is('Macintosh') ? 'mac' : 'computer';
  const platform: Platform = device === 'iphone' || device === 'ipad' ? 'ios' : device === 'android' ? 'android' : 'desktop';
  const result = (kind: BrowserKind, name: string): BrowserInfo => ({
    kind, name, platform, device,
    recommended: kind === 'chrome' || kind === 'safari' || kind === 'installed',
    inApp: kind === 'messenger' || kind === 'facebook' || kind === 'embedded',
    id: `${kind}-${device}`,
  });

  if (MESSENGER.test(ua)) return result('messenger', 'Messenger');
  if (FACEBOOK.test(ua)) return result('facebook', 'Facebook');
  const app = APPS.find(([, re]) => re.test(ua));
  if (app) return result('embedded', app[0]);
  if (standalone) return result('installed', 'the installed AFLR RPm app');

  const other = brave ? 'Brave' : BROWSERS.find(([, re]) => re.test(ua))?.[0];
  if (other) return result('other', other);

  const brand = otherBrand(brands);
  // Android marks its WebView with "wv", older ones with "Version/4.0 Chrome/…". Apple's web view
  // has no "Safari/" token; every real iPhone, iPad and Mac browser has one.
  const androidWebView = platform === 'android' && (/; wv\)/.test(ua) || /Version\/[\d.]+ Chrome\//.test(ua));
  const appleWebView = (platform === 'ios' || device === 'mac') && /AppleWebKit\//.test(ua) && !/Safari\//.test(ua);
  if (androidWebView || appleWebView || brand === 'Android WebView' || /\bElectron\//.test(ua)) return result('embedded', 'another app');

  if (CHROME_IOS_UA.test(ua)) return result('chrome', 'Google Chrome');
  if (CHROME_UA.test(ua)) return brand ? result('other', brand) : result('chrome', 'Google Chrome');
  if (SAFARI_UA.test(ua) && platform !== 'android') return result('safari', 'Safari');
  return result('other', 'this browser');
}

type Nav = Navigator & { userAgentData?: { brands?: { brand: string }[] }; brave?: unknown; standalone?: boolean };

/** Reads the signals of the browser the page is in. */
export function detectBrowser(nav: Nav = navigator as Nav): BrowserInfo {
  const installed = (mode: string) => window.matchMedia?.(`(display-mode: ${mode})`).matches === true;
  return detect({
    ua: nav.userAgent,
    brands: nav.userAgentData?.brands?.map((b) => b.brand),
    touchPoints: nav.maxTouchPoints,
    standalone: nav.standalone === true || installed('standalone') || installed('minimal-ui'),
    brave: !!nav.brave,
  });
}

/** What to open AFLR RPm in on this device. */
export const bestBrowser = (info: Pick<BrowserInfo, 'platform' | 'device'>) =>
  info.platform === 'ios' ? 'Safari' : info.device === 'mac' ? 'Safari or Google Chrome' : 'Google Chrome';
