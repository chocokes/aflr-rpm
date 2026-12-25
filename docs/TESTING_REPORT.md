# Testing report

What was actually tested, how, and the results. Anything not listed as tested here should be treated as **untested**. Open blockers are in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

**Date:** 2026-12-22 · **Commit:** see `git log` (this report is updated with each release).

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
| Unit and integration (`npm test`, Vitest) | **44 files, 425 tests passing** (1 file of opt-in live tests skipped) |
| End-to-end (`npm run test:e2e`, Playwright) | Full run on 2026-12-22: **246 passed (210 desktop, 36 phone), 0 failed**, 189 skipped (tests written for the other screen type, and the opt-in model download). The suites that use the question data were run again on the last build: 53 passed, 0 failed. Details: [complete QA report, section 16](../AFLR_RPM_COMPLETE_QA_REPORT.md#16-actual-test-evidence). |
| Offline AI end-to-end (opt-in, real 363 MB model download) | **1 passed** in an earlier release. Not rerun for the full-screen chat: its last check now reads HIMMEL's status from the chat header (the top bar is hidden there). |
| Production build (`npm run build`) | Pass. Content: 1,500 valid questions, 1,488 exam-ready, 0 structural errors. |
| Lesson fact-check (`scripts/review-lessons.mjs`, two reviewer models) | **47 of 47 lessons AI-checked, 0 open flags**: 14 statements corrected and re-checked, the other flags answered with cited sources (see the bug table and the QC report). **0 VERIFIED**: no named human expert has reviewed them. |
| Live AI gateway → Groq | **Pass** (chat and JSON mode) |
| Live faith persona → Groq | **Pass on `gpt-oss-20b`, 11 of 11 scenarios, in two runs** (the second with `npm run faith:live`); on `gpt-oss-120b` (the default model) 6 scenarios ran before the daily token limit was reached, which found two problems that were fixed (see Faith persona) |
| Live AI gateway → Gemini | **Pass** since 2026-12-23 (`gemini-3.5-flash-lite`, new key) |
| Real devices (iPhone, iPad, Android, Windows) | **Not tested** by checklist. One screenshot from the owner's Android phone found a layout bug (see the bug table). |
| Deployed site | <https://aflr-rpm.netlify.app>: checked from outside, see [The live site](#the-live-site). Installing it as an app was **not tested**. |

## Learning features (Readiness, Smart Flashcards, planner, XP, Weakness Analysis, greeting)

| What | How | Result |
|---|---|---|
| Formulas and rules | `src/lib/learning/learning.test.ts`, `src/ai/progress.test.ts`, `db.test` | Pass |
| All features in the browser, desktop and phone | `features.spec`: 15 tests on each | Pass (30 of 30) |
| Welcome sound (2026-12-23) | `features.spec`, desktop and phone, simulated voice: on by default and spoken on each of 3 openings; with sound blocked before the first tap, one tap anywhere starts him once, also when that tap opens another page; off, silent on each of 3 openings, also after a tap | Pass (not heard on a real phone) |
| Offline (network off after the first visit) | `features.spec`: greeting, score, new plan, cards, a review, achievements, explanation | Pass |
| Backup → reset → restore of the new tables | `features.spec`: same records, XP not paid twice | Pass |
| Upgrade from the previous release in the same browser profile | The previous production build with 6 exams, a note, a plan and flashcards; then this build through the app's own **Update** button; every table compared row by row | Pass, database 2 → 3. The first run replaced the old untouched plan items; fixed so an existing plan is kept (unit test added). |
| Explanation by the real AI | The gateway code with a real Groq key (`gpt-oss-120b`) in English, Filipino and Taglish | Pass: 18 of 18 parts passed the number check. Found and fixed: Taglish came back in English; "later half" was read as one exam. |
| Layout | `layout-audit.spec`: every screen with and without a study history, 46 sizes | Pass, 0 defects |
| Contrast | Rendered pixels behind every text, dark and light at 390 px, dark at 1366 px, 8 screens | Pass. The samples the tool listed were checked by eye: text sliding under the header, and chart tick marks, not text. |

## Question bank audit

| What | How | Result |
|---|---|---|
| Structure of all 1,500 items | `npm run qc`: four different options, valid key, topic, difficulty, explanation, references, unique IDs and texts | Pass, 0 errors |
| Every answer against a source | Named source and quote per item in `content/validation/evidence.json`; calculations repeated by a script | 1,353 verified (1,294 academic source, 25 Philippine law or PRC document, 34 calculation), 145 without an open source, 2 duplicates |
| Every answer against two AI models that do not see the key | `npm run crosscheck` | 1,488 full agreement; 12 disputed items are held out of every exam |
| Corrections | IDs and option positions compared with the previous release; before and after recorded | 547 corrections in 522 items; no key moved to another option |
| Status in the app | `audit-status.spec`, desktop and phone: mock exam uses only verified items, label in results, filter and record in Content Review, nothing revealed before submission | Pass |
| Review by a licensed professional | – | **Not done** |

Details: [QUESTION_BANK_AUDIT.md](QUESTION_BANK_AUDIT.md).

## Whole-app health check

`health.spec` opens 22 addresses, follows every internal link found on them, and fails on a console error, an unexpected warning, a failed request, a broken picture, an unhandled promise rejection or a "Page not found". It also requests every file that the installed app stores. Result: pass on desktop and phone. Three known warnings are allowed by name: software graphics, no WebGPU adapter on the test machine, and a deprecation notice inside `@react-three/fiber`. The AI gateway does not exist on the local test server, so its requests are left out here and were checked on the live site.

## Functional testing

| Feature | How it was tested | Result |
|---|---|---|
| Navigation | `responsive.spec`: every page reachable at 12 sizes (on phones the chat has a Back button instead of the bottom navigation); `himmel.spec`: 16 pages; sidebar, rail and bottom navigation; `chat-layout.spec`: navigation returns after the chat | Pass |
| Dashboard | `offline.spec`, `glass.spec`, `app-icon.spec` (headline, stats, quick actions) | Pass |
| Database persistence | Exam resume after reload (`exams.spec`), flashcards after reload, notes after reload (`study-tools.spec`), exam service against IndexedDB (unit) | Pass |
| Database migrations | v1 → v2 upgrade keeps data and back-fills fields (`db.test`) | Pass |
| Exam generation | All 9 modes (Reviewer Import: see below), filters, PRC weights, determinism, eligibility of reviewed items only (`generator.test`); Random and Mock Board in the browser (`exams.spec`) | Pass |
| Exam scoring | RA 10029 rule (≥75% weighted average, no subject below 60%), 20/20/20/40 weights, blanks (`scoring.test`, `exams.spec`) | Pass |
| Autosave | Answer, mark, reload mid-exam, resume at the same question with the same answers, marks and time (`exams.spec`, `startup.spec`); timer auto-submit | Pass |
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
| 3D avatar (new model, `rg141uu1.glb`) | Lip sync follows speech, pause and resume, mute, greeting, listening, never during exams, 2D fallback without WebGL and after losing the graphics context, only the new model file requested (`kyle-avatar*.spec`; see [HIMMEL's new 3D model](#himmels-new-3d-model)) | Pass (software WebGL) |
| App icon and launch screen | Manifest, icon sizes and alpha, favicons; the magical 3D book launch screen: real progress, 10-second first launch, 5-second later openings (also offline) and none on a refresh (`startup.spec`, see [Opening or refresh](#opening-or-refresh)), slow start, errors, the HIMMEL introduction afterwards, clearing data, the 3D opening sequence, the CSS and still books, reduced motion, 11 sizes (`app-icon.spec`, `launchTiming.test`, `firstLaunch.test`, `bookMode.test`, `bookTimeline.test`) | Pass |

## AI testing

| # | Scenario | How | Result |
|---|---|---|---|
| 1 | Groq success | **Live:** gateway → Groq (`openai/gpt-oss-120b`) answered a psychology question in 0.7 s, and JSON mode in 0.5 s. Unit: router uses Groq first. | **Pass (live)** |
| 2 | Groq rate-limit → Gemini | Unit: 429 is not retried, Groq cools down for the advised time, Gemini answers | Pass (simulated) |
| 3 | Gemini failure fallback | Unit: Groq → Gemini → other, with the switch reported | Pass (simulated). Live: each provider answers on its own; the switch itself was not provoked on the live site. |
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
| 3D avatar in sync | Browser, sampled on every animation frame: the mouth opens while speaking and closes at the end; HIMMEL bows at "Hi, Anne!", plays his explaining motion at "I'm Himmel", hops at the celebration lines; his faces are friendly, happy, encouraging, curious and excited, never concerned. | Pass (software WebGL) |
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

## Reviewer Import Examination

Exams built only from the questions saved with Reviewer Import. Code: `src/lib/exam/reviewer.ts`
(which saved questions are eligible, sources, order, count), `createReviewerAttempt` and
`attemptQuestions` in `src/lib/exam/service.ts`, `src/pages/exams/ReviewerExamSetup.tsx` and
`ReviewerItemInfo.tsx`. Tests: `reviewer.test` and `reviewer-service.test` (Vitest, the second
against IndexedDB), and `reviewer-exam.spec` (Playwright). The browser test imports two text
reviewers **through the Reviewer Import page** (approve, choose a missing subject, choose a missing
answer, tick "I checked the answer is correct" for some items) and saves them; nothing is put in
the database behind the app's back. The two reviewers (`tests/e2e/reviewer-exam.data.ts`) are
original practice items on standard textbook facts, not PRC questions or keys.

| # | Acceptance test | How | Result |
|---|---|---|---|
| 1 | The new card appears | "Reviewer Import Examination", its description and a "New" badge, in order after Topic and before Weakness-Based | Pass |
| 2 | Previous imports are listed | Both reviewers, newest first, with file name, import date and subject; a damaged import record is skipped, an import with no saved questions is not offered, and questions whose reviewer was deleted are counted but not offered (unit) | Pass |
| 3 | Choosing a reviewer loads its saved questions | The exam shows each saved stem, the four choices in the file's order, the file name and page, and "Answer key verified" | Pass |
| 4 | Counts are accurate | Reviewer A: 5 saved, 3 verified, 2 need review; B: 3 saved, 1 verified, 2 need review; available: A 3, A+B 4 (verified), A+B 8 (with unverified) | Pass |
| 5 | The count never exceeds what is eligible | Typing 10 with 3 available gives 3; "All available" follows the number; the service clamps too, and refuses a reviewer that no longer exists (unit) | Pass |
| 6 | Answer keys are preserved | The exam's questions are exact copies of the saved records (unit); results show the reviewer's key and the examinee's answer side by side; an item with no key in the file shows "The reviewer had no answer key for this item" | Pass |
| 7 | Scoring is correct | Right, wrong, right, blank → Total 4, Correct 2, Incorrect 1, Unanswered 1, 50.0 %, "Not yet passing" at 75 %, time used "of 10 min"; the answered items (not the blank) update the question statistics. Unscored practice of 8 items answered by the keys → 100 %, no pass or fail, statistics unchanged | Pass |
| 8 | The original records are not changed | The `imports` and imported `questions` records and review overrides, read from IndexedDB before and after both exams, are identical | Pass |
| 9 | Several reviewers at once | A + B together; "As in the reviewer" order follows the reviewers in the order chosen, then each file's own order | Pass |
| 10 | Works offline | After the service worker took control, the network was switched off: the setup screen, a new exam, its submission and results all worked | Pass |
| 11 | Existing modes still work | `exams.spec` (Random, Mock Board, timer, practice mode), `offline.spec` and the full run below | Pass |

Also checked:

| What | Result |
|---|---|
| Unverified answer keys are used only in unscored practice: a warning on the setup screen, a banner during the exam, "Answer key not verified" on each such item, "Unscored practice" instead of pass or fail, "Practice" in the history, and no effect on the dashboard average, analytics, weak topics or question statistics | Pass |
| Explanations: the reviewer's own explanation is labelled "Explanation from your reviewer"; an item without one says so (nothing is generated); "Ask HIMMEL for an AI explanation" is labelled as AI and separate, and is hidden once the question has been deleted | Pass |
| Deleting the reviewer and its saved questions after the exam: the results still show all 4 questions, their text and the score; the setup screen then lists only the other reviewer | Pass |
| Rejected, draft and incomplete records (no stem, fewer than two choices, a key pointing at no choice, an unknown subject) are never used (unit) | Pass |
| A reviewer saved on the Import page offers "Create an exam from this reviewer", which opens the setup with that reviewer chosen | Pass (phone) |
| Phone (Pixel 7 emulation): the setup panel fits the screen with no sideways scrolling; screenshots checked on phone (light and dark) and desktop | Pass (emulated; not a real phone) |

## The live site

<https://aflr-rpm.netlify.app>, checked with plain web requests. The security, file and script checks ran on 2026-12-22 on the previous site (`aflr.netlify.app`, since removed); the AI rows ran on 2026-12-23 on this one.

| What | Result |
|---|---|
| HTTPS; `http://` redirects to it (301) | Pass |
| Security headers from `netlify.toml` (CSP, HSTS, COOP/COEP/CORP, nosniff, Permissions-Policy) | Pass |
| The model served is the same file as in the repository (same SHA-256) | Pass |
| Service worker and web app manifest are served with the right types | Pass |
| No Groq or Gemini key pattern in the main JavaScript file | Pass |
| `/api/ai/status` | Groq, Gemini and the third slot (Groq 20B) are configured |
| One question through Groq | Pass: HTTP 200, correct answer (`gpt-oss-120b`) |
| The same question through Gemini | Pass: HTTP 200, correct answer (`gemini-3.5-flash-lite`) |
| The same question through the third slot | Pass: HTTP 200, correct answer (`gpt-oss-20b`) |
| Answers through Groq, HIMMEL in 3D, speech started | Seen in the owner's screenshot (Android phone, Chrome) |
| Installing as an app, offline use of the installed app | **Not tested** on the live site |

## HIMMEL's new 3D model

The owner's `rg141uu1.glb` replaced the previous model everywhere on 2026-12-22. What the file
contains and what was added to it is in [HIMMEL_AVATAR.md](HIMMEL_AVATAR.md).

| What | How | Result |
|---|---|---|
| The exact upload is used | Unit: the stored source has the upload's SHA-256, and the shipped file records it as its source. Same 23,642 vertices and 38,845 triangles, the same proportions (bounds within 1 cm on a 1.8 m figure, surface area within 0.5 %) and the same material values | Pass |
| The old model is gone | Unit: `public/kyle/` no longer exists. Browser: the only model file requested is `/assets/models/himmel.glb`, and nothing is requested from `/kyle/` | Pass |
| Limits of the upload are recorded | Unit: 0 bones, 0 clips, 0 morph targets in the upload; the manifest lists the added parts separately | Pass |
| Added motions | Unit, against the shipped file: idle, talk, greeting, explaining, celebration, listening, thinking and concerned play when they should and return to idle; no pose drifts when held for 20 s. Every motion was also looked at in rendered pictures at four moments | Pass |
| Eyelids and mouth | Unit: the painted face shows untouched at rest; the frown turns into a smile; each vowel has its own opening. Pictures of 20 combinations (5 vowels, smiles, blink, wink, happy eyes, eye movement, eyebrows) were checked | Pass |
| Voice sync | Browser (simulated voice): the mouth moves while speaking, closes on pause, on stop and with the voice off, moves again on resume, and is closed at the end of the introduction | Pass |
| Listening and thinking in the chat | Browser: he listens while a message is being written and relaxes when it is cleared. Thinking while a reply is prepared: unit (motion) and the existing chat tests (state) | Pass |
| Downloading | Browser: phones ask first; the file is kept on the device and the next visit does not ask or download again | Pass |
| Failure handling | Browser: without WebGL, and when the graphics context is lost, his 2D portrait (a still of the same model) appears and speech goes on | Pass |
| Framing | Unit: his head, hair and shoes stay inside the view for six shapes from very wide to very tall. Screenshots checked: introduction (small and large) at 390×844, 360×640, 844×390, 820×1180, 1180×820, 1440×900 and in dark mode; chat header, chat 3D view and dashboard | Pass (Chromium emulation) |
| Speed on real phones, tablets and PCs; Safari and Firefox | Needs real devices | **Not tested** |

## Launch screen (the magical 3D Psychology book)

`app-icon.spec` (Playwright, desktop Chromium with software WebGL; phone sizes with touch
emulation) and the unit tests `launchTiming.test`, `firstLaunch.test`, `bookMode.test`,
`bookTimeline.test` and `backup.test`. The sky, castle, butterflies, title and progress panel are
static HTML and CSS in `index.html`, so they paint before any app code runs;
`src/launch/LaunchScreen.tsx` writes the real start-up progress into them, chooses how to draw the
book and fades into the app. The 3D book (`src/launch/book/`: `StartupScene`, `MagicalBook3D`,
`MagicalParticles`, `MagicalEnergyRings`, the `bookTimeline` state machine) is three.js / React
Three Fiber, loaded as a separate chunk. HIMMEL is no longer on the launch screen.

**Acceptance tests (the seven requested):**

| # | What | Result |
|---|---|---|
| 1 | Fresh installation on a slow connection (900 KB/s): `data-first-launch="true"`; the book, "AFLR RPm", "The RPm Journey", "Loading for the Future RPm…" and the tagline show, with no picture of HIMMEL; the steps appear in order (Preparing your journey… → Opening your study space… → Checking study materials… → Downloading study materials… → Saving to this device… → Ready); values only rise; at least 3 intermediate download values; 100 % only with "Ready"; the app underneath is `inert`; the first launch is **not** marked completed while it plays; the screen leaves **≥ 10 s** after it first painted, never before "Ready", and within 1.5 s of both; then the HIMMEL introduction opens. Afterwards the database holds `hasCompletedFirstLaunch: true` and the onboarding record has no `introCompletedAt` | Pass |
| 2 | Opened again after the first launch (which itself took ≥ 10 s): `data-first-launch="false"`, no download step, the work finished in under 4 s, the screen leaves between **5 and 6.5 s**, the fade takes < 2.5 s | Pass |
| 3 | Close and reopen: every page of the browser profile closed, a new page opens the app: 5 to 6.5 s, then the introduction | Pass (same browser profile, emulated; not an installed app on a device) |
| 4 | Offline reopening: after the service worker took control, the network is switched off and the app opened again: 5 to 6.5 s, start-up reaches "Ready" from the cached files and IndexedDB, and the app opens (introduction, then the dashboard) | Pass |
| 5 | Slow start: with the question bank held back past 11.5 s (beyond the 10 s minimum) the screen stays up, still says "Downloading study materials…", the bar is below 100 % and the first launch is not marked completed; once released, it leaves within 1.5 s of "Ready" | Pass |
| 6 | The HIMMEL introduction: it opens after the first launch; opening the app again before finishing it gives the 5 s launch and the introduction again (the launch record never marks it); once skipped, the next opening is the 5 s launch straight into the dashboard | Pass |
| 7 | Clearing the data: Settings → **Delete all data on this device** → the app restarts with `data-first-launch="true"` and a launch of **≥ 10 s**, then the introduction. Clearing the site's data in the browser (DevTools `Storage.clearDataForOrigin`) also gives `data-first-launch="true"` | Pass |

### Opening or refresh

What a page load is, is decided once, before anything is painted, and never by a component mounting (`src/launch/startKind.ts`):

1. `public/theme-init.js` reads the browser's Navigation Timing in the page head. A reload, a tab the browser had dropped, or a full page load that started inside the app marks the page `data-start="restore"`, and `src/launch.css` then never draws the launch screen.
2. The first-launch record in the app's database (Dexie, `meta` table, key `launch`) tells a first launch from a later opening. No `sessionStorage` is used.
3. Moving between pages is not a page load, so it never gets there. Once the launch screen has gone its markup is gone too, so a remount or a hot reload finds nothing to show.

`startup.spec` (real times, production build) looks at every drawn frame, so a launch screen that only flashes fails too. Desktop and phone emulation, 9 tests on each, 2026-12-23:

| Scenario | Expected | Result |
|---|---|---|
| First-ever opening | 10 s | Pass; the record is saved once and not rewritten later |
| Normal later opening | 5 s | Pass (5 to 7.5 s allowed; the machine was busy) |
| Browser refresh, `location.reload()`, a refresh during the 5 s | No launch screen | Pass: 0 frames, no 3D book file requested, no timer |
| Refresh on the dashboard | Straight back to it | Pass, also three times in a row |
| Refresh in the HIMMEL chat | Same page and saved conversation | Pass: it continues as the same saved chat. An answer cut off by the refresh is marked, with **Try again**. A new, empty chat stays empty |
| Refresh during an examination | Same saved state | Pass: same question, answers, marks and attempt; the clock goes on from the last save (every 5 s) |
| Moving between pages, Back and Forward | No launch screen | Pass: 0 frames |
| Closed and reopened | 5 s | Pass (same browser profile; not an installed app on a device) |
| Refresh during the first launch, with the download held back | No second launch screen | Pass: the setup finishes, the record is saved, the next opening is 5 s |
| Refresh on a device whose data was cleared | 10 s (it is a first launch) | Pass |
| A failed download on a refresh | Said at once, with a retry | Pass; the first version of this message was invisible (a `hidden` attribute won over the style), found here and fixed |
| HIMMEL's welcome | On an opening, not on a refresh | Pass |

Also checked by script: pressing **Update** in the previous release (`80b09e8`) with this one deployed: 0 launch frames and back on My Study Planner in 0.2 s. Hot reload of six source files on the development server: 0 launch frames, no page load. The page was complete 0.3 s after a refresh on the test machine and 0.7 to 1.1 s with the processor slowed six times. **Not tested:** real phones, Safari, Firefox, and tabs dropped by a real low-memory phone (unit test only).

### Google Chrome and Safari recommendation

What it does and what each device allows: [BROWSERS.md](BROWSERS.md). Tests: `browser-reminder.spec` (production build), `detect.test`, `record.test`, `external.test`, `storage.test`. 2026-12-25.

**All of this is emulation:** Chromium with the user agent, screen and touch of the other browser. It shows what AFLR RPm decides, displays and saves. It does not show what the real Facebook, Messenger, Chrome or Safari do after the button is tapped. **Not tested on any real phone, iPad, Mac or in-app browser.**

| # | Scenario | Result (emulated) |
|---|---|---|
| 1 | First launch, Android Chrome | Pass: no recommendation in any drawn frame, launch screen and introduction as before, then Subjects; `lastConfirmedBrowser: chrome-android` |
| 2, 3 | First launch, iPhone Safari and iPad Safari (the iPad says it is a Mac) | Pass, the same |
| 4 | First launch, Facebook (Android and iPhone) | Pass: the recommendation first; until it is answered no launch screen frame, no introduction, no download, no launch record |
| 5 | First launch, Messenger (Android and iPhone) | Pass, the same |
| 6 | First launch, desktop Chrome (and Safari on a Mac) | Pass: no recommendation |
| 7 | First launch, unsupported browsers: Edge, Firefox, Samsung Internet, an unknown in-app browser | Pass: recommendation, one click to stay |
| 8 | Opening the external browser | Android: the link is exactly the documented format, to exactly the Subjects page, once per tap even when tapped twice. Blocked, covered, Chrome missing, and an error page in its place: each gives an honest answer and the steps, never a claim of success, no new tabs, no reload. iPhone, iPad, Windows: copies the link and shows the steps, no navigation. **Whether Chrome really opens needs a real Android phone.** |
| 9 | Manual instructions | Pass: fit the device and the app; the link is really on the clipboard; a refused copy is reported as refused |
| 10 | Refresh after the browser is confirmed | Pass: 0 frames of the recommendation, launch screen or introduction |
| 11 | Internal navigation | Pass: none |
| 12 | Closed and reopened | Pass: none, also after "Continue in this browser" (`sessionStorage` is gone by then, IndexedDB remembers) |
| 13 | Existing study records | Pass: a note made in "Facebook" is still there after the recommendation; launch and introduction records unchanged |
| 14 | Backup and restore | Pass: the backup from the recommendation restores in a separate "Chrome" profile; the browser record does not travel with it |

| Also checked | Result |
|---|---|
| Detection | 51 browsers and apps by user agent and brand list, and the head script gives the same answer for each |
| Real launch times | Reading the recommendation for 3 s does not shorten the first launch: still 10 s |
| Its own code or styles cannot be downloaded | The app opens without it. The first two versions left an empty page here; found by this test and fixed |
| Storage | `navigator.storage.persist()` asked once per opening; a save refused with `QuotaExceededError` shows a message |
| Look | 11 sizes from 320 × 454 to 1920 × 1000, light and dark: no sideways scrolling, buttons in reach. Text at 150 % and 200 %: the same. Lowest text contrast 5.5:1 (measured against the drawn pixels). axe-core: no violations. Keyboard: in order, with a visible focus ring |
| Regression | All unit tests (577 passed, 1 skipped) and all browser suites on the desktop layout, plus start-up, introduction, features and layout on the phone layout. One existing test is unsteady on this machine: the 3D book test in `app-icon.spec` sometimes misses the short "awakening" phase, because software 3D draws only a few frames a second. Run alone, it failed 3 of 8 times on the previous release and 1 of 11 on this one |

**The book and the rest of the screen:**

| What | Result |
|---|---|
| Desktop 3D book, sampled on every animation frame until the screen has gone: the scene draws before 4.5 s; phases in order closed → awakening → opening → revelation → idle → transition; it starts closed (cover angle 0); the cover only ever opens and lies open at π − 0.2 rad; the Ψ is dim while closed and lights up (glow > 0.9) once awake; the loose pages turn; "Psychometrician" is fully revealed in the idle phase; the full sequence (idle after > 3.1 s) on the first launch and the book holds open > 1.5 s before leaving; it stays open through the burst and fade; leaves between 10 and 11.5 s; the canvas and its debug hook are gone afterwards | Pass (software WebGL) |
| Desktop 3D book on the next launch: the short sequence (idle by 2.9 s plus one slow frame), the same checks, 5 to 6.5 s | Pass (software WebGL) |
| Without WebGL: the CSS book is used (`data-book="css"`, full sequence on a first launch); its cover starts flat, passes the upright middle and ends turned 180° on its spine; the word shows; no canvas; ≥ 10 s | Pass |
| Reduced motion (system setting or the app's setting), before any script: sparkles, butterfly wings, clouds, small books, aura and the bar's animation are off, and the book is shown already open with the word showing | Pass |
| Reduced motion with the app running: `data-book="static"`, no 3D canvas | Pass |
| A start-up error: shown within 4 s with **Try again** (no minimum wait), the first launch is not marked completed; Try again finishes and opens the introduction | Pass |
| Before the app code loads: the scene, the book's accessible label, "Preparing your journey…" and an indeterminate bar (no value) | Pass |
| Phone: starting the app requests no 3D model or AI model file (`.glb`, `.gltf`, `.gguf`, `.onnx`, `.safetensors`, Hugging Face) | Pass |
| Sizes 320×568, 360×800, 390×844, 430×932, 768×1024, 1024×1366, 1280×800, 1440×900, 1920×1080, 740×360, 844×390: title, ribbon, progress and tagline fully on screen and not overlapping; the book fully on screen, centred in its area, not overlapping the progress panel and a good size; no sideways scrolling; then the app starts with no console errors | Pass (CSS book: the tests shorten the minimum, too short to start the 3D scene) |
| Unit: 10 s first / 5 s later minimum, tests may only lower it; the first-launch record (fresh install, already-installed app, completed only on request, never touches the onboarding record, deleting the database restores the first launch, a storage error gives the 5 s launch); renderer choice and device tiers; the timeline (phase order, fitting to the time left, cover never closes, pages, flutter); a backup restore keeps the launch record | Pass |

Screenshots of the 3D book were checked at 390×844, 360×740, 844×390, 768×1024, 1366×768 and
1920×1080, from closed to open, and of the CSS and still books on phone and desktop. All of this is **desktop Chromium emulation**; smoothness on real phones and
tablets is not known (see [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)).
The rest of the suite skips the minimum (`window.__aflrLaunchMinMs = 0`, set by the test
fixtures; the app only ever lets it be lowered); the tests above keep the real minimum.
The user's reference picture guided the look; it is not used as an image (a static open-book
picture would not be an opening animation, and its progress bar is painted at a fixed point).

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
| Final regression (`features.spec`) | **Old XP came back after "Reset study progress"** when the reset was pressed while XP, badges and readiness were being updated in the background. The update had read the old records and saved its result after the reset. Restoring a backup with "replace" had the same gap. | A reset or a replacing restore marks the records as new; an update that started before it saves nothing and runs again. `sync.test` reproduces both cases (they fail without the fix). |
| Final regression | Two mistakes in the tests: `offline.spec` left the page before the note was stored (the list shows it a moment before the dialog closes), and `qa-study.spec` looked for the Edit button before the card was drawn | Both tests wait for the right moment |
| Layout check at 320 px | **The filter lists of Content Review ran off the screen** after a third list ("Reference check") was added; long option texts made each list wider than the page. | The lists are limited to the width of the page, also in Import and Notes. |
| Question bank audit | **6 answers and 57 explanations needed a correction**: outdated terms or editions, a wrong agency or law, one factual error, and 43 explanations that said "the first option" although the choices are shuffled. No key pointed at the wrong option. | Corrected; before and after in [QUESTION_BANK_CORRECTIONS.md](QUESTION_BANK_CORRECTIONS.md). |
| Question bank audit | **The right answer was the longest option in 57% of the items**, so an examinee could guess it by length. | 481 answers shortened. It is now 46%; still above chance (25%), see the limitations. |
| Question bank audit | Questions without a confirmed answer could appear in the mock board exam, without a label. | The mock uses verified items only; every other place shows the status. |
| Failure tests (blocked database, missing code file) | **A page that crashed left a blank white screen, and a stuck download or database left the launch screen on forever.** | An error page with Reload, a clear message when start-up is stuck, and time limits on the connections. |
| axe-core on every page | 9 kinds of accessibility violations (one critical), and an exam timer that screen readers never announced. | Labels, landmarks and headings corrected; the timer announces the remaining time. 0 violations now. |
| **Owner's screenshot, Android phone** (Chrome, 360 px wide) | **In the chat's 3D view, the subtitle ran over the pause, replay and stop buttons.** The panel's height is fixed on phones; when the status, a long lip-sync note, three subtitle lines and two rows of buttons did not fit, the subtitle's box shrank but its text did not. An earlier check had noticed that the speed selector was cut off there and wrongly left it as cosmetic. | On phones the panel has one status line, one row of buttons and gives the rest to the subtitle, in whole lines (up to 5 instead of 3). The text can no longer leave its own space. Volume, speed and the subtitles switch are in the chat settings. A new test checks 8 screen sizes and large text; on the old build it fails at the owner's screen size (33 px of overlap), with the fix it passes. |
| Same screenshot | HIMMEL was cut off in a straight line above the panel's lower edge. | He now stands behind the panel's edge. |
| `chat-layout.spec` (one failure on a busy machine) | **Scrolling up in the HIMMEL chat right after tapping the message box could jump back to the newest message.** About a third of a second after the box is focused (when a keyboard is up) the chat returned to the end if the reader *had been* there, without looking at where they were now. | That step now uses the same check as new messages: it follows only if the reader is still near the end. A new test at 8 screen sizes holds the delayed step and runs it right after a scroll; against the old code it fails, with the fix it passes. |
| `responsive.spec` (4 of 12 sizes, only while other tests ran) | The test itself: the Weakness page is blank for a moment while it reads the database, and the test could measure it before it had any content. | The test waits for the page's heading first, and still reports a page that never gets one. |
| Pictures of the new model's held poses | **HIMMEL's head slowly turned over when a pose was held.** Procedural head movement was added on top of the bone each frame, but the animation mixer does not rewrite a bone whose value has not changed, so the offsets piled up. The previous model's motions never held still, which hid it. | The pure motion pose is put back before each update. A unit test holds each pose for 20 s; it fails without the fix. |
| Review of the download code | On the very first visit the service worker is not running yet, so the downloaded model was not kept, and phones asked to download it again on the next visit. A cached copy of any version also counted as "already downloaded". | The page stores the model itself on the first visit, and only the current version counts. Browser test on both projects. |
| Lesson fact-check (two reviewer models; every flag checked against sources) | **14 lesson statements were wrong or loose.** RA 10029: psychometricians score "objective and structured *personality*" tests (the lessons said "structured attitudinal"), always under a psychologist's supervision (missing), and the report-signature rule comes from the implementing rules, not the Act; heritability of intelligence given as .50 "in adulthood"; a true negative labelled a "hit" without explanation; standard deviation defined as the "average distance" from the mean; social loafing credited only to Ringelmann; the "risky shift" equated with group polarization; an ambiguous brainstorming sentence; China's 2200 BCE testing date without the documented Sui-dynasty start; alpha vs KR-20; CBCL vs its Teacher's Report Form; assessment-center origins; interests vs performance; Kübler-Ross's "stages" as a fixed sequence. One of my own earlier adjudications had cited the Act for the IRR's signature rule. | Corrected with sources and re-checked by both reviewer models; the wrong citation was dropped with that lesson's re-review. 47 of 47 lessons now pass (0 open flags). Most flags were reviewer errors (e.g. "RA 10667" for psychometricians, a nonexistent WAIS-5, "no such test" for the PUP and PPP) and were adjudicated with cited sources instead. |
| `chat-layout.spec` (intermittent at iPad sizes) | **Scrolling back in the HIMMEL chat could be pulled down to the newest message again.** The chat follows new text only while the reader is near the end, but a layout change (a message rendering, the list resizing) could land after the reader had scrolled up and before the scroll event recorded it, so the chat still followed. | The chat follows only if the reader was near the newest message both at the last known position and now; sending a message or opening a chat still always jumps to the newest message. Before: the check failed 1–2 of 12 times on repeat. After: 32 of 32, and `chat-layout`, `himmel` and `faith` specs all passed on both projects. |
| `intro.spec` (intermittent under software WebGL) | **HIMMEL's wave could be skipped.** A gesture started only if a rendered frame fell inside its sentence, so a sentence shorter than the time between two frames (a slow device, the frame-rate cap, the sped-up test voice) never got its gesture. Measured: under SwiftShader about 5 frames a second were drawn, and the greeting lasted 170–220 ms at the test's voice speed. | Each frame now also looks at the sentences spoken since the previous frame and cues the latest one with a gesture of its own, unless the current sentence has one (`cueIndex`, with unit tests). Before: the check failed 2 of 6 times on repeat. After: 6 of 6, and the full `intro` and `kyle-avatar` specs passed on both projects. |
| `intro.spec` | **The first-launch test could not catch a real-browser problem.** Playwright marks every new page as already clicked, so the introduction started speaking at once in tests, while real browsers block speech until the first tap. | The speech double now tracks taps like a real browser; the test presses Play as a person must. |
| `intro.spec` screenshots | On phones, the avatar and controls left too little room for the text, and at 640 px and wider a message bubble grew wider than the space beside its avatar. | A compact header, a smaller avatar (with an expand button), compact controls, and bubbles that shrink to fit. |
| `intro.spec` | Closing the walkthrough right after the introduction, then reloading at once, could reopen the walkthrough: the save had not finished. | The test waits for the save, as a person reloading seconds later would. |
| Live faith run on `gpt-oss-120b` | **Unasked verses in study answers, and a remembered verse labelled with the wrong translation.** The persona said "only when the guidance allows", but when a message had no guidance the model added a verse from memory. | Every message now carries explicit guidance; with no checked verse offered, the model is told to quote none, even from memory, and never to label remembered words "(WEB)". |
| Live faith run | Models write verse ranges with a non-breaking hyphen ("4:6‑7"), which the reference reader did not accept. | Accepted; unit test added. |
| `reviewer-exam.spec` (phone) | **On phones the Reviewer Import Examination panel was wider than the screen** (716 px on a 412 px screen) and cut off: a long, single-line topic list made the page's one grid column grow. | The column is limited to the screen width (`minmax(0, 1fr)`). |
| Reviewer exam screenshots | A reviewer exam with two subjects headlined a PRC-weighted average (44 %) while its score was 50 %: the engine weights any multi-subject exam by the board's 20/20/20/40. | Reviewer Import exams use the plain percentage (the reviewer's mix of subjects is not the board's); unit test added. |
| Related tests for this release (`study-tools.spec`) | The PDF import test read the page once, just before the questions appeared (the same race as the text import test). | It waits for them; passed 3 of 3 on repeat. |
| Launch screen screenshots | On phones the title, progress panel and tagline ran off the right edge: the layout's single column grew to fit HIMMEL's square picture. | The column is limited to the screen width; HIMMEL may be cropped at the sides instead. |
| Launch screen screenshots | A pale band crossed the bottom clouds behind the tagline (each cloud shape had its own gradient, so the flat base started light). | The base is one solid colour. |
| Launch screen screenshots | On a tall tablet (1024×1366) HIMMEL was capped at 580 px and looked lost; on desktop the front clouds hid his chest. | His size follows the screen, and the clouds, swirl and castle are sized from his size (container units). |
| `app-icon.spec` (3D launch test) | The 3D HIMMEL never blinked on the launch screen: the "happy" expression closes the eyes, which suppresses blinks. Then, in the full run, his first natural blink (at a random 0.8–2.8 s) often came after the launch screen had gone. | He uses the "friendly" smile (eyes open) there, and blinks 1.1 s after appearing (once the crossfade from the portrait is done), then at his usual pace; unit test added. |
| 3D book screenshots | The revelation's burst of light washed the open pages out to white. | Lights, burst, page glow and rays toned down; the word stays readable through the burst. |
| 3D book screenshots | An energy ring passing in front of the word erased letters ("Psychomet ician"). | The rings are dimmer and coloured, so the ink shows through. |
| 3D book screenshots (phones) | The open book was cut off at the sides: the canvas was wider than the screen. | The canvas fits the screen and the camera frames the open book's full width for any screen shape. |
| 3D book screenshots (phones) | Large sparkles sat on top of the word. | Smaller sparkles. |
| 3D book screenshots (phones held sideways) | The top of the open book touched the screen edge. | More room above the book in the camera's frame. |
| 3D book screenshots | The light rays' overlapping bases made a bright blob in the book's gutter. | Each ray fades in from its base. |
| Test-suite review | With the minimum shortened for tests, every test would have loaded the 3D scene. | The 3D book starts only with at least 1.5 s of the minimum left; otherwise the CSS book is used (real launches always have 5 or 10 s). |
| `app-icon.spec` (new launch tests) | Four mistakes in the new tests themselves: a 3D phase change is logged on the first frame after it, so a slow software-WebGL frame made it look late; the model-file check flagged the avatar's small manifest; the book was checked as centred on the screen instead of in its own area (landscape); the offline test reloaded before the service worker was active. | Tests fixed (a one-frame allowance, model files only, centred in its area, wait for the active service worker). |
| Full run (`study-tools.spec`, `voice.spec`) | Two older tests failed once each and passed on every repeat: one read the page once, just before the imported questions appeared; one reloaded before the new volume had been saved to the database. | Both now wait (for the questions to appear, and for the saved volume). |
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
