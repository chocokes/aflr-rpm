# AFLR RPm: complete QA report

**Date:** 22 December 2026 · **Live:** <https://aflr.netlify.app> · **Code:** `main`

Companion reports: [question bank and final deliverables](docs/FINAL_QA_REPORT.md) · [test log by feature](docs/TESTING_REPORT.md) · [known limitations](docs/KNOWN_LIMITATIONS.md)

**How to read the results**

| Mark | Meaning |
|---|---|
| PASS | Run, and it worked |
| PARTIAL | Run; works with a limit that is described |
| FAIL | Run; does not work |
| NOT TESTED | Not run |
| BLOCKED | Cannot be run without something from the owner |

Unless a row says otherwise, a test ran on this setup: **headless Chromium 158 on Linux**, driven by Playwright, against the production build served with the security headers from `netlify.toml`. "Phone" means Chromium emulating a Pixel 7 (412 × 839, touch). "Desktop" means 1280 × 860 unless a size is given. The 3D view used software graphics. **No physical phone, tablet or Windows PC was used, and neither was Safari or Firefox.**

## 1. Executive summary

- The main workflows work: setup, lessons, all exam modes, saved results, flashcards, planner, notes, import, reports, backup, HIMMEL online and offline.
- No critical (P0) or blocking (P1) defect is open.
- The audit found and fixed 18 groups of defects (section 14). The most serious: a crashed page left a blank white screen, a stuck download or database left the app loading forever, a corrected import could keep the wrong key, and one exam open in two tabs was counted twice.
- Two things are blocked by the owner's accounts or devices: **Gemini** (Google rejects the key on Netlify) and **tests on real devices**.
- The question bank was audited item by item. 1,353 of 1,500 answers are supported by a named source or a calculation; the others are labelled Unverified in the app and stay out of the mock board exam. No human expert has reviewed the bank yet.

## 2. Application modules inspected

| Module | Where in the app | Result |
|---|---|---|
| Launch screen, HIMMEL's introduction, walkthrough | First opening | PASS |
| Dashboard, Readiness Score, welcome greeting | `/` | PASS |
| Subjects and 47 lessons | `/subjects`, `/lessons/…` | PASS |
| Examinations: 9 modes, taking, results, history | `/exams…` | PASS |
| Reviewer Import Examination | `/exams?mode=reviewer-import` | PASS |
| Smart Flashcards | `/flashcards` | PASS |
| HIMMEL chat, 3D avatar, voice | `/himmel` | PARTIAL (section 7 and 8) |
| Weakness Analysis, Statistics, Achievements | `/weakness`, `/analytics`, `/achievements` | PASS |
| My Study Planner | `/planner` | PASS |
| Notes, bookmarks | `/notes` | PASS |
| Reviewer import and OCR | `/import` | PASS |
| PDF reports | `/reports` | PASS |
| Content Review | `/review` | PASS |
| Settings, backup, offline model, help | `/settings`, `/help` | PASS |
| Service worker, manifest, updates | – | PASS |
| Local database (IndexedDB, version 3) | – | PASS |
| AI gateway and voice gateway (Netlify functions) | `/api/ai`, `/api/tts` | PARTIAL (Groq works, Gemini blocked) |

## 3. Devices and viewport sizes tested

These are **sizes in Chromium**, named after the device that has them. They do not show how the device itself behaves.

| Group | Sizes | Result |
|---|---|---|
| Phones, upright (14) | 320×454, 344×740, 360×651, 375×553, 390×664, 412×785, 440×760, 480×900, 375×667, 390×844, 430×932, 360×800, 393×873, 432×960 | PASS |
| Phones, sideways (5) | 568×232, 740×300, 667×331, 844×340, 956×390 | PASS |
| Tablets and foldables (15) | 673×760, 600×880, 744×1026, 820×1090, 1032×1290, 960×520, 1133×650, 1180×730, 1376×945, 507×730, 375×1050, 768×1024, 820×1180, 1024×1366, 800×1280 | PASS |
| Laptops and monitors (12) | 1280×585, 1366×633, 1440×780, 1536×730, 1920×945, 2560×1300, 960×945, 500×700, 1280×720, 1366×768, 1920×1080, 2560×1440 | PASS |
| Physical iPhone, iPad, Android phone, Windows PC | – | NOT TESTED |
| Safari, Firefox, Samsung Internet | – | NOT TESTED |

One screenshot from the owner's Android phone (Chrome) showed the live app with Groq and the 3D HIMMEL working. It also showed a layout defect, which is fixed. That is one screenshot, not a device test.

## 4. Responsive design results

| Check | Method and evidence | Result |
|---|---|---|
| Overlapping, covered or cut-off controls and text on every screen, at the 46 sizes above, with and without study history | `layout-audit.spec`, 16 groups | PASS: 33 kinds of defects found at first, 0 now |
| No sideways scrolling, one page heading, reachable navigation on 16 pages at 12 sizes | `responsive.spec` | PASS |
| Message box of HIMMEL's chat stays visible; keyboard opening (simulated for Android and iOS) | `chat-layout.spec` | PASS (simulated keyboard) |
| Launch screen at 11 sizes | `app-icon.spec` | PASS |
| Notch and home-indicator padding | Cannot be emulated headless | NOT TESTED |

## 5. UI/UX audit

| Check | Method and evidence | Result |
|---|---|---|
| Light, dark and system theme on every page, kept after a reload, no flash of the wrong theme | `theme.spec`, desktop and phone | PASS |
| Text contrast in both themes | Rendered pixels behind 13,169 text samples | PASS: 317 samples were below WCAG AA before, 0 now |
| Loading, empty and error states | `qa-platform.spec`, `qa-study.spec` | PASS after fixes |
| Every button and link does something; no link leads nowhere | Reading of each page, functional tests, `health.spec` | PASS |
| Branding (lavender glass design, icon, launch book, HIMMEL) unchanged | Screenshots | PASS |

## 6. Functional testing results

| Area | What was checked | Evidence | Result |
|---|---|---|---|
| Dashboard and statistics | Numbers equal what the database holds after real exams | `qa-exams.spec` | PASS |
| Lessons | Opening, marking done, search, resume | `lessons.spec`, `qa-study.spec` | PASS |
| Exam modes | Random, subject, topic, sequential, difficult, custom, weakness, mock board and reviewer: right questions, no repeats, score equals the keys | `qa-exams.spec`, `generator.test` | PASS |
| Mock board | 200 items, 20/20/20/40, only items with a verified answer, RA 10029 pass rule | `audit-status.spec`, `exams.spec`, `scoring.test` | PASS |
| Answers hidden until submission | Page source searched for the key and explanation while answering | `audit-status.spec` | PASS |
| Timer, automatic submission, autosave, resume after a reload, two tabs, failed saves | – | `exams.spec`, `qa-exams.spec` | PASS |
| Practice mode and results | Key, explanation, why the others are wrong, references, "Ask HIMMEL" | `exams.spec`, `audit-status.spec` | PASS |
| Reviewer exam | Uses only the chosen reviewer's own questions; unverified keys only in unscored practice | `reviewer-exam.spec` | PASS |
| Import | TXT, PDF, DOCX, PPTX, picture (OCR); review before saving; damaged and oversized files refused | `qa-study.spec`, `study-tools.spec` | PASS (clean test files; real scans vary) |
| Flashcards | From wrong answers without duplicates, four ratings, filters, notes, history | `flashcards.spec`, `features.spec` | PASS |
| Planner, XP, badges, streaks, Weakness Analysis, greeting | 15 tests on desktop and phone | `features.spec` | PASS |
| Notes, bookmarks, PDF reports | Create, search, tag, reload; real PDF files | `study-tools.spec` | PASS |
| Settings, profile, reset | – | `qa-platform.spec`, `features.spec`, `sync.test` | PASS after fix |

## 7. HIMMEL AI testing results

| Check | Method and evidence | Result |
|---|---|---|
| Groq on the live site | One question asked from the live page on 22 December 2026: HTTP 200, correct answer | PASS |
| Gemini on the live site | Same question: HTTP 502, `AUTH_ERROR` ("Provider rejected the server credentials"). A key is set on Netlify, but Google refuses it. | BLOCKED: needs a working `GEMINI_API_KEY` |
| Other provider | Not configured | NOT TESTED live; unit tests pass |
| Order of providers, rate limit (429), time-outs, hanging provider, recovery, Try again | `qa-himmel.spec` with simulated providers, `src/ai` unit tests | PASS |
| Local AI Only never contacts a server | `qa-himmel.spec` | PASS |
| Real on-device model, network off | SmolLM2 360M (WebAssembly) downloaded and used in Chromium; `local-ai.spec` (opt-in) | PASS; run earlier in this audit, not in the final regression |
| Quality of the small offline model | Its answers were compared with textbook definitions | PARTIAL: some answers are partly wrong; the app marks every AI answer as such |
| Offline without a model | Says why it cannot answer | PASS |
| Keys never reach the browser | Search of the built files for key patterns; gateway tests | PASS |
| Persona, creator credit, Christ-centered rules, language | `himmel.spec`, `faith.spec`, `persona.test` | PASS |
| Chat history kept after a reload | `himmel.spec` | PASS |

## 8. 3D avatar and voice testing results

| Check | Method and evidence | Result |
|---|---|---|
| `rg141uu1.glb` loads, idles, blinks, mouth follows speech, stops with it | `kyle-avatar.spec` | PASS (software graphics) |
| 2D portrait when 3D is missing or lost | `kyle-avatar-nowebgl.spec` | PASS |
| Hands, fingers, phoneme lip sync | The uploaded model has no skeleton or face controls | PARTIAL: not possible with this file; the mouth is estimated from the words |
| Male voice chosen first, preview, volume, stop | `voice.spec` with a simulated speech engine | PASS (logic) |
| Sound of the voice on a phone or PC | A headless browser has no voices | NOT TESTED |
| Cloud male voice (Groq) | `model_terms_required` | BLOCKED: the account owner must accept the model's terms |
| Smoothness on a phone | – | NOT TESTED |

## 9. PWA and offline testing

| Check | Method and evidence | Result |
|---|---|---|
| Manifest, icons, service worker; every file it lists is served | `app-icon.spec`, `health.spec`; no installability errors in Chromium | PASS |
| Offline: open, lessons, exam, results, flashcards, notes, planner, weakness explanation | `offline.spec`, `features.spec` | PASS |
| Update from the previous release through the **Update** button | Old build and new build in the same browser profile | PASS, no data lost |
| A page whose code is gone after an update | `qa-platform.spec` | PASS after fix: a message with a reload button instead of a blank page |
| Installing on Android, iPhone, iPad, Windows | – | NOT TESTED |

## 10. Database integrity results

| Check | Method and evidence | Result |
|---|---|---|
| Upgrade 1 → 2 → 3 keeps every record | `db.test`; real browser profile compared row by row | PASS |
| Schema in this audit | No new database version; the audit status travels with the question data | PASS |
| Corrected questions keep their IDs and choice positions, so old exam results still open correctly | Build check of all 1,500 items; `corrections.json` | PASS |
| Backup and restore, plain and encrypted; wrong passphrase refused; restore twice does not double data | `study-tools.spec`, `features.spec`, `backup.test` | PASS |
| Storage full, database blocked or not answering | `qa-platform.spec` | PASS after fix: a clear message, answers in memory are still scored |
| Two tabs | One exam is counted once | PASS after fix |

## 11. Accessibility results

| Check | Method and evidence | Result |
|---|---|---|
| Automatic rules (axe-core) on every page | 1366 px light: 996 rule results, 0 violations. 390 px dark: 973, 0 violations | PASS (9 kinds of violations before, one critical) |
| Keyboard only | 15 pages: every stop visible, no trap; exams by keys A–D and arrows | PASS |
| Text at 150 % | 390 px: `/flashcards` 5 px and `/analytics` 10 px too wide | PARTIAL |
| Text at 200 % | Several pages 13–119 px too wide at 390 px | PARTIAL |
| Reduced motion | `glass.spec`, `app-icon.spec` | PASS |
| Screen readers (VoiceOver, TalkBack, NVDA) | – | NOT TESTED |

## 12. Performance results

Measured on the build machine, so only useful for comparison. The Lighthouse scores include the 10-second animated launch.

| Measure | Phone | Desktop |
|---|---|---|
| Lighthouse Performance | 62 | 42 |
| Lighthouse Accessibility / Best Practices / SEO | 100 / 100 / 91 | 100 / 100 / 92 |
| First and largest content | 1.0 s / 3.0 s | 0.3 s / 3.4 s |
| Total blocking time | 3,480 ms | 3,020 ms |
| Layout shift | 0.007 | 0.008 |

- The blocking time comes from drawing the 3D launch book with software graphics. A real graphics chip should do better; that was not measured.
- With a processor slowed four times, page headings appear in 0.8–2.1 s and a 100-item exam starts in 0.5 s.
- Memory grew from 16.2 to 20.9 MB over 49 page visits, with no growing page tree.
- A 200-page PDF with 800 questions imports in 1.3 s.
- Largest files (uncompressed): main code 704 KB, PDF worker 554 KB, 3D engine 539 KB, charts 497 KB. The last three load only when needed.

SEO lost points for a missing `robots.txt`. It was added; Lighthouse was not run again.

## 13. Bugs discovered

Priority: **P0** data loss or unusable, **P1** blocks an important task, **P2** noticeable, **P3** small.

| # | Priority | Defect |
|---|---|---|
| 1 | P1 | A page that crashed, or whose code was missing after an update, left a blank white screen |
| 2 | P1 | Endless loading when the first download or the database never answered |
| 3 | P1 | Correcting the key of an imported question could keep the old, wrong key |
| 4 | P1 | One exam open in two tabs was counted twice |
| 5 | P1 | HIMMEL waited on a provider that hung instead of going to the next one |
| 6 | P1 | On phones, chat controls overlapped the subtitle and the message box could leave the screen |
| 7 | P2 | 33 kinds of layout defects over the 46 sizes, and filter lists too wide at 320 px in Content Review |
| 8 | P2 | 317 of 13,169 text samples below the contrast minimum |
| 9 | P2 | 9 kinds of accessibility violations (one critical), silent exam timer |
| 10 | P2 | Typing in some dialogs lost focus or triggered shortcuts |
| 11 | P2 | An old study plan was replaced during an upgrade (found before release) |
| 12 | P2 | Taglish explanations came back in English |
| 13 | P2 | "Reset study progress" pressed while XP was being updated brought the old XP, badges and readiness back; restoring a backup over everything had the same gap |
| 14 | P2 | Question bank: 6 answers with wrong, outdated or imprecise wording, 1 factual error in an explanation, 43 explanations that named options by position although choices are shuffled |
| 15 | P2 | Question bank: the right answer was the longest option in 57 % of the items |
| 16 | P2 | Unverified questions could appear in the mock board exam without a label |
| 17 | P3 | A lesson stated the American rule on releasing test data as if it applied in the Philippines |
| 18 | P3 | `robots.txt` missing |

## 14. Bugs fixed

All 18 are fixed and were tested again. Number 15 is only reduced: the right answer is still the longest option in 46 % of the items, but rarely by much.

| # | Where |
|---|---|
| 1, 2 | `b53a213` |
| 3, 4, 10 | `98923ee` |
| 5 | `d150b1d` |
| 6, 7 | `3a759c3`, `0d06bf7`; filter lists: `ad2f196` |
| 8 | `0d06bf7` |
| 9 | `3abeffa` |
| 11, 12 | `5a67561` |
| 13 | `c4ffacb` |
| 14–17 | `ad2f196`; every question before and after: [QUESTION_BANK_CORRECTIONS.md](docs/QUESTION_BANK_CORRECTIONS.md) |
| 18 | `f8e2437` |

## 15. Remaining limitations

1. **Real devices, Safari, Firefox, screen readers and the sound of the voice were not tested.**
2. **Gemini does not work** until the owner sets a valid key. Groq is the only online provider.
3. **The question bank has no human expert review.** 145 items have no open source for their answer yet.
4. **The bank does not match the official Table of Specifications evenly**: see [TOS_COVERAGE.md](docs/TOS_COVERAGE.md).
5. The right answer is still the longest option more often than chance.
6. Text enlarged to 150–200 % makes some pages scroll sideways on a phone.
7. Reminders appear only while the app is open.
8. The live site still had the previous release at the last check (see section 16).

The full list: [KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md).

## 16. Actual test evidence

| Check | Result |
|---|---|
| Browser tests, desktop | **210 passed, 0 failed**, 4 skipped |
| Browser tests, phone (emulated Pixel 7) | **36 passed, 0 failed**, 185 skipped |
| Repeated on the last build: exams, statuses, reviewer exam, offline, learning features, health check | **53 passed, 0 failed** |
| Type-check (`tsc -b`) | PASS |
| Unit and integration tests (Vitest) | **425 passed, 0 failed** in 44 files; 1 opt-in live test skipped |
| Production build, also from a fresh clone of the repository | PASS: 3,636 modules, 103 files stored for offline use |
| Search of the built files for API keys | PASS: none found |

- **Skipped tests:** most suites run once, at desktop size, and set phone and tablet sizes themselves; the phone run adds only the tests written for touch. The download of the on-device model is opt-in and was not repeated.
- **The repeat:** after the full run only quotes in the question data changed. The two builds were compared file by file: the question data and the list of offline files differ, the code does not.
- **An earlier full run** the same day had 3 failures: one real defect (old XP came back after a reset) and two mistakes in the tests. All were fixed before the run above.

**The live site did not have this version at the last check (23 December 2026, 00:05 UTC).** The code was pushed to GitHub on 22 December 2026, 23:25 UTC. Forty minutes later the live site still served the release built at 18:57 UTC. That release had started building within seconds of its push. The build works from a fresh clone, so the cause is most likely in the Netlify account; the owner can see it under **Deploys**.

## 17. Recommended next improvements

1. Open **Deploys** in Netlify and see why the last push was not built.
2. Set a working `GEMINI_API_KEY` in Netlify, then **Deploys → Trigger deploy**.
3. Try the app on one iPhone, one Android phone and one Windows PC with the checklist in [TESTING_REPORT.md](docs/TESTING_REPORT.md#real-devices).
4. Ask a licensed psychometrician or psychologist to check [QUESTIONS_FOR_REVIEW.md](docs/QUESTIONS_FOR_REVIEW.md), starting with the 12 items that an AI checker disputes.
5. Write questions for the missing competencies, such as organizational structures, team development, Mahler, sleep and sexual disorders, RA 11036 and COVID-19.
6. Make the longest-option pattern smaller in the remaining items.
7. Let pages wrap better at 200 % text.
8. Accept the terms of Groq's voice model if a cloud male voice is wanted.
