# HIMMEL — interactive 3D avatar and speech

This document describes how HIMMEL's 3D avatar, voice, lip sync and expressions work, what has
been verified, and what is still limited or blocked.

## The model

| | |
|---|---|
| Source (uploaded by the owner, never modified) | `assets/original/rg141uu1.glb` · 5,907,264 bytes · SHA-256 `929f1fc12ab6c6fb12e4b0e4534e352b6f779e409e045fcd8a7f448ac595e555` |
| Web copy | `public/assets/models/himmel.glb` (≈0.85 MB) + `public/himmel/avatar.json` (manifest) |
| Loading and fallback pictures | `public/himmel/himmel-{128,256,640}.webp`, rendered from the same model |
| Approval | The manifest records it: the owner uploaded the file with the instruction to replace the previous model everywhere. The app shows a 3D model only when the manifest says it is approved. |

The previous model (`Kyle_rig`) is no longer built, served or shown. Its source files stay in
`assets/original/` for the record. When the app first looks for the new model it deletes the old
model's cached copy from the device.

### What the uploaded file contains, and what is added

The upload is a **still figure**: one fused mesh (23,642 vertices, 38,845 triangles), one material
and one 2048 × 2048 texture. Inspection found:

| Capability | In the upload | Added by this project |
|---|---|---|
| Skeleton | None (0 bones, no skin) | A simple spine of 6 joints (Root, Hips, Spine, Chest, Neck, Head) with weights computed from distances along the surface |
| Animation clips | None | 9 body motions written in code: Idle, Talk, Listen, Think, Explain, Greet, Celebrate, Surprised, Concerned |
| Facial morph targets | None | 8 small surface shifts (look left/right/up/down, eyebrows up / inner up / down, chin) |
| Mouth, jaw, eyelids | None: painted on the texture | Eyelids and mouth shapes **drawn over the paint** by the app's shader |
| Arms, hands, legs | Fused; both hands are in the pockets | Nothing. **He cannot wave, point or give a thumbs-up** |

So his movement is procedural and added; it is not a native rig, native animation or native facial
animation. The greeting is a bow, a nod and a small lift instead of a wave.

The web copy keeps every triangle, the UV layout, the material values and the texture picture. It
is scaled ×10 (0.18 → 1.8 units), positions are stored with 14-bit precision, and the texture is
re-encoded from PNG to WebP (quality 90). `rig.test.ts` compares the shipped file with the upload.

### Rebuilding

```bash
npm run himmel:model       # assets/original/rg141uu1.glb → himmel.glb + avatar.json
npm run himmel:portraits   # the 2D pictures, drawn with the app's own rig and camera code
```

* `scripts/himmel/geometry.mjs`: distances along the surface, a small rasteriser, least squares.
* `scripts/himmel/face.mjs`: separates the face from the hair strands in front of it, holds the
  measured outlines of the painted eyes, mouth and eyebrows, and makes the *face map* (the bare skin
  under the eyes and mouth).
* `scripts/himmel/skeleton.mjs`: joints, weights and body motions.

The face outlines were measured on this one model, so the script refuses any other source file. To
use a properly rigged model later, give its shapes, bones and clips the names in
`src/kyle/avatar/rigMap.ts`: a real shape in the file is used instead of the drawn one of the same
name, and missing names are skipped (`window.__kyleAvatar.<id>.capabilities()` with the debug flag
on lists them).

### How the face moves

`src/kyle/avatar/faceShape.ts` turns shape weights into numbers (eyelid height; mouth width, curve,
opening, teeth) and `faceLayer.ts` adds a few lines to the model's own material that draw them.
With every weight at zero nothing is drawn, and the model's own painted face (a slight frown) shows
untouched. In the app his resting face is the friendly one, a gentle smile. Eye movement slides the
painted irises a little inside their outlines; larger looks are head turns.

## Architecture

```
            ┌──────────────── kyleSpeech (src/kyle/speech/controller.ts) ────────────────┐
 text ─────▶│ sentences · intent → expression · state machine · engine (device/cloud/text)│
            │ frame(): viseme weights — neutral unless audio is actually playing          │
            └───────────────┬─────────────────────────────────────┬─────────────────────┘
                            │ snapshot (state, sentence, word)    │ per-frame mouth shapes
                 subtitles, status, controls                HimmelCanvas → HimmelRig
                 (KylePanel, intro, results…)              (face, body and head motion)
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

Visemes produced: A, E, I, O, U, M/B/P (closed), F/V, L, S, neutral, mapped onto five drawn mouth
shapes (`aa ih ou ee oh`) plus the chin. The model has no mouth of its own to move. **None of these modes is phoneme-accurate lip sync**: the browser speech API
exposes no phoneme timing, and the cloud TTS providers used return audio only. The UI labels the
active mode honestly ("estimated from words, timed to the voice", "follows the audio volume").
Phoneme-accurate sync would need a TTS that returns phoneme/viseme timestamps (for example a
service with viseme events) — the controller's timeline already accepts timed visemes.

### Expressions and gestures

Expressions (happy, excited, friendly, thinking, listening, explaining, curious, surprised,
encouraging, concerned, neutral) are chosen from the intent of each sentence
(`src/kyle/expressions.ts`) — greeting → friendly, correct → happy, incorrect → encouraging,
explanation → explaining, waiting for an answer → thinking, distress language → concerned — never at
random. In the chat he listens (head tilted, small nods) while a message is being written and thinks
while an answer is being prepared.

| State | Motion |
|---|---|
| Idle | Breathing, slow sway, blinking, small eye movements |
| Speaking | Talk motion, mouth shapes, nods on stressed syllables |
| Listening | Leans in, tilts his head, nods now and then |
| Thinking | Looks up and to the side |
| Explaining | Leans forward and turns between points |
| Greeting | Bow, then a small lift and a head tilt (no wave: his hands are in his pockets) |
| Correct answer, celebration | Two small hops |
| Surprised, concerned | A quick rise; a lowered, tilted head |

Motions crossfade in 0.4 s and return to idle. Blinking, eye movement, breathing, head drift and
nods driven by the actual lip-sync signal are layered on top.

### Where HIMMEL appears

| Place | Size | Speech |
|---|---|---|
| First-launch introduction | Compact above the text on phones (“Show HIMMEL larger” on request); a side column on desktops and phones held sideways | The whole official introduction on screen; the sentence being spoken (and the word, when the voice reports it) highlighted; hand-set face and gesture cues per sentence |
| Ask HIMMEL (chat) | Small 3D avatar in the chat header (mouth moves while he speaks); tap it for the 3D view (above the conversation on phones, beside it on desktop and in landscape; open by default from 1280 px; remembered) | Listen on any answer; optional “read replies aloud”; a slim row shows “Thinking…” or the speaking state, subtitle and controls; on phones the 3D view keeps one status line, one row of buttons and the subtitle, with volume, speed and the subtitles switch in the chat settings; thinking pose while an answer is prepared |
| Exam results | Compact | Encouragement (happy if passed, encouraging if not) on request |
| Help | Compact | Short spoken guide on request |
| Dashboard hero | Compact (≥640 px), silent | — |
| Settings → HIMMEL in 3D | Preview | “Test voice” |
| **Exam in progress** | **Never** | Speech stops when an exam starts |

### Performance and data use

* three.js / React Three Fiber are in a separate chunk, loaded only when an avatar is shown.
* The model is **not** precached. It downloads automatically only on desktop/Wi-Fi; with Save-Data,
  on mobile data, or on a phone/tablet whose browser cannot report the connection type (iPhone/iPad),
  HIMMEL shows his 2D portrait with a “Load 3D HIMMEL (0.8 MB)” button. “Allow downloading on mobile
  data” in Settings removes the prompt. Once downloaded, the model is kept for offline use (also on the very first
  visit, before the service worker runs), so it is neither downloaded nor asked about again until it changes.
* One GLB and one texture are shared by all views; each view has its own bones and face.
* Rendering is on demand at a capped rate (Battery saver: 30 fps talking / 24 idle, DPR ≤ 1.5;
  High: 60 / 30, DPR ≤ 2, plus real shadows from the hair and head). A soft ground shadow costs almost
  nothing and is used on every tier when his feet are visible. “Automatic” steps down if frames are slow. Nothing is drawn while the
  avatar is off-screen or the app is in the background.
* Reduced motion (app setting or OS): no gestures or talking body motion, minimal head motion;
  lip sync and blinking stay because they carry meaning.
* HIMMEL is not on the launch screen (it shows the magical Psychology book instead), so starting
  the app never downloads or draws the avatar model.
* Fallback to the 2D portrait (a still of the same model), with the reason shown, when: 3D is off, WebGL is unavailable, the model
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
  cloud never used when not allowed), the rig adapter **against the shipped `himmel.glb`**
  (the file is built from the exact upload and keeps its triangles, proportions and material; the
  upload's missing rig, clips and morphs are recorded; every added shape, motion and bone is present;
  the painted face at rest; mouth opens for visemes and closes after; no mouth movement without speech;
  expressions; greeting, celebration, listening and thinking motions and the return to idle; the head
  stays steady in long poses; reduced motion; blinking), the mouth and eyelid shapes, camera framing, and the TTS gateway.
* Browser tests (`npm run build && npm run test:e2e`, headless Chromium with SwiftShader WebGL, desktop
  and Pixel 7 profiles): the intro's 3D avatar moves its mouth while speaking, returns to neutral on
  pause and stop and resumes on resume; the greeting plays; only the
  new model file is requested and it is kept for the next visit; he listens while a chat message is
  written; losing the graphics context falls back to the portrait while speech goes on; muted mode keeps the mouth closed;
  no avatar or speech during an exam; the 2D fallback appears with a reason when WebGL is disabled;
  the phone profile asks before downloading the model.
* Also checked by script: cloud-voice amplitude lip sync with real WAV audio through the WebAudio
  analyser (mouth follows audio, closes on pause), reduced motion, the production Content-Security-Policy
  (no violations), and no horizontal overflow at phone width.

## Known limitations and blockers

1. **The uploaded model has no rig.** Without arm, hand or finger geometry he cannot wave or gesture
   with his hands, and he does not walk. The face is drawn over the texture, so it is good at normal
   size but is not sculpted facial animation. A model with a skeleton and mouth, eyelid and eyebrow
   morph targets would lift these limits.
2. **Texture marks come from the file.** Some colour patches around the hair, eyebrows and badge are in
   the uploaded texture and were left as they are.
3. **Not yet tested on physical devices.** All rendering tests ran in headless Chromium with software
   WebGL. Real iPhone/iPad (Safari), Android and Windows hardware testing is still required —
   especially frame rate on older phones and Safari's speech-synthesis behaviour.
4. **Cloud voice is not active.** The Groq TTS model `canopylabs/orpheus-v1-english` currently answers
   `model_terms_required`: the Groq organisation admin must accept the model's terms in the Groq
   console, and a voice name must be set in `GROQ_TTS_VOICE`. Until then HIMMEL uses the device voice.
5. **Lip sync is approximate** (see above). Device voices that report no word boundaries fall back to
   estimated timing; some browsers (notably iOS Safari) report boundaries inconsistently.
6. **Voices differ by device.** The device voice is whatever the operating system provides.
7. **Autoplay rules.** Browsers may block speech that is not started by a tap (for example auto-read
   replies on iOS). HIMMEL then shows a voice error and the subtitles remain.
