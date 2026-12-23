# Learning features: delivery report

**Date:** 2026-12-22 · **Live:** <https://aflr-rpm.netlify.app> · How each feature works: [LEARNING_FEATURES.md](LEARNING_FEATURES.md)

## 1. What was implemented

| Feature | Status | In short |
|---|---|---|
| HIMMEL's welcome greeting | Done | By name, from real results, once per opening, spoken every time while **Enable sound** is on in Settings (the default); settings for on/off, language, kind, volume and preview |
| RPm Readiness Score | Done | 0–100%, level, weekly and monthly change, strongest and weakest subject, next step, history chart and table |
| Smart Flashcards | Done | Wrong answers become cards without duplicates; Again/Hard/Good/Easy, filters, search, notes, bookmarks, history, HIMMEL's help |
| My Study Planner | Done, one limit | Adaptive daily and weekly plan; complete, skip, reschedule, edit, overdue. Reminders appear only while the app is open. |
| XP, levels, badges, streaks | Done | Eight badges, study calendar, weekly activity, limits against farming. No challenges of any kind. |
| Himmel's Weakness Analysis | Done | Results calculated on the device, explained by HIMMEL in six parts; saved for offline reading, Regenerate keeps earlier ones |
| Shared learning data | Done | Dashboard, planner, greeting, weakness page and chat use the same records and the same next steps |

## 2. Files

**New:** `src/lib/learning/` (`data`, `readiness`, `weakness`, `xp`, `cards`, `cardStore`, `recommend`, `tasks`, `plan`, `sync`, `greeting`, `explain`), `src/pages/Achievements.tsx`, `src/components/` (`ReadinessCard`, `WelcomeGreeting`, `WeaknessExplanation`, `ExamChanges`, `StatsNav`, `flashcards/CardHelp`, `settings/GreetingSettings`), tests (`learning.test.ts`, `progress.test.ts`, `features.spec.ts`, `seed.ts`), `docs/LEARNING_FEATURES.md`.

**Changed:** pages Dashboard, Flashcards, Planner, Weakness, Analytics (now "Statistics"), Settings, Kyle (HIMMEL's chat) and ExamResults; `src/db/`, `src/lib/backup.ts`, `src/lib/userdata.ts`, `src/lib/exam/service.ts`, `src/ai/prompts.ts`, `src/ai/tasks.ts`, `src/kyle/speech/controller.ts`, navigation, tour, styles and existing tests. Full list: `git diff --name-status d150b1d..HEAD`.

## 3. Database

IndexedDB goes from version 2 to 3, on the device, when the app is opened. New tables: `flashcardReviews`, `readiness`, `xpEvents`, `badges`, `analyses`. Finished exams also store which answers were right, and planner items who made them. No record is removed. The new tables are in backup, restore, reset and erase.

## 4. AI

- The provider order, keys and gateway are unchanged. There is no new endpoint.
- New requests: the weakness explanation and card help. The AI gets finished results and only explains them; a part with a number that is not in the results is replaced by the device's own wording.
- Chat can use a short study summary when you ask about your progress **and** allow it. Off by default.
- The greeting is written on the device and uses no AI.

## 5. Tests that were run

| Check | Result |
|---|---|
| TypeScript, production build | Pass |
| Unit tests | 414 passed, 1 opt-in live test skipped |
| New features in the browser, desktop and phone emulation, final build | 30 of 30 passed |
| All existing browser suites | Pass. Three older tests expected previous labels; they were updated and pass. The on-device model test (opt-in, large download) was not repeated. |
| Every screen at 46 sizes, with and without study history | 16 of 16 passed, 0 layout defects |
| Contrast, dark and light | No text below WCAG AA |
| Offline; backup → reset → restore | Pass |
| Upgrade from the previous version in the same browser profile | Pass, nothing lost. The first run replaced an old study plan; fixed and retested. |
| Explanation by real Groq in three languages | Pass, after fixing the Taglish wording and a misread trend |
| Live site, phone size, real Groq | Pass, no page errors or failed requests. The live script is byte-identical to the tested build. |

All browser checks used headless Chromium. **No physical iPhone, iPad, Android phone or Windows PC was used.**

## 6. Known limitations

- The Readiness Score's weights are design choices and were not validated against board exam results.
- No notification can be sent while the app is closed.
- Phones usually need one tap, anywhere on the screen, before HIMMEL can speak.
- Gemini answers on the live site since 23 December 2026, after the owner set a new key.
- More: [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## 7. Environment variables

No new ones. `GROQ_API_KEY` is needed for online HIMMEL; `GEMINI_API_KEY` is recommended as the backup. All others are optional: [ENVIRONMENT.md](ENVIRONMENT.md).

## 8. Netlify

Every push to `main` deploys by itself (`npm run build`, publish `dist`). After changing a variable: **Deploys → Trigger deploy**. Details: [DEPLOYMENT.md](DEPLOYMENT.md). On a device that already has the app, tap **Update** when it is offered, or close and reopen it.

## 9. Remaining

1. The checklist on real devices (owner).
2. The rest of the quality audit, and the audit of all 1,500 questions.
