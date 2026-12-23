// Runs synchronously in the head, before the first paint: the start kind, then the theme.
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
