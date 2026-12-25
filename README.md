# AFLR RPm — The RPm Journey

A local-first study app for the **Philippine Psychometrician Licensure Examination (RPm)**, with **HIMMEL**, an AI psychology study companion created by Kyle Pontipedra.

It is a progressive web app (PWA). One codebase runs in the browser on iPhone, iPad, Android and Windows, can be installed to the home screen or desktop, and keeps working offline. There is no login and no cloud database: study records stay on the device.

**Production URL:** <https://aflr-rpm.netlify.app> (every push to `main` deploys; see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)).

## What's inside

| Area | What it does |
|---|---|
| **Question bank** | 1,500 original questions: Developmental 300, Abnormal 300, Industrial-Organizational 300, Psychological Assessment 600. Each has a topic, difficulty, explanation and references. 1,488 are exam-ready; 12 with a disputed answer key stay out of exams until a person reviews them. Each question shows whether a source supports its answer: 1,353 are Verified, 145 Unverified, 2 Duplicate ([audit](docs/QUESTION_BANK_AUDIT.md)). Only verified ones enter the mock board exam. No human expert has reviewed them, and none are official PRC questions. |
| **Lessons** | 47 lessons across the four subjects, each showing its review status. |
| **Examinations** | 9 modes: Random, Sequential, Subject, Topic, Reviewer Import, Weakness-Based, Difficult Questions, Custom, and Full Mock Board (PRC subject weights). Timer, autosave and resume, practice feedback, results with explanations. |
| **Reviewer Import Examination** | Exams built only from the questions you saved from your own reviewers (one or several), exactly as saved: same wording, choices in their original order, answer key and explanation. Scored exams use only answer keys you verified; questions with unverified keys are available only as unscored practice, clearly marked and never counted. Works offline, no AI. |
| **Smart Flashcards** | Wrong exam answers become cards automatically (question, right answer, your answer, explanation), without duplicates. Spaced repetition (SM-2) with Again/Hard/Good/Easy, filters, search, notes, bookmarks and review history. Also glossary decks, your own cards and AI-drafted cards (labelled). |
| **RPm Readiness Score** | 0–100% with a level, change since last week and month, strongest and weakest subject, and the next step. Calculated on the device by a [published formula](docs/LEARNING_FEATURES.md#rpm-readiness-score); not a prediction of passing. |
| **HIMMEL** | AI tutor in English, Filipino or Taglish. It searches the app's lessons and questions first and lists its sources. Optional voice with subtitles and a 3D avatar. |
| **Reviewer import** | PDF, DOCX, PPTX, TXT and images, with on-device OCR (Tesseract). Finds questions, summarizes, and makes flashcards. Imported text is treated as untrusted data. |
| **My Study Planner** | Daily and weekly plan to exam day that adapts to results. Complete, skip, reschedule, edit; overdue tasks are offered again. |
| **Statistics and Weakness Analysis** | Progress by subject and topic, weak concepts, repeated mistakes and trends, with HIMMEL's explanation of the calculated results. |
| **Achievements** | XP, levels, eight badges, streaks and a study calendar, all from real study records. No challenges. |
| **HIMMEL's welcome** | One greeting each time the app is opened (not on a refresh), by name and based on real progress; can be muted or turned off. |
| **Start and refresh** | The magical Psychology book opens for 10 seconds the first time and 5 seconds each time the app is opened again. A refresh goes straight back to the same page, chat or exam. |
| **Chrome or Safari** | Opened inside Facebook, Messenger or another browser, the app first recommends Google Chrome or Safari, with a button that opens Chrome where Android allows it and clear steps everywhere else. [What each device really allows](docs/BROWSERS.md). |
| **Notes and bookmarks, PDF reports** | Notes on any lesson or question; printable progress and exam reports. |
| **Backup and restore** | Export or import everything as a file (optionally encrypted), with backup reminders. |

The default profile is set up for **Anne Francine Lovenario Rodanillo** ("FUTURE ANNE FRANCINE LOVENARIO RODANILLO, RPm."). It can be changed in Profile & Settings.

## HIMMEL's AI routing

```
Groq ──► Gemini ──► other OpenAI-compatible provider ──► offline model on the device
```

- The online providers are reached only through the Netlify Function `/api/ai`. API keys exist only in Netlify environment variables, never in the browser.
- On a 429, timeout, outage or invalid credentials, HIMMEL moves to the next provider. Retries are bounded, use backoff, and use circuit breakers and cooldowns. The status chip names the provider in use ("HIMMEL Online — Groq", "HIMMEL Offline — Local AI", …).
- **Offline model**: a real language model running in the browser (Transformers.js + ONNX Runtime Web, WebGPU or WebAssembly). The visitor chooses to download it: SmolLM2 360M (about 365 MB) or Qwen2.5 0.5B (recommended, about 500 MB). Each file is checked with SHA-256 and stored on the device.
- **Local AI Only** mode never contacts a cloud provider.
- HIMMEL's identity and personality are defined once, in `src/ai/persona.ts`, and used for every provider, so they stay the same after a failover or offline ([docs/HIMMEL_PERSONA.md](docs/HIMMEL_PERSONA.md)).
- HIMMEL is a Christ-centered companion (`src/ai/faith.ts`). When a student seems discouraged, anxious or tired, or asks, HIMMEL may share a Bible verse or offer a prayer. Verses come word for word from a checked World English Bible list (`src/ai/verses.ts`, public domain), and the exact text is shown under the reply. Faith never replaces evidence-based psychology or professional care. Students can choose **Only when I ask** in Settings, or say "no religious content" in chat.

## Running it locally

Requirements: Node.js 20.19+ (Netlify builds with Node 22).

```bash
npm install
npm run dev            # app at http://localhost:5173 (AI gateway not included)
npm run build          # content build + type-check + production bundle in dist/
npm run preview        # serve dist/ at http://localhost:4173 with the production headers
```

To use the online AI gateway locally, copy `.env.example` to `.env`, add a key, and run `netlify dev` (Netlify CLI). Without it, HIMMEL uses the offline model if one is installed.

| Script | Purpose |
|---|---|
| `npm test` | Unit and integration tests (Vitest) |
| `npm run test:e2e` | End-to-end tests (Playwright) against the production build; run `npm run build` first |
| `npm run typecheck` | TypeScript only |
| `npm run qc` | Rebuild the question bank and write the QC report |
| `npm run crosscheck` | Independent answer-key check of the question bank with other AI models (needs `GROQ_API_KEY`) |
| `npm run himmel:model` | Rebuild HIMMEL's web 3D model from the uploaded `rg141uu1.glb` |
| `npm run himmel:portraits` | Redraw his 2D portraits from the 3D model |
| `npm run verses:check -- <engwebp_vpl.txt>` | Re-check HIMMEL's verse library against the World English Bible file from eBible.org |
| `npm run faith:live` | Check HIMMEL's faith guidance with a real model (needs `GROQ_API_KEY`; about 8 minutes) |

## Project layout

```
src/
  pages/            screens (dashboard, subjects, lessons, exams, flashcards, HIMMEL, …)
  browser/          browser check, Chrome/Safari recommendation
  components/       shared UI, layout, onboarding, settings
  ai/               provider router, prompts, persona, retrieval (RAG), offline model (local/)
  kyle/             HIMMEL's avatar, speech, lip sync and expressions (internal folder name kept)
  db/               Dexie database, migrations, content loading
  lib/              exam engine, SRS, planner, analytics, import, backup, reports
content/            question and lesson sources, compiled at build time
netlify/functions/  AI gateway and cloud voice (server side)
scripts/            content build, QC, cross-check, icon and model preparation
tests/e2e/          Playwright specs
docs/               deployment, environment, rollback, testing report, limitations, QC report
```

## Documentation

- [Deployment guide](docs/DEPLOYMENT.md): GitHub → Netlify, verification checklist, costs
- [Environment variables](docs/ENVIRONMENT.md)
- [Rollback guide](docs/ROLLBACK.md)
- [Testing report](docs/TESTING_REPORT.md): what was tested and the results
- [Google Chrome and Safari recommendation](docs/BROWSERS.md): what each device allows, what is saved
- [Known limitations and blockers](docs/KNOWN_LIMITATIONS.md)
- [Complete QA report](AFLR_RPM_COMPLETE_QA_REPORT.md)
- [Final QA report: testing, question bank audit, board exam alignment](docs/FINAL_QA_REPORT.md)
- [Question bank audit](docs/QUESTION_BANK_AUDIT.md), [corrections](docs/QUESTION_BANK_CORRECTIONS.md), [questions for review](docs/QUESTIONS_FOR_REVIEW.md), [coverage](docs/TOS_COVERAGE.md)
- [Question bank QC report](docs/QC_REPORT.md)
- [HIMMEL persona](docs/HIMMEL_PERSONA.md) and [3D avatar](docs/HIMMEL_AVATAR.md)

## Privacy and safety

- Study records stay in the browser on each device. Nothing syncs, and there are no analytics or trackers.
- Questions asked to HIMMEL online go to the configured AI provider through the gateway. Use Local AI Only to keep them on the device.
- AI answers can be wrong and are labelled. AI-generated questions are never treated as verified until a person approves them in Content Review.
- HIMMEL is a study companion, not a counselor. The Help page lists the NCMH crisis hotline.

## Credits

Created by **Kyle Pontipedra**. HIMMEL's name and personality are inspired by Himmel from *Frieren: Beyond Journey's End*. HIMMEL is an AI and has no affiliation with the anime or its creators.
