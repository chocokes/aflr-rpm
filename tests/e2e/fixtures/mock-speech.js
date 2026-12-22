// Test double for the Web Speech API: real timing, start/boundary/end events, cancel.
// A test can set window.__mockVoices (an init script that runs first) to report a real
// platform's voice list, or window.__mockNoWordTiming for a voice without word events; every utterance's voice, pitch, rate and volume is recorded.
(() => {
  localStorage.setItem('aflr-debug-kyle', '1');
  // The launch screen's minimum time (10 s first launch, 5 s after) would slow every test down; tests that check the launch
  // screen itself keep the real minimum with REAL_LAUNCH (helpers.ts), which this never overrides.
  if (!('__aflrLaunchMinMs' in window)) window.__aflrLaunchMinMs = 0;
  // No welcome greeting unless the test asks for it with GREETING (helpers.ts).
  if (!('__aflrNoGreeting' in window)) window.__aflrNoGreeting = true;
  class U { constructor(text) { this.text = text; this.rate = 1; this.pitch = 1; this.volume = 1; this.lang = 'en-US'; this.voice = null; } }
  const synth = {
    speaking: false, pending: false, paused: false, _cur: null, _timers: [], log: [], utterances: [],
    getVoices() { return window.__mockVoices || [{ name: 'Test Voice', lang: 'en-US', voiceURI: 'test', localService: true, default: true }]; },
    addEventListener() {}, removeEventListener() {},
    speak(u) {
      this._cur = u; this.speaking = true; this.log.push(u.text);
      this.utterances.push({ text: u.text, voice: u.voice ? u.voice.name : null, lang: u.lang, pitch: u.pitch, rate: u.rate, volume: u.volume });
      const words = [...u.text.matchAll(/\S+/g)];
      // A test can speed the voice up (window.__mockSpeechScale = 0.1) to hear long texts quickly.
      const k = window.__mockSpeechScale || 1;
      let t = 40 * k;
      this._timers.push(setTimeout(() => u.onstart && u.onstart({}), t));
      for (const m of words) {
        const at = t + 10 * k; const idx = m.index; const len = m[0].length;
        if (!window.__mockNoWordTiming) this._timers.push(setTimeout(() => u.onboundary && u.onboundary({ name: 'word', charIndex: idx, charLength: len }), at));
        t += (Math.max(200, len * 60) / (u.rate || 1)) * k;
      }
      this._timers.push(setTimeout(() => { this.speaking = false; this._cur = null; u.onend && u.onend({}); }, t + 80 * k));
    },
    cancel() { this._timers.forEach(clearTimeout); this._timers = []; const u = this._cur; this._cur = null; this.speaking = false; if (u && u.onerror) u.onerror({ error: 'interrupted' }); },
    pause() {}, resume() {},
  };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  // Playwright reports every page as already activated by the user; a real browser does not on
  // first launch (and then blocks sound). Track activation from real input, as browsers do.
  let activated = false;
  const mark = (e) => { if (e.isTrusted) activated = true; };
  for (const type of ['pointerdown', 'mousedown', 'keydown', 'touchend']) window.addEventListener(type, mark, true);
  Object.defineProperty(Navigator.prototype, 'userActivation', { configurable: true, get: () => ({ get hasBeenActive() { return activated; }, get isActive() { return activated; } }) });
  window.SpeechSynthesisUtterance = U;
})();
