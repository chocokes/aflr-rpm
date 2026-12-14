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
| Unit and integration (`npm test`, Vitest) | **23 files, 150 tests, all passing** |
| End-to-end (`npm run test:e2e`, Playwright, desktop project) | **64 passed, 0 failed** (58 skipped: duplicates on the phone project, and the opt-in offline-AI test). The extended offline spec was also run on its own: pass. |
| Offline AI end-to-end (opt-in, real 363 MB model download) | **1 passed** |
| Production build (`npm run build`) | Pass. Content: 1,500 valid questions, 1,491 exam-ready, 0 structural errors. |
| Live AI gateway → Groq | **Pass** (chat and JSON mode) |
| Live AI gateway → Gemini | **Blocked** (see AI testing) |
| Real devices (iPhone, iPad, Android, Windows) | **Not tested** |
| Deployed site (HTTPS, install, auto-redeploy) | **Not tested**: not deployed |

## Functional testing

| Feature | How it was tested | Result |
|---|---|---|
| Navigation | `responsive.spec`: every page reachable at 12 sizes; `himmel.spec`: 16 pages; sidebar, rail and bottom navigation | Pass |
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
| HIMMEL identity | Intro text and speech, no tutor "KYLE" on any page, name origin, old `/kyle` links (`himmel.spec`, `persona.test`) | Pass |
| 3D avatar | Lip sync follows speech, pause and resume, mute, greeting, never during exams, 2D fallback without WebGL (`kyle-avatar*.spec`) | Pass (software WebGL) |
| App icon and launch screen | Manifest, icon sizes and alpha, favicons, real progress, reduced motion (`app-icon.spec`) | Pass |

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

## HIMMEL chat layout (phones, tablets, keyboards)

`chat-layout.spec` (desktop Chromium with phone emulation: touch and mobile viewport). The chat page
now fills exactly the visible height (`100dvh` minus the measured top bar and bottom navigation);
only the message list scrolls.

| What | Sizes | Result |
|---|---|---|
| Composer and Send button fully visible and clickable, never under the bottom navigation; the page itself never scrolls; after three long answers the message list scrolls and keeps at least 28 % of the screen | 360×740, 412×915, 375×667, 390×844, 768×1024, 1024×768, 1366×768 | Pass |
| Multi-line input grows up to a quarter of the screen (at most 160 px), stays clear of the navigation, and is sent with its line breaks | same 7 sizes | Pass |
| Android keyboard (page resizes, simulated by shrinking the viewport to 440 px): navigation steps aside, composer above the keyboard, Enter makes a new line on touch keyboards, layout restored when the keyboard closes | 360×740 | Pass |
| iOS keyboard (only the visual viewport shrinks, simulated with a stand-in `visualViewport`): same checks | 390×844 | Pass |
| Compact header (≤ 100 px) keeps name, subtitle, avatar, language and AI status; the avatar is a one-row strip (≤ 64 px) on phones; Local AI Only, read-aloud and the offline-model card (with its Download link) are in a collapsible options panel; nothing is lost | 360×740 | Pass |

Screenshots were also checked at 360 px (light and dark, keyboard open, options open) and on a
768 px tablet. Real phones were **not** used: see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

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

At 12 sizes: 320×568, 360×800, 390×844, 412×915, 430×932, 768×1024, 1024×1366, 1180×820, 1280×800, 1366×768, 1440×900 and 1920×1080. Each checks 16 pages for no sideways scrolling, reachable navigation and one page heading. The launch screen and app start were checked at the 9 requested sizes with no console errors. This is **desktop Chromium emulation** and does not replace real devices.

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
