# Known limitations and open blockers

Honest status as of this release. Each item says what is missing, why, and what would close it. For what *was* tested, see [TESTING_REPORT.md](TESTING_REPORT.md).

## Blockers (need the owner's accounts or devices)

| Blocker | Effect | What closes it |
|---|---|---|
| **Not deployed.** Pushing to GitHub failed from the build environment (no valid GitHub credentials there), and the Netlify API is not reachable from it. | No production URL exists. HTTPS, PWA installation from the live site and push-to-deploy are **unverified**. | Push the repository and connect it to Netlify ([DEPLOYMENT.md](DEPLOYMENT.md)), then run the verification checklist there. |
| **No real-device testing.** No iPhone, iPad, Android phone or Windows PC was available. | iOS, iPadOS, Android and Windows are **not** marked as passed. Layout was checked at 12 screen sizes in desktop Chromium emulation only. | Run [the device checklist](TESTING_REPORT.md#real-devices) on each device and record the results. |
| **Gemini not tested live.** The build environment's Gemini credential is sent as an OAuth `Authorization` header, which Google rejects for API keys (HTTP 401). | The Gemini code path is covered by unit tests with recorded responses, not by a live call. | Set `GEMINI_API_KEY` in Netlify and ask HIMMEL a question with Groq disabled, or fix the build environment's credential (header `x-goog-api-key`). |
| **"Other provider" not tested live.** None was configured. | Same: unit tests only. | Configure `OTHER_AI_*` and test. |
| **Cloud voice not tested live.** Groq's text-to-speech model requires the account admin to accept its terms first. | HIMMEL uses the device's built-in voice (works offline). | Accept the model terms in the Groq console, set `GROQ_TTS_MODEL` and `GROQ_TTS_VOICE`, and test. |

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
- **3D avatar:** checked with software WebGL (SwiftShader) only; real-phone performance is unknown. The app falls back to the 2D portrait when WebGL is missing or the context is lost.
- **Speech:** automated tests use a simulated speech engine (the headless browser has no voices). Spoken output has not been listened to on a real device.

## AI quality

- **The small offline models make mistakes.** In the browser test, SmolLM2 360M answered "what is test-retest reliability?" with a partly wrong definition. Offline answers are labelled "On-device" with an "AI-generated — double-check important facts" note. The catalog recommends the larger, multilingual Qwen2.5 0.5B; its answers were not evaluated in testing.
- Online answers can also be wrong; they are labelled with the provider and list their sources.
- HIMMEL's live replies to name-origin questions ("Why are you named Himmel?") were not checked against real providers; the persona prompt itself is unit-tested for every provider and language.

## Content

- **Question bank:** 1,500 original questions written with AI assistance and checked by two independent AI models from other vendors. 1,491 have full agreement and are exam-ready (status AI_GENERATED); 9 are REVIEW_REQUIRED and kept out of exams. **No question has been verified by a licensed professional** (`humanVerified: 0`). Statuses become VERIFIED only through Content Review by a named person.
- **Lessons:** 47 lessons. A lesson is treated as checked only after two independent reviewer models agree with no open flags. That review was still running at the time of writing; see the Lessons section of the [QC report](QC_REPORT.md) for the current count.
- **Exam coverage** follows the publicly available PRC subject weights (20/20/20/40) and the RA 10029 passing rule. The PRC can change the coverage; check the latest Table of Specifications.
- No official PRC questions or answer keys are included, by design.

## Architecture

- **No sync between devices**, by design (no cloud database). Move data with a backup file.
- **Rate limits are approximate:** they are counted in each function instance's memory, and Netlify may run several instances. Set spending limits in each provider's console as well.
- **Reviewer import:**
  - OCR quality depends on the scan.
  - Complex layouts (tables, two columns) may split questions; every candidate is shown for review before saving.
  - Limits: PDF/PPTX 60 MB, DOCX 30 MB, images 15 MB, TXT 5 MB.
- **Database rollbacks:** the local database schema only moves forward; see [ROLLBACK.md](ROLLBACK.md#database-versions-read-before-rolling-back-across-releases).
