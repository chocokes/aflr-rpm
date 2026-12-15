# HIMMEL — interactive 3D avatar and speech

This document describes how HIMMEL's 3D avatar, voice, lip sync and expressions work, what has
been verified, and what is still limited or blocked.

## The model

| | |
|---|---|
| Source (owner-supplied) | `assets/original/Kyle_rig.blend`, `assets/original/Kyle_rig.glb` (the FBX export was also supplied; it is redundant and not stored) |
| Web copy | `public/kyle/model/kyle.glb` (meshopt-compressed, ≈1.5 MB) + `manifest.json` |
| Rig | Humanoid skeleton, 78 joints (incl. hair and cape bones) |
| Face | 33 blendshapes: blink (both / left / right), eyeHappy, eyeWide, eyeSquint, look L/R/U/D, brows (up, inner up, down, left, right), visemes `aa ih ou ee oh`, mouthSmile/Grin/Frown/O/Smirk, blush, and composite happy/surprised/concerned/thinking/encouraging/angry/relaxed |
| Body clips | Idle, Talk, Wave, Present, Think, ThumbsUp, Surprised, Concerned (all seamless loops) |
| Approval | `manifest.json` records the owner's approval: the owner supplied these files with the instruction “Use these”. The app shows the 3D model only when the manifest says it is approved. |

The earlier `KYLE_HalfBody_3D_Prototype.glb` is kept in `assets/original/` for reference only and is not used.

### Rebuilding the web copy

```bash
npm run kyle:model     # assets/original/Kyle_rig.glb → public/kyle/model/kyle.glb + manifest.json
```

The script zeroes the face's default blendshape weights (the source export stores every one at 1,
which shows all expressions at once in other viewers), removes unused data and applies meshopt
compression. Geometry, skeleton, blendshapes, animations and textures are preserved; this was
checked by rendering the original and the compressed file side by side and by the rig unit tests,
which load the shipped file.

To replace the model, export a new GLB from Blender to `assets/original/Kyle_rig.glb` with the same
blendshape, bone and clip names, and run the script. Missing names are reported by the rig's
capability check (`window.__kyleAvatar.<id>.capabilities()` with the debug flag on) and are simply
skipped at runtime.

## Architecture

```
            ┌──────────────── kyleSpeech (src/kyle/speech/controller.ts) ────────────────┐
 text ─────▶│ sentences · intent → expression · state machine · engine (device/cloud/text)│
            │ frame(): viseme weights — neutral unless audio is actually playing          │
            └───────────────┬─────────────────────────────────────┬─────────────────────┘
                            │ snapshot (state, sentence, word)    │ per-frame mouth shapes
                 subtitles, status, controls                KyleCanvas → KyleRig
                 (KylePanel, intro, results…)              (blendshapes, clips, head motion)
```

* **One controller** (`kyleSpeech`) drives every subtitle, voice control and avatar, so the mouth
  cannot move independently of speech. States: Idle, Preparing speech, Speaking, Paused, Resuming,
  Stopped, Voice error. Controls: play, pause, resume, replay, stop, mute (subtitles only),
  subtitles on/off, speed.
* **Engines**
  * *Device voice* (default, offline): the browser's speech synthesis, one sentence at a time.
    Pausing is cancel-and-remember (mobile `pause()` is unreliable); resuming restarts the sentence.
  * *Cloud voice* (optional): `/api/kyle-tts` → server-side TTS (keys never reach the browser).
    Real pause/resume. Falls back to the device voice with a notice if the server voice fails.
    Never used in Local AI Only mode or offline.
  * *Muted*: subtitles advance at reading pace; the mouth stays closed.
* **Provider independence**: speech is produced from the final text, whichever AI produced it
  (Groq, Gemini, other, or the on-device model).

### Lip sync — what it is and is not

| Mode | When | How |
|---|---|---|
| Text-timed | Device voice that reports word boundaries (most) | Each word is converted to visemes from its spelling (English and Filipino rules) and played over the word's estimated length, starting when the engine reports that word. |
| Text-estimated | Device voice without word events | The sentence is scheduled from its start event using estimated word lengths. |
| Amplitude | Cloud voice | The mouth follows the audio's loudness and a rough spectral balance (WebAudio analyser). |

Visemes produced: A, E, I, O, U, M/B/P (closed), F/V, L, S, neutral, mapped onto the model's
`aa ih ou ee oh` shapes. **None of these modes is phoneme-accurate lip sync**: the browser speech API
exposes no phoneme timing, and the cloud TTS providers used return audio only. The UI labels the
active mode honestly ("estimated from words, timed to the voice", "follows the audio volume").
Phoneme-accurate sync would need a TTS that returns phoneme/viseme timestamps (for example a
service with viseme events) — the controller's timeline already accepts timed visemes.

### Expressions and gestures

Expressions (happy, excited, friendly, thinking, explaining, curious, surprised, encouraging,
concerned, neutral) are chosen from the intent of each sentence (`src/kyle/expressions.ts`) —
greeting → friendly, correct → happy, incorrect → encouraging, explanation → explaining, waiting for
an answer → thinking, distress language → concerned — never at random. Body gestures follow the same
intent: Wave (greeting), ThumbsUp (correct/celebration), Present (explanation), Surprised, Think,
Concerned. Natural motion layered on top: blinking (with occasional double blinks), eye saccades,
breathing, slow head drift and nods driven by rises in the actual lip-sync signal.

### Where HIMMEL appears

| Place | Size | Speech |
|---|---|---|
| Launch screen | Large, waving within a second of appearing and then every 4.2 s, blinking 1.1 s after appearing and then at his usual pace, with a slightly bigger head for a cute, chibi-inspired look (`headScale` 1.22, launch screen only). Shown only where the model loads without asking (already downloaded, or a desktop/laptop on an unmetered connection), not with reduced motion, and only if it is drawn ≥ 0.9 s before the launch screen leaves; otherwise the floating portrait stays | — (silent) |
| First-launch introduction | Compact above the text on phones (“Show HIMMEL larger” on request); a side column on desktops and phones held sideways | The whole official introduction on screen; the sentence being spoken (and the word, when the voice reports it) highlighted; hand-set face and gesture cues per sentence |
| Ask HIMMEL (chat) | Small 3D avatar in the chat header (mouth moves while he speaks); tap it for the 3D view (above the conversation on phones, beside it on desktop and in landscape; open by default from 1280 px; remembered) | Listen on any answer; optional “read replies aloud”; a slim row shows “Thinking…” or the speaking state, subtitle and controls; thinking pose while an answer is prepared |
| Exam results | Compact | Encouragement (happy if passed, encouraging if not) on request |
| Help | Compact | Short spoken guide on request |
| Dashboard hero | Compact (≥640 px), silent | — |
| Settings → HIMMEL in 3D | Preview | “Test voice” |
| **Exam in progress** | **Never** | Speech stops when an exam starts |

### Performance and data use

* three.js / React Three Fiber are in a separate chunk, loaded only when an avatar is shown.
* The model is **not** precached. It downloads automatically only on desktop/Wi-Fi; with Save-Data,
  on mobile data, or on a phone/tablet whose browser cannot report the connection type (iPhone/iPad),
  HIMMEL shows his 2D portrait with a “Load 3D HIMMEL (1.5 MB)” button. “Allow downloading on mobile
  data” in Settings removes the prompt. Once downloaded, the model is cached for offline use.
* Rendering is on demand at a capped rate (Battery saver: 30 fps talking / 24 idle, DPR ≤ 1.5;
  High: 60 / 30, DPR ≤ 2). “Automatic” steps down if frames are slow. Nothing is drawn while the
  avatar is off-screen or the app is in the background.
* Reduced motion (app setting or OS): no gestures or talking body motion, minimal head motion;
  lip sync and blinking stay because they carry meaning.
* The launch screen starts loading the 3D model only after the app's start-up work has finished, so it
  never delays it, and never extends the launch screen.
* Fallback to the 2D portrait, with the reason shown, when: 3D is off, WebGL is unavailable, the model
  is missing or unapproved, the download fails, the GPU context is lost, or rendering throws.

## Cloud voice configuration (optional)

Set in Netlify → Site configuration → Environment variables (Functions scope):

| Variable | Notes |
|---|---|
| `GROQ_API_KEY`, `GROQ_TTS_MODEL`, `GROQ_TTS_VOICE` | All three required. Example model: `canopylabs/orpheus-v1-english`. Use a voice name from Groq's documentation for that model; the app does not assume one. |
| `OTHER_TTS_BASE_URL`, `OTHER_TTS_API_KEY`, `OTHER_TTS_MODEL`, `OTHER_TTS_VOICE` | Any OpenAI-compatible `/audio/speech` API, tried after Groq. |
| `TTS_RATE_LIMIT_PER_MIN` (40), `TTS_DAILY_CHAR_CAP` (200000), `TTS_TIMEOUT_MS` (15000) | Limits. |

## Verification (what was actually tested)

* Unit tests (`npm test`): viseme engine, intent → expression rules, procedural motion, download-consent
  rules, Markdown-to-speech, speech controller state machine with a speech-engine double (play, word
  timing, pause/resume/stop/replay, muted, no-boundary fallback, cloud failure → device fallback,
  cloud never used when not allowed), the rig adapter **against the shipped `kyle.glb`** (all shapes,
  clips and bones present; neutral start; mouth opens for visemes and closes after; no mouth movement
  without speech; expressions; Wave/ThumbsUp gestures; reduced motion; blinking), and the TTS gateway.
* Browser tests (`npm run build && npm run test:e2e`, headless Chromium with SwiftShader WebGL, desktop
  and Pixel 7 profiles): the intro's 3D avatar moves its mouth while speaking, returns to neutral on
  pause and stop and resumes on resume; the greeting wave plays; muted mode keeps the mouth closed;
  no avatar or speech during an exam; the 2D fallback appears with a reason when WebGL is disabled;
  the phone profile asks before downloading the model.
* Also checked by script: cloud-voice amplitude lip sync with real WAV audio through the WebAudio
  analyser (mouth follows audio, closes on pause), reduced motion, the production Content-Security-Policy
  (no violations), and no horizontal overflow at phone width.

## Known limitations and blockers

1. **Not yet tested on physical devices.** All rendering tests ran in headless Chromium with software
   WebGL. Real iPhone/iPad (Safari), Android and Windows hardware testing is still required —
   especially frame rate on older phones and Safari's speech-synthesis behaviour.
2. **Cloud voice is not active.** The Groq TTS model `canopylabs/orpheus-v1-english` currently answers
   `model_terms_required`: the Groq organisation admin must accept the model's terms in the Groq
   console, and a voice name must be set in `GROQ_TTS_VOICE`. Until then HIMMEL uses the device voice.
3. **Lip sync is approximate** (see above). Device voices that report no word boundaries fall back to
   estimated timing; some browsers (notably iOS Safari) report boundaries inconsistently.
4. **Voices differ by device.** The device voice is whatever the operating system provides.
5. **Autoplay rules.** Browsers may block speech that is not started by a tap (for example auto-read
   replies on iOS). HIMMEL then shows a voice error and the subtitles remain.
