// Runs synchronously before React to prevent a flash of the wrong theme.
(function () {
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
