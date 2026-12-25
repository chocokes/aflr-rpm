// Runs synchronously in the head, before the first paint: the start kind, the browser, then the theme.
(function () {
  // Is the app being opened, or is a page that was already open loading again? Only an opening
  // shows the launch screen, so this has to be known before anything is painted (src/launch.css
  // hides it when data-start="restore"; src/launch/startKind.ts reads the same mark). "Again" is:
  //  - a refresh, from the browser or from the app itself (an update, "Try again");
  //  - a tab the browser dropped to save memory and loads again when the user returns to it;
  //  - a full page load that started inside the app (a link on the error page).
  // A new tab, the installed app, a typed address and a reopened tab are openings.
  try {
    var nav = performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : undefined;
    var type = nav ? nav.type : ['navigate', 'reload', 'back_forward'][(performance.navigation || {}).type];
    var inside = type === 'navigate' && !!document.referrer && new URL(document.referrer).origin === location.origin;
    if (type === 'reload' || document.wasDiscarded === true || inside) document.documentElement.setAttribute('data-start', 'restore');
  } catch (e) { /* cannot tell: an opening */ }
  // Neither Google Chrome, Safari nor the installed app? Then the browser recommendation may come
  // first, so the launch screen waits (src/launch.css) until src/browser/BrowserGate.tsx has decided.
  // The same rules as src/browser/detect.ts, which explains them; its tests run both.
  try {
    var ua = navigator.userAgent, data = navigator.userAgentData, brands = (data && data.brands) || [];
    var chrome = /AppleWebKit\/[\d.]+ \(KHTML, like Gecko\) (Headless)?Chrome\/[\d.]+ (Mobile )?Safari\/[\d.]+$/.test(ua) && !/; wv\)/.test(ua) &&
      (!brands.length || brands.some(function (b) { return b.brand === 'Google Chrome' || b.brand === 'HeadlessChrome'; }));
    var apple = !/Android/.test(ua) && /AppleWebKit\/[\d.]+ \(KHTML, like Gecko\) (CriOS\/[\d.]+ (Version\/[\d.]+ )?|Version\/[\d.]+ )(Mobile\/\w+ )?Safari\/[\d.]+$/.test(ua);
    var app = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: minimal-ui)').matches;
    if (!((chrome || apple) && !navigator.brave) && !app) document.documentElement.setAttribute('data-browser', 'ask');
  } catch (e) { /* cannot tell: the app decides */ }
  // When the launch screen starts (it paints right after this): its minimum time (10 s on the first
  // launch, 5 s after) counts from here.
  try { window.__aflrLaunchStart = performance.now(); } catch (e) { /* older browsers */ }
  try {
    var pref = localStorage.getItem('aflr-theme') || 'system';
    var dark = pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var root = document.documentElement;
    root.classList.toggle('dark', dark);
    root.style.colorScheme = dark ? 'dark' : 'light';
    if (localStorage.getItem('aflr-reduce-motion') === '1') root.classList.add('reduce-motion');
  } catch (e) { document.documentElement.classList.add('dark'); }
})();
