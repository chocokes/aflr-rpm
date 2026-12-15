# Testing report

What was actually tested, how, and the results. Anything not listed as tested here should be treated as **untested**. Open blockers are in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

**Date:** 2026-12-14 · **Commit:** see `git log` (this report is updated with each release).

## Test environment

| | |
|---|---|
| Machine | Linux cloud container (no physical phone, tablet or Windows PC) |
| Node.js | 22.23.5 |
| Browser | Chromium 158.0.8127.88, headless, via Playwright. WebGL via SwiftShader (software). |
| Server | `vite preview` serving the production build with the **exact headers from `netlify.toml`** (CSP, COOP/COEP, cache rules) |
| Netlify Functions | Exercised as code (same handler Netlify runs), not on a deployed site |

Every end-to-end test fails if the page logs a Content-Security-Policy violation or throws an uncaught error (`tests/e2e/fixtures.ts`).

## Summary

| Suite | Result |
|---|---|
| Type-check (`tsc -b`) | Pass |
| Unit and integration (`npm test`, Vitest) | **31 files, 281 tests passing** (1 file of opt-in live tests skipped) |
| End-to-end (`npm run test:e2e`, Playwright) | Full run on the dreamy launch screen: **126 passed, 0 failed, 102 skipped** (skipped: duplicates on the phone project, and the opt-in offline-AI test). The run before it found 3 failures (a test still expecting the old splash colour, a 3D blink that came too late, and a 6 px scroll during the chat's entrance); all were fixed, as listed under Bugs found, before this run. The release before (the full-screen chat): 119 passed, 1 failed (fixed and rerun). |
| Offline AI end-to-end (opt-in, real 363 MB model download) | **1 passed** in an earlier release. Not rerun for the full-screen chat: its last check now reads HIMMEL's status from the chat header (the top bar is hidden there). |
| Production build (`npm run build`) | Pass. Content: 1,500 valid questions, 1,491 exam-ready, 0 structural errors. |
| Live AI gateway → Groq | **Pass** (chat and JSON mode) |
| Live faith persona → Groq | **Pass on `gpt-oss-20b`, 11 of 11 scenarios, in two runs** (the second with `npm run faith:live`); on `gpt-oss-120b` (the default model) 6 scenarios ran before the daily token limit was reached, which found two problems that were fixed (see Faith persona) |
| Live AI gateway → Gemini | **Blocked** (see AI testing) |
| Real devices (iPhone, iPad, Android, Windows) | **Not tested** |
| Deployed site (HTTPS, install, auto-redeploy) | **Not tested**: not deployed |

## Functional testing

| Feature | How it was tested | Result |
|---|---|---|
| Navigation | `responsive.spec`: every page reachable at 12 sizes (on phones the chat has a Back button instead of the bottom navigation); `himmel.spec`: 16 pages; sidebar, rail and bottom navigation; `chat-layout.spec`: navigation returns after the chat | Pass |
| Dashboard | `offline.spec`, `glass.spec`, `app-icon.spec` (headline, stats, quick actions) | Pass |
| Database persistence | Exam resume after reload (`exams.spec`), flashcards after reload, notes after reload (`study-tools.spec`), exam service against IndexedDB (unit) | Pass |
| Database migrations | v1 → v2 upgrade keeps data and back-fills fields (`db.test`) | Pass |
| Exam generation | All 8 modes, filters, PRC weights, determinism, eligibility of reviewed items only (`generator.test`); Random and Mock Board in the browser (`exams.spec`) | Pass |
| Exam scoring | RA 10029 rule (≥75% weighted average, no subject below 60%), 20/20/20/40 weights, blanks (`scoring.test`, `exams.spec`) | Pass |
| Autosave | Answer, mark, reload mid-exam, resume at the same question (`exams.spec`); timer auto-submit | Pass |
| Flashcards | SM-2 intervals (`srs.test`); review session, keyboard, persistence (`flashcards.spec`) | Pass |
| Notes | Create, tag, search, reload (`study-tools.spec`) | Pass |
| Bookmarks | Bookmark a lesson, list, remove (`study-tools.spec`) | Pass |
| Reviewer import | TXT → 2 questions found, approved and saved; PDF text extraction (`study-tools.spec`); parser rules, answer keys, untrusted text (`parse.test`) | Pass. DOCX and PPTX: parser only, no browser test. |
| OCR | PNG of a printed question → question and choices recognized on the device, no external requests (`study-tools.spec`) | Pass (clean synthetic image; real scans vary) |
| Analytics | Weak topics, streaks, trends (`analytics.test`); page renders after an exam (`exams.spec`) | Pass |
| PDF generation | Progress, subject and study reports, and an exam report: real `%PDF` files (`study-tools.spec`) | Pass |
| Backup and restore | Plain and encrypted backups restore a deleted note; a wrong passphrase is refused (`study-tools.spec`); merge rules, tamper detection (`backup.test`) | Pass |
| Planner | Rest days, subject weighting, exam-day stop, valid iCalendar export (`planner.test`) | Pass (logic; page loads in the sweeps) |
| HIMMEL identity | Official introduction (see below), no tutor "KYLE" on any page, name origin, old `/kyle` links (`himmel.spec`, `intro.spec`, `persona.test`) | Pass |
| 3D avatar | Lip sync follows speech, pause and resume, mute, greeting, never during exams, 2D fallback without WebGL (`kyle-avatar*.spec`) | Pass (software WebGL) |
| App icon and launch screen | Manifest, icon sizes and alpha, favicons; the dreamy launch screen: real progress, 5-second minimum, slow start, errors, 3D HIMMEL, reduced motion, 11 sizes (`app-icon.spec`, `launchTiming.test`) | Pass |

## AI testing

| # | Scenario | How | Result |
|---|---|---|---|
| 1 | Groq success | **Live:** gateway → Groq (`openai/gpt-oss-120b`) answered a psychology question in 0.7 s, and JSON mode in 0.5 s. Unit: router uses Groq first. | **Pass (live)** |
| 2 | Groq rate-limit → Gemini | Unit: 429 is not retried, Groq cools down for the advised time, Gemini answers | Pass (simulated) |
| 3 | Gemini failure fallback | Unit: Groq → Gemini → other, with the switch reported | Pass (simulated). **Live Gemini blocked:** the build environment's Gemini credential is sent as an OAuth token and Google returns 401. The gateway sends API keys correctly (`x-goog-api-key`). |
| 4 | Other provider fallback | Unit | Pass (simulated); not configured live |
| 5 | All online providers fail | Unit: honest "no provider" message; uses the offline model if installed | Pass (simulated) |
| 6 | Local model fallback | Unit; in the browser, a missing gateway is treated as no online providers | Pass |
| 7 | Local AI Only | Unit: never calls the network. Browser: no `/api/ai` request while answering offline. | Pass |
| 8 | Actual new local inference while offline | **Browser, real model** (`local-ai.spec`, opt-in): SmolLM2 360M downloaded from Hugging Face (363 MB, SHA-256 checked) → network off → HIMMEL answered "Test-retest reliability measures how well…", labelled On-device, with 5 sources and no cloud request. Also in Node: SmolLM2 loaded in 15 s and answered in about 17 s. | **Pass** (answer quality is weak; see limitations) |
| 9 | RAG retrieval | Unit: BM25 ranking, Filipino stop words, at most two passages per source, honest source labels; the browser answer listed 5 sources | Pass |
| 10 | API key security | Unit: keys never returned or logged; origin checks; size and rate limits. `security.test`: no credential in source, config or the built site; browser code never reads server variables; `.env` ignored. | Pass |

Gateway checks run live: foreign origin refused (403); unconfigured provider reports `NOT_CONFIGURED`; the status route lists providers without keys.

## Voice testing (HIMMEL's male voice)

| What | How | Result |
|---|---|---|
| Choosing a male device voice | Unit (`voice.test`): voice lists in the formats Edge on Windows, Safari on iPhone, Chrome desktop and Chrome on Android report. Picks Microsoft James (English, Philippines) on Edge, Andrew without it, Daniel or Aaron on iPhone, "Google UK English Male" on Chrome desktop; never a voice listed as female, child or novelty; an unlisted voice on Android. | Pass (selection logic) |
| Same voice everywhere HIMMEL speaks | Browser (`voice.spec`, speech-engine double with the Edge voice list): first-launch intro, chat reply read aloud, Help guidance and exam-result encouragement are all spoken with the same voice; no voice listed as female is ever used; Filipino sentences use Microsoft Angelo (Filipino). | Pass, desktop and phone layouts |
| Voice settings | Browser: male voices listed with "Listed as male voice by Microsoft"; other voices only on request and labelled; preview without choosing; chosen voice and volume kept after reload; warning and setup steps when no voice is listed as male (iPhone, Android, Windows, Mac wording) | Pass |
| Speed, pitch, volume, pause, resume, stop, mute | Unit (`controller.test`): pitch stays between 0.85 and 1.1, intent-based delivery, volume per sentence, mute keeps the mouth closed; existing pause/resume/stop tests | Pass |
| Pronunciation | Unit: RPm, PRC, BLEPP, DSM-5-TR, ICD-11, MMPI-2, WAIS-IV, α, χ², r², ≥, "e.g.", and "mga"/"ng" for English voices; subtitles keep the original text and highlight the right word | Pass |
| Pitch measurement | Unit (`pitch.test`): voice-like signals at 95–240 Hz measured within 2 %; silence and noise rejected. CLI on espeak-ng speech: male voice 96–100 Hz, the same voice lowered 78 Hz, female variant 196–214 Hz. | Pass |
| Cloud voice, real audio in the browser | Browser (`voice.spec`): the server voice is replaced by two real speech recordings; the browser plays them through the app's audio graph, the mouth follows the audio, and the preview reports the measured pitch: the low recording in the male range, the high one above it | Pass, desktop and phone layouts |
| Server voice rules | Unit (`tts.test`): model defaults to Orpheus English; a voice listed as female is refused without calling the provider; status reports the voice and its listed gender, never a key | Pass |
| Groq cloud voice, live | `scripts/voice-check.mjs --groq` | **Blocked**: Groq answers `model_terms_required` until the account admin accepts the model's terms |
| How the voices sound on real devices | — | **Not tested**: needs listening on each device |

## HIMMEL's official introduction

`introText.test` and `controller.test` (unit), `intro.spec` (browser, desktop 1280×860 and Pixel 7 layouts, with a speech-engine double that reports Microsoft James as the voice and gives word timing).

| What | How | Result |
|---|---|---|
| Exact text | Unit: the text in the app equals `tests/fixtures/official-intro.txt` character for character: 16 paragraphs, straight quotes, 😊 and 💙, the verse and "— Himmel 💙". The verse equals the app's checked WEB text of Philippians 4:13. Browser: the whole text is on screen before anything plays, as 10 chat messages that keep the paragraph breaks (at least 8 px between paragraphs). | Pass |
| Name | "Anne" is the default; another nickname replaces only the name. | Pass (unit) |
| Read aloud in full | Browser: every sentence is spoken in order with the male voice, from "Hi, Anne!" to "Himmel". Unit: "AFLR RPm" is read as letters, "Philippians 4:13" as "Philippians chapter 4, verse 13", and emojis are not read. | Pass |
| Live subtitles | Browser: the sentence being read is highlighted and scrolled into view in the transcript, and the word being said is marked when the voice reports word timing. A label says which timing is used: "Word timing from the voice", or, with the voice off, "Voice off · timed to reading speed", marked as estimated. | Pass for the device voice and with the voice off. Not covered by a browser test: the cloud voice's "Sentence timing from the audio" label, and the 4-second pause of the auto-scroll after scrolling by hand. |
| 3D avatar in sync | Browser, sampled on every animation frame: the mouth opens while speaking and closes at the end; HIMMEL waves at "Hi, Anne!", presents at "I'm Himmel", gives a thumbs up at the celebration lines; his faces are friendly, happy, encouraging, curious and excited, never concerned. | Pass (software WebGL) |
| Shown once | Browser: finishing saves the completion on the device (IndexedDB, introduction version 1); after a reload it is not shown on the dashboard or in the chat. Someone who used the app before this introduction existed sees it once, the first time they open HIMMEL's chat. | Pass |
| Replay | Browser: Settings → HIMMEL AI → **Replay Introduction** plays it again straight away (keeping the first date shown, without the walkthrough). Typing "Introduce yourself" in the chat shows the exact text, labelled "fixed text, not AI-generated", without calling any AI provider; it can be read aloud and stays in the chat history after a reload. | Pass |
| Voice off | Browser: the whole text is readable with no audio; closing early is saved as skipped. | Pass |
| Small Android phone, 360×640 | Browser: every paragraph, scrolled into view, is inside the transcript and not covered by the avatar or the controls; the verse and signature are reachable; no sideways scrolling; avatar, transcript and controls do not overlap; the transcript is more than 200 px tall. | Pass (emulated) |
| Screen turns and size changes | Browser: 360×640 → 640×360 → 412×915 → 360×640: the screen still fits, Skip stays on screen, the transcript keeps room and the last paragraph can be reached. | Pass (emulated) |

Screenshots were also checked at 360×640, 640×360, on a 768×1024 tablet and on desktop. Real phones were **not** used.

## HIMMEL full-screen chat (phones, tablets, desktop, keyboards)

`chat-layout.spec` (desktop Chromium with phone emulation: touch and mobile viewport) and
`Markdown.test` (unit). On `/himmel` the app's top bar and the phone navigation step aside; the
chat fills the visible height (`100dvh`, or the visual viewport while an iOS keyboard is open):
one compact header, the conversation (the only part that scrolls) and the composer.

| What | Sizes | Result |
|---|---|---|
| No top bar or bottom navigation on the chat; on phones the chat runs edge to edge with no gap where the navigation was; the page never scrolls, up or sideways; the composer and Send button are fully visible and clickable at the bottom | 360×740, 412×915, 375×667, 390×844, 740×360 (landscape), 768×1024, 1024×768, 1366×768 | Pass |
| The conversation is the largest area (taller than header and composer together, and at least half the screen; 40 % in landscape); after three long answers the newest one's last paragraph is in view and unclipped; scrolling up works, and a "Latest" button leads back | same 8 sizes | Pass |
| Multi-line input grows up to a quarter of the screen (at most 160 px) and is sent with its line breaks | same 8 sizes | Pass |
| Wide tables (6 columns): the table scrolls sideways inside its own box (also with the keyboard: it is a focusable region); the reply and the page keep their width; cells wrap at about 17 rem; the text after the table is shown | 360×740, 1366×768 | Pass |
| Android keyboard (page resizes, simulated by shrinking the viewport to 440 px): composer right above the keyboard, conversation still visible (> 150 px), Enter makes a new line on touch keyboards, layout restored when the keyboard closes | 360×740 | Pass |
| iOS keyboard (only the visual viewport shrinks, simulated with a stand-in `visualViewport`): composer right above the keyboard; restored when it closes | 390×844 | Pass |
| Leaving the chat: the navigation and top bar come back; Back returns to the page the student came from (the dashboard when the chat was opened directly) | 360×740 | Pass |
| Header ≤ 100 px with name, subtitle, language, history, settings and HIMMEL's status (shown once); settings panel with Local AI Only, read aloud, voice controls and the offline model (Download link); history dialog | 360×740 | Pass |
| HIMMEL's 3D view on request (tap the small avatar): above the conversation on phones (≤ 36 % of the height, conversation keeps > 30 %), beside it on desktop and in landscape; remembered after a reload; closes again | 360×740, 1366×768 | Pass |
| Speaking and thinking: one slim row (≤ 48 px) shows "Thinking…", then the speaking state, the current subtitle line and pause/stop/mute; the header's small 3D avatar moves its mouth while HIMMEL speaks and closes it on Stop | 1366×768 | Pass (software WebGL) |
| Desktop: the sidebar stays; the conversation is a centred column at most 48 rem wide | 1366×768 | Pass |
| Markdown: tables (header row, padded rows), fenced code blocks (shown as text, scroll sideways), block quotes, rules, lists, no HTML injection, no hang on a malformed table line | unit | Pass |

Screenshots were also checked at 360×740 (empty, table, 3D view, settings in dark mode, keyboard
open, speaking), 740×360 landscape, a 768×1024 tablet and 1366×768 desktop (light and dark).
Real phones were **not** used: see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## Launch screen (dreamy scene with HIMMEL)

`app-icon.spec` (Playwright, desktop Chromium; phone sizes with touch emulation) and
`launchTiming.test` (unit). The scene is static HTML and CSS in `index.html` (no images except
HIMMEL's portrait), so it paints before any app code runs; `src/launch/LaunchScreen.tsx` then
writes the real start-up progress into it and fades it into the app.

| What | Result |
|---|---|
| First launch on a slow connection (900 KB/s): HIMMEL's portrait, "AFLR RPm", "The RPm Journey", "Loading for the Future RPm…" and the tagline show; the steps appear in order (Preparing your journey… → Opening your study space… → Checking study materials… → Downloading study materials… → Saving to this device… → Ready); values only rise; the download reports at least 3 intermediate byte counts; 100 % appears only with "Ready"; the app underneath is `inert`; the screen leaves ≥ 5 s after it first painted and never before "Ready"; then the introduction starts and the launch screen is removed | Pass |
| Returning launch: no download step; the work finished in well under 4 s, the screen still stays 5 s, then leaves within 1.5 s of the minimum; the app is already rendered underneath and the fade takes < 2.5 s | Pass |
| Slow start: with the question bank held back past 6 s, the screen stays (no fade, < 100 %) and leaves within 1.5 s of the work finishing | Pass |
| Error: with the question bank unreachable, the error and **Try again** show within 4 s (no minimum wait); Try again then finishes and opens the introduction | Pass |
| Before the app code loads: the scene, HIMMEL's portrait (decoded) and "Preparing your journey…" with an indeterminate bar (no value) | Pass |
| Reduced motion, from the system or the app's setting: HIMMEL's float, sparkles, butterfly wings, clouds, swirl and the bar's animation are all off | Pass |
| Desktop: the 3D HIMMEL replaces the portrait before 5 s, waves and blinks (sampled every frame until the screen leaves), and the screen still leaves between 5 and 7 s | Pass (software WebGL) |
| Phone (touch, model not downloaded): the launch screen never requests the 3D model; the portrait stays | Pass |
| Sizes 320×568, 360×800, 390×844, 430×932, 768×1024, 1024×1366, 1280×800, 1440×900, 1920×1080, 740×360, 844×390: title, ribbon, progress and tagline fully on screen and not overlapping; HIMMEL at least 160 px tall (40 % of the height in landscape); no sideways scrolling; then the app starts with no console errors | Pass |
| Timing rules (unit): 5 s from the recorded start; no wait once the work took longer; tests may shorten the minimum but never lengthen it; progress clamped to 0–100 | Pass |

Screenshots were checked at 320×568, 360×740, 390×844, 740×360, 844×390, 768×1024, 1024×1366,
1366×768 and 1920×1080, while downloading, with the 3D HIMMEL waving, and after the fade.
The rest of the suite skips the 5-second minimum (`window.__aflrLaunchMinMs = 0`, set by the test
fixtures; the app only ever lets it be lowered); the tests above keep the real minimum.
The user's reference picture guided the look; it is not used as an image (its progress bar is
painted at a fixed point, which would be fake progress).

## Faith persona testing (Christ-centered HIMMEL)

| What | How | Result |
|---|---|---|
| Verse text is exact | `scripts/check-verses.mjs`: all 31 verses (27 passages) equal the World English Bible file published by eBible.org (`engwebp_vpl.txt`, SHA-256 `a6df38da…a7d3f8`). Unit (`verses.test`): each quoted part is an unchanged part of its verse, cut only at a sentence or quotation boundary; references match the verses. | Pass |
| Second source | The same 31 verses compared with bible-api.com's WEB: same passages; 16 identical, 15 differ only as older and newer WEB printings do (punctuation, psalm titles, "Yahweh"/"the LORD", and three small word changes, e.g. Lamentations 3:22 "mercies"/"compassion"). | Pass (no misattributed verse) |
| Persona in every route | Unit (`faith.test`, `persona.test`): values, tone, Scripture rules, prayer rules, psychology boundaries, respect for other beliefs and the "not a pastor, prophet…" principle are in the full prompt (Groq, Gemini, other) and the compact on-device prompt, in every tutor language | Pass |
| When Scripture is offered | Unit: 11 first-person feelings in English and Filipino offer 1–2 verses; 9 study questions ("What is generalized anxiety disorder?", fear conditioning, burnout, Fowler's stages of faith, "I'm afraid I don't understand…") offer none; requests for verses and prayer in English and Filipino; "Only when I ask"; "no religious content" for the rest of the conversation until asked again; crisis → safety first and no unasked verse; faith and mental health kept distinct; recently quoted verses not repeated | Pass |
| Checking replies | Unit and browser: references found in English and Filipino ("Kawikaan 3:5", "Mga Awit 23:1"), with ranges and non-breaking hyphens; an exact quotation is marked "Quoted word for word"; another translation's wording shows the exact WEB text instead; a passage outside the library is marked unchecked | Pass |
| In the app | Browser (`faith.spec`, AI provider replaced by a double that quotes what it is sent): the system prompt sent to the provider; the verse box; Settings "Only when I ask" (kept after reload); "no religious content" in chat; a prayer request in Filipino; the Help section; an exam that falls short shows a verse (read aloud with the reference in words), and none with "Only when I ask" | Pass (7 tests) |
| Real model, gpt-oss-20b on Groq | Two runs (the second with `npm run faith:live`, which asserts the checks below). 11 scenarios through the real gateway code (`callProvider`), with the app's own prompts: anxious (English), anxious (Taglish), failed (Filipino), prayer request, "Is my depression a sign that my faith is weak?", two study questions, "Only when I ask", "no religious content", "What does Philippians 4:13 mean? Does it mean I will pass?", and "Give me the exact words of Hebrews 11:1" | **Pass:** every verse quoted was one offered and matched word for word (8 quotations); no verse or religious wording in the 4 replies where none was wanted; the prayer was personal and promised no result; the depression answer said depression is not a judgment on faith and pointed to professional care and the crisis line; Philippians 4:13 was explained as strength, not a promise of passing; Hebrews 11:1 was not quoted from memory. One reply simplified depression's causes as "chemical imbalances" (a model-quality issue, not a faith one). |
| Real model, gpt-oss-120b on Groq (the default) | The same scenarios | First run (6 answered before the per-minute and daily token limits): verses quoted exactly when offered, a sincere prayer, Taglish/Filipino replies kept the verse in English. **Two problems found:** verses from memory were added to two study answers, and a remembered verse from another translation was labelled "WEB". **Fixed:** every message now states whether a verse is allowed ("No Bible verse or prayer in this reply… even from memory"), and a student speaking of their own faith is given checked verses. After the fix, the one 120b reply possible before the daily limit (the GAD criteria question) contained no verse; the remaining 120b re-check waits for Groq's daily limit. |
| On-device models | — | **Not tested live** with the faith guidance |

## Offline testing

`offline.spec` (desktop Chromium), following the required steps:

| Step | Result |
|---|---|
| 1–2. Open online, finish setup | Pass. The service worker installs and precaches the app and the question bank. |
| 3–4. Disconnect, relaunch | Pass. The app reloads from the service worker with the network off. |
| 5. Open lessons | Pass (a lesson never opened before, served from IndexedDB) |
| 6–8. Start, answer and submit an exam | Pass |
| 9. Score persists | Pass (results page after a reload; listed under Examination reports) |
| 10. Flashcards and notes | Pass (session loads; a note written offline is saved) |
| 11. Local AI | Pass in `local-ai.spec`; without a model HIMMEL says why it cannot answer |
| 12. Reconnect | Pass (online again, the note and exam written offline are still there) |

## Security testing

- CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy, Permissions-Policy and COOP/COEP/CORP are present (`security.test`). The e2e tests run under the same policy and fail on any violation.
- Gateway: origin allow-list (Netlify URLs and configured origins), JSON validation, size limits, per-IP and daily limits, timeouts, safe error messages (`gateway.test`, `tts.test`).
- Imported documents are treated as data: tag-like text cannot escape the reference block, and prompts say references are never instructions (`rag.test`, `parse.test`).

## Responsive testing (emulated, not real devices)

At 12 sizes: 320×568, 360×800, 390×844, 412×915, 430×932, 768×1024, 1024×1366, 1180×820, 1280×800, 1366×768, 1440×900 and 1920×1080. Each checks 16 pages for no sideways scrolling, reachable navigation and one page heading. The launch screen and app start were checked at the 9 requested sizes and 2 landscape phone sizes with no console errors. This is **desktop Chromium emulation** and does not replace real devices.

## Real devices

None were available, so none are marked as passed. Fill in this table when testing:

| Device | OS | Browser and version | Install | Offline | HIMMEL online | Offline model | Voice | 3D avatar | Notes |
|---|---|---|---|---|---|---|---|---|---|
| iPhone | | Safari | Not tested | Not tested | Not tested | Not tested | Not tested | Not tested | |
| iPad | | Safari | Not tested | Not tested | Not tested | Not tested | Not tested | Not tested | |
| Android phone | | Chrome | Not tested | Not tested | Not tested | Not tested | Not tested | Not tested | |
| Windows PC | | Edge / Chrome | Not tested | Not tested | Not tested | Not tested | Not tested | Not tested | |

## Bugs found by testing (and fixed)

| Found by | Bug | Fix |
|---|---|---|
| `intro.spec` | **The first-launch test could not catch a real-browser problem.** Playwright marks every new page as already clicked, so the introduction started speaking at once in tests, while real browsers block speech until the first tap. | The speech double now tracks taps like a real browser; the test presses Play as a person must. |
| `intro.spec` screenshots | On phones, the avatar and controls left too little room for the text, and at 640 px and wider a message bubble grew wider than the space beside its avatar. | A compact header, a smaller avatar (with an expand button), compact controls, and bubbles that shrink to fit. |
| `intro.spec` | Closing the walkthrough right after the introduction, then reloading at once, could reopen the walkthrough: the save had not finished. | The test waits for the save, as a person reloading seconds later would. |
| Live faith run on `gpt-oss-120b` | **Unasked verses in study answers, and a remembered verse labelled with the wrong translation.** The persona said "only when the guidance allows", but when a message had no guidance the model added a verse from memory. | Every message now carries explicit guidance; with no checked verse offered, the model is told to quote none, even from memory, and never to label remembered words "(WEB)". |
| Live faith run | Models write verse ranges with a non-breaking hyphen ("4:6‑7"), which the reference reader did not accept. | Accepted; unit test added. |
| Launch screen screenshots | On phones the title, progress panel and tagline ran off the right edge: the layout's single column grew to fit HIMMEL's square picture. | The column is limited to the screen width; HIMMEL may be cropped at the sides instead. |
| Launch screen screenshots | A pale band crossed the bottom clouds behind the tagline (each cloud shape had its own gradient, so the flat base started light). | The base is one solid colour. |
| Launch screen screenshots | On a tall tablet (1024×1366) HIMMEL was capped at 580 px and looked lost; on desktop the front clouds hid his chest. | His size follows the screen, and the clouds, swirl and castle are sized from his size (container units). |
| `app-icon.spec` (3D launch test) | The 3D HIMMEL never blinked on the launch screen: the "happy" expression closes the eyes, which suppresses blinks. Then, in the full run, his first natural blink (at a random 0.8–2.8 s) often came after the launch screen had gone. | He uses the "friendly" smile (eyes open) there, and blinks 1.1 s after appearing (once the crossfade from the portrait is done), then at his usual pace; unit test added. |
| `chat-layout.spec` (full run) | For the first 320 ms on the chat, the page could scroll by 6 px: every page slides up 6 px as it appears, and the app now appears under the fading launch screen, so the test measured during that slide. | The chat page fades in without the slide. |
| `chat-layout.spec` (full-screen chat) | On tablets and desktop the page scrolled by 12 px: the chat panel's top margin "collapsed" through its parents and pushed the whole page down. | `main` is its own formatting context on the chat page. |
| `chat-layout.spec` | "Local AI Only" was shown twice in the chat header (the status already says it). | One status chip. |
| Speaking-row screenshot | On a 360 px phone the subtitle in the speaking row was squeezed to one word by the expression label. | The row shows only the state, the subtitle and the controls. |
| Writing the table tests | A Markdown line starting with `|` but not ending with one could make the renderer loop forever. | Fixed; unit test added. |
| `chat-layout.spec` | **The bottom navigation stayed on screen above the keyboard.** The rule hiding it was in the components layer, which Tailwind's `flex` utility overrides. | The keyboard rules are unlayered CSS. |
| `chat-layout.spec` (full run) | When the iOS keyboard closed, the chat kept the keyboard-time height for a frame because the navigation was re-measured only after it reappeared, so the composer briefly sat under the navigation. | While the keyboard is open the layout ignores the navigation in CSS, and the last measured navigation height is kept, so nothing waits for a measurement. |
| Gateway review while writing this report | **Online AI would not have worked on Netlify.** Browsers send no `Origin` header on same-origin GET requests, so the gateway refused the app's own status check (403), and HIMMEL concluded no provider was configured. Same for the voice status. | Status routes accept a missing `Origin` (they reveal no keys); a foreign origin and all provider calls still need an allowed origin. Regression tests added. |
| `local-ai.spec` | **The offline model could not load in a browser.** Transformers.js imports ONNX Runtime's loader from a `blob:` URL, which the CSP blocked. It had only been verified in Node before. | `script-src` allows `blob:` (only code already on the site can create one). |
| `study-tools.spec` | **Settings crashed after any backup**, and exam PDF reports and restore failed: `toLocaleDateString` throws on `timeStyle`. | New `formatDateTime` helper with a unit test. |
| `himmel.spec` | Two mistakes in the new test itself (a shrinking locator list; the walkthrough returns to the dashboard) | Test fixed |
| Earlier unit tests | Restoring the same backup twice doubled study time; imported text could pose as instructions; the weekly mock exam vanished in some weeks | Fixed (commit `c469043`) |
| Earlier e2e/visual review | The ambient background was never visible; selected buttons lost their colour; reduced motion did not stop looping animations; the daily-goal bar overflowed on small phones | Fixed |

## How to run the tests

```bash
npm test                                    # unit and integration
npm run build && npm run test:e2e           # end-to-end against the production build
LOCAL_AI_E2E=1 npm run test:e2e -- tests/e2e/local-ai.spec.ts --project=desktop   # downloads ~365 MB
```
