// Test double for the Web Speech API: real timing, start/boundary/end events, cancel.
// A test can set window.__mockVoices (an init script that runs first) to report a real
// platform's voice list; every utterance's voice, pitch, rate and volume is recorded.
(() => {
  localStorage.setItem('aflr-debug-kyle', '1');
  class U { constructor(text) { this.text = text; this.rate = 1; this.pitch = 1; this.volume = 1; this.lang = 'en-US'; this.voice = null; } }
  const synth = {
    speaking: false, pending: false, paused: false, _cur: null, _timers: [], log: [], utterances: [],
    getVoices() { return window.__mockVoices || [{ name: 'Test Voice', lang: 'en-US', voiceURI: 'test', localService: true, default: true }]; },
    addEventListener() {}, removeEventListener() {},
    speak(u) {
      this._cur = u; this.speaking = true; this.log.push(u.text);
      this.utterances.push({ text: u.text, voice: u.voice ? u.voice.name : null, lang: u.lang, pitch: u.pitch, rate: u.rate, volume: u.volume });
      const words = [...u.text.matchAll(/\S+/g)];
      let t = 40;
      this._timers.push(setTimeout(() => u.onstart && u.onstart({}), t));
      for (const m of words) {
        const at = t + 10; const idx = m.index; const len = m[0].length;
        this._timers.push(setTimeout(() => u.onboundary && u.onboundary({ name: 'word', charIndex: idx, charLength: len }), at));
        t += Math.max(200, len * 60) / (u.rate || 1);
      }
      this._timers.push(setTimeout(() => { this.speaking = false; this._cur = null; u.onend && u.onend({}); }, t + 80));
    },
    cancel() { this._timers.forEach(clearTimeout); this._timers = []; const u = this._cur; this._cur = null; this.speaking = false; if (u && u.onerror) u.onerror({ error: 'interrupted' }); },
    pause() {}, resume() {},
  };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = U;
})();
