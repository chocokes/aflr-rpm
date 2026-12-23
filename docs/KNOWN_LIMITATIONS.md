# Known limitations and open blockers

Honest status as of this release. Each item says what is missing, why, and what would close it. For what *was* tested, see [TESTING_REPORT.md](TESTING_REPORT.md).

## Blockers (need the owner's accounts or devices)

| Blocker | Effect | What closes it |
|---|---|---|
| **No real-device testing.** No iPhone, iPad, Android phone or Windows PC was available to the build environment. The owner's screenshot from one Android phone (Chrome) shows the live chat, Groq and the 3D HIMMEL working; the rest of the checklist has not been run on it. | iOS, iPadOS, Android and Windows are **not** marked as passed. Layout was checked at 46 screen sizes in desktop Chromium emulation only. | Run [the device checklist](TESTING_REPORT.md#real-devices) on each device and record the results. |
| **Cloud voice not heard or measured live.** Groq's text-to-speech model (`canopylabs/orpheus-v1-english`) still answers `model_terms_required` until the account admin accepts its terms. Which of its voices are male comes from the provider's documentation, not from a measurement. | HIMMEL uses the device's built-in voice (works offline). | Accept the model terms in the Groq console, run `node scripts/voice-check.mjs --groq austin daniel troy`, pick the voice you like among those measured in the male range, set `GROQ_TTS_VOICE` on Netlify, and listen to the preview in Settings. |
| **Device voices can't be measured.** Browsers play device speech outside the page, so the app cannot check its pitch. Voices are described by what their makers list (Microsoft, Apple, Google), and a voice nobody lists is shown as "gender not listed". | Voices listed as male are chosen first; voices listed as female, child or novelty voices are never chosen automatically; every voice has a Preview. | Listen to the preview on each device. |
| **Android Chrome doesn't let a page choose a male voice.** It reports one voice per language ("English United States") with no name or gender, and speaks with the phone's text-to-speech voice. | Settings explains how to pick a male voice in Android's text-to-speech settings; the cloud voice (once configured) is the same male voice everywhere. | Choose a male voice in Android settings, or configure the cloud voice. |
| **Lip sync uses word timing, not phonemes.** Neither browser speech nor the cloud voice reports phonemes, so mouth shapes come from the words being said (device voices) or the loudness of the audio (cloud voice). | Mouth moves only while audio plays and closes at once when it stops or pauses. | — |

## Browsers and platforms

- **Tested browser:** Chromium (headless) only. Safari/WebKit and Firefox were not tested.
- **iPhone and iPad (Safari):**
  - Installing is manual (Share → Add to Home Screen); there is no install prompt.
  - Safari can delete a website's stored data after a period without use. Installing to the Home Screen and regular backups reduce the risk, and the app reminds you to back up.
  - The voices available for speech depend on the device.
- **Offline AI model:**
  - It needs about 275–520 MB of free browser storage (depending on the model and engine) and enough memory to load. Low-memory phones may fail to load it, and the app says so.
  - "Test on this device" measures the real speed. WebGPU is used where the browser offers it with 16-bit float support; otherwise the slower CPU (WebAssembly) engine runs.
  - Multi-threaded WebAssembly needs the cross-origin isolation headers in `netlify.toml`.
- **HIMMEL's 3D model:** the uploaded `rg141uu1.glb` is a still figure with no skeleton, animations or facial controls, and both hands in its pockets. The app adds a simple spine, body motions, and eyelids and mouth shapes drawn over the painted face. He cannot wave or use his hands, and his mouth follows speech by estimate, not by phonemes. Details: [HIMMEL_AVATAR.md](HIMMEL_AVATAR.md#what-the-uploaded-file-contains-and-what-is-added).
- **3D avatar:** checked with software WebGL (SwiftShader) only; real-phone performance is unknown. The app falls back to the 2D portrait when WebGL is missing or the context is lost.
- **Speech:** automated tests use a simulated speech engine (the headless browser has no voices). Spoken output has not been listened to on a real device.
- **HIMMEL's introduction on first launch:** browsers do not let a page speak before the first tap, so on a first launch the whole text is shown and HIMMEL starts reading when **Play introduction** is tapped (a replay from Settings starts at once). Subtitle timing comes from the voice where it reports words (most desktop voices); otherwise it is estimated from reading speed and labelled as estimated. Tested in emulation only, not on real phones.
- **Launch screen (the magical 3D Psychology book):** checked in desktop Chromium emulation only (11 sizes, phone emulation with touch), with software WebGL (SwiftShader), where the 3D book drew at only a few frames a second during the full test run. Not yet seen on a real iPhone, iPad, Android phone or Windows PC, so its smoothness, the device tiers (fewer particles and a lower resolution on phones and low-memory devices), the safe-area padding and the system splash colour are unverified there. Where WebGL is missing, memory is very low, or the 3D book has not drawn within a few seconds, the CSS book is shown instead (its cover still turns on its spine); with reduced motion the book is shown already open and still. The book's lettering uses Georgia; where it is missing (most Android phones) the device's serif font is used, so the letters look slightly different. The minimum is 10 seconds on the first launch on a device and 5 seconds each time the app is opened again (a new tab, the installed app, a typed address, a reopened tab); it is a minimum, so a slow start keeps the screen up (with the real step shown) until start-up has finished. The first launch counts as completed only when it has played to its end after a successful set-up: closing the app during those 10 seconds means the next opening is the 10-second one again. The record is kept in the app's own database on this device, so deleting the app's data (Settings → Delete all data, or clearing the site data in the browser) brings the first-launch welcome back; a backup restore does not change it. If the database cannot be read, the shorter 5-second screen is used. Before the app's code has loaded, the progress bar cannot measure anything and shows a moving "Preparing your journey…" bar; real progress takes over as soon as the code runs. Changing the system splash colour (`background_color`) reaches an installed app only after the browser refreshes its manifest or the app is reinstalled.
- **Refreshing shows no launch screen.** A refresh, the restart after an update, and a tab the browser dropped to save memory all go straight back to the page. The browser itself says which one it was (Navigation Timing), so it depends on the browser being right: checked in Chromium only, not in Safari, Firefox or an installed app on a real phone. If a phone closes the app completely in the background, coming back is a new opening (5 seconds). On a refresh the app's plain background shows for a moment (about 0.1 to 0.8 seconds in the tests); if it takes longer than 2.5 seconds, one line says what it is doing. A refresh in the middle of the first launch does not play the rest of it.
- **HIMMEL's full-screen chat:** checked in desktop Chromium emulation at phone, landscape, tablet and desktop sizes. Notches and home indicators (`safe-area-inset`) cannot be emulated in a headless browser, so the safe-area padding is untested; it needs a real iPhone or Android phone with a notch. The 3D view on phones shows the portrait until "Load 3D HIMMEL (0.8 MB)" is tapped, by design (no download without confirmation).
- **On-screen keyboards in the HIMMEL chat:** simulated, because a headless browser has none. Android Chrome's behaviour (the page shrinks, with `interactive-widget=resizes-content`) is simulated by shrinking the viewport, and iOS Safari's (only the visual viewport shrinks) with a stand-in `visualViewport`. Both pass, but keyboards with suggestion bars, split keyboards, Samsung Internet and in-app browsers have not been tried on real phones.

## AI quality

- **The small offline models make mistakes.** In the browser test, SmolLM2 360M answered "what is test-retest reliability?" with a partly wrong definition. Offline answers are labelled "On-device" with an "AI-generated — double-check important facts" note. The catalog recommends the larger, multilingual Qwen2.5 0.5B; its answers were not evaluated in testing.
- Online answers can also be wrong; they are labelled with the provider and list their sources.
- **Faith content:** feelings are recognised from first-person phrases in English, Filipino and Taglish ("I'm so anxious", "kinakabahan ako", "bumagsak ako"). Indirect wording can be missed (HIMMEL then answers without a verse unless asked), and a casual phrase can occasionally be read as a feeling (HIMMEL may then offer a verse; the model is told it is fine not to). Choosing **Only when I ask** or saying "no religious content" turns unasked Scripture off.
- **Verse quotations** are checked word for word against the World English Bible text built into the app, and the exact text is shown under the reply. A model can still misquote or paraphrase; the box under the reply then shows the real text, and a passage outside the app's 27 checked passages is marked as unchecked. Older printings of the WEB differ slightly (punctuation and a few words, and "Yahweh" for "the LORD"), so a quotation from an older printing shows as not word for word.
- The on-device models were not tested live with the faith guidance; their prompt is the same as the one unit-tested, condensed, with a single verse.
- The faith guidance was checked live on Groq's `gpt-oss-20b` (11 of 11 scenarios as intended). On the default `gpt-oss-120b`, the fix for unasked verses was confirmed on one scenario before Groq's daily token limit for the account was reached; re-run them with `GROQ_API_KEY=… npm run faith:live` once the limit resets.
- HIMMEL's live replies to name-origin questions ("Why are you named Himmel?") were not checked against real providers; the persona prompt itself is unit-tested for every provider and language.

## Content

- **No human expert has reviewed the question bank.** 1,500 original practice questions were written with AI help. All were read one by one and compared with outside sources on 22 December 2026 ([audit](QUESTION_BANK_AUDIT.md)). **Verified** in the app means that a named source or a calculation supports the answer; it does not mean that a licensed professional or the PRC approved it (`humanVerified: 0`).
- **145 items are Unverified:** no open source that states their answer was found. They can appear in practice exams with that label, never in the mock board exam. Most are in Psychological Assessment (87) and I-O (38). They need a textbook or an expert: [QUESTIONS_FOR_REVIEW.md](QUESTIONS_FOR_REVIEW.md).
- **12 items are held out of every exam** because an AI checker disagrees with the key, although a source supports it. The other 1,488 can be used in exams; 1,341 can be used in the mock board exam.
- **The sources are open ones** (APA Dictionary, open textbooks, StatPearls, abstracts, Philippine laws). Printed textbooks, DSM-5-TR itself and test manuals were not available. A source supports the tested fact, not every sentence of the explanation.
- **The right answer is still the longest option in 695 items** (46%; it was 57%, and 25% would be chance). Guessing the longest option still does better than chance.
- **Coverage is uneven inside the subjects** compared with the official Table of Specifications. Missing or thin: Mahler, Wilson, death and bereavement; RA 11036, COVID-19, sleep, sexual and paraphilic disorders, gender dysphoria; organizational structure, span of control, team stages, large-scale change; ethics, test administration and scoring. Details: [TOS_COVERAGE.md](TOS_COVERAGE.md).
- **Difficulty levels are the author's judgement.** No examinee data was used.
- **Lessons:** 47 lessons. All 47 have been fact-checked by two independent reviewer models from other vendors, and every flag they raised was either fixed in the lesson (and the lesson re-checked) or answered with a cited source (status AI_GENERATED; details in the Lessons section of the [QC report](QC_REPORT.md)). The reviewers were often wrong, so each flag was checked by hand against textbooks, the DSM-5-TR and Philippine law, but no named human expert has reviewed the lessons as a whole: none is VERIFIED.
- **The mock board exam** uses the official subject weights (20/20/20/40, Board of Psychology Resolution No. 02, s. 2023) and the RA 10029 passing rule. The real exam gives each subject its own time and set; the mock uses one 4-hour timer for 200 items. The app does not claim official compliance, and the PRC can change its rules.
- No official PRC questions or answer keys are included, by design.

## Learning features

- **The Readiness Score is not validated.** Its weights and levels are this app's design choices ([formula](LEARNING_FEATURES.md#rpm-readiness-score)); they were never compared with real board exam results.
- **Reminders appear only while the app is open.** There is no server that knows the plan, so a closed app cannot notify.
- **The greeting's voice may need a tap.** Browsers block sound before the first tap, most often on phones, and an app cannot change that. HIMMEL then starts on the first tap anywhere. The text always appears.
- **HIMMEL's explanations** can still be worded poorly. Every number in them is checked against the calculated results, but the possible reasons he gives are only suggestions.
- **Smart Flashcards from imported reviewers** are as correct as the reviewer's own answer key.

## Architecture

- **No sync between devices**, by design (no cloud database). Move data with a backup file.
- **Rate limits are approximate:** they are counted in each function instance's memory, and Netlify may run several instances. Set spending limits in each provider's console as well.
- **Reviewer import:**
  - OCR quality depends on the scan.
  - The subject and topic of each question are guessed from keywords when importing and can be wrong; correct them before saving. The Reviewer Import Examination's subject and topic filters use these saved labels as they are.
  - Complex layouts (tables, two columns) may split questions; every candidate is shown for review before saving.
  - Limits: PDF/PPTX 60 MB, DOCX 30 MB, images 15 MB, TXT 5 MB.
- **Reviewer Import Examination:**
  - Only questions saved from a reviewer that is still on the device are offered. Questions kept after deleting their reviewer stay in the question bank but are not offered here (the setup screen says how many).
  - Only answer keys the examinee verified ("I checked the answer is correct" when saving, or Verified in Content Review) count in a scored exam. The app cannot check a reviewer's answer key itself; unverified keys are used only in unscored practice.
  - Each exam keeps a copy of its questions, so its results survive deleting the reviewer. The copy is part of the exam record, so it is in backups too.
- **Database rollbacks:** the local database schema only moves forward; see [ROLLBACK.md](ROLLBACK.md#database-versions-read-before-rolling-back-across-releases).
