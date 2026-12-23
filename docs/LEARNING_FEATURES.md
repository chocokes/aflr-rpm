# Learning features

How the Readiness Score, Smart Flashcards, Study Planner, XP, Weakness Analysis and HIMMEL's greeting work. Everything here is calculated **on the device** from the examinee's own records; nothing is sent anywhere except the short summaries described under [What HIMMEL's AI receives](#what-himmels-ai-receives).

All of them read the same records (`src/lib/learning/data.ts`) and the same ranked list of next steps (`recommend.ts`), so the dashboard, planner, greeting, weakness page and chat never disagree.

## RPm Readiness Score

A 0–100% picture of preparation so far. It is **not** a prediction or guarantee of passing, and the app says so beside the score. Code: `src/lib/learning/readiness.ts`.

It appears after 2 scored practice exams, 50 different questions answered and at least 5 answers in every subject. Until then the card says "Complete more practice examinations to calculate your RPm Readiness Score." and lists what is missing.

| Part | Weight | What it measures |
|---|---|---|
| Subject mastery | 45 | Correct at the **latest** answer to each different question, weighted Assessment 40, others 20 each. Pulled towards 50% while there are few answers: `(correct + 2) / (answered + 4)`. |
| Topic mastery | 20 | The same for every topic of the outline. A topic with fewer than 3 answered questions counts as 0: it is still untested. |
| Recent answers | 20 | Share correct over the last 100 answers. |
| Practice exams | 5 | Finished exams (10+ items, 80% answered) in the last 60 days: 8 for full marks, 2 of them mock boards. |
| Study consistency | 5 | Study days in the last 14; 10 for full marks. |
| Improvement | 5 | Later answers against earlier ones. Left out until there are 40 answers. |

- Activity alone can add 15 points at most.
- The score is held at 74% while any subject's mastery is below 60%, because the board exam also needs 60% or more in every subject (RA 10029, section 18).
- Blank answers are never counted as wrong.
- One snapshot is saved per day. Weeks before the update are worked out again from the answers known at that time.

| Score | Level |
|---|---|
| 0–39 | Needs More Preparation |
| 40–59 | Developing |
| 60–74 | Improving |
| 75–89 | Strong Preparation |
| 90–100 | Excellent Preparation |

The weights and thresholds are this app's own design choices. They have not been validated against real board exam results.

## Smart Flashcards

- Every wrong answer in an exam becomes a card with the question, the correct answer, your answer, the explanation, concept, subject, topic, difficulty and date. The card's id comes from the question, so missing it again updates the same card (wrong answers, times missed) and brings it back for review.
- Unanswered questions are not mistakes. They get a card only when you choose "Add … to flashcards" in the results.
- Automatic cards can be turned off in Settings. Mistakes from exams taken before the update are offered once on the Flashcards page.
- Spaced repetition is SM-2 with Again, Hard, Good and Easy. Each review is recorded, so every card has a history.
- HIMMEL can explain, simplify or give an example. The stored answer key is always given to him as the correct answer, and is always shown. Without any AI the card shows its own explanation.

## Study Planner

- Makes a daily or weekly plan from the exam date, minutes per day, rest day, session length, weak subjects and topics, unfinished lessons and due cards.
- **What it may change on its own:** only its own untouched items, from tomorrow on, when results change. Today's list, finished, skipped, moved and edited items and everything you added stay as they are. A plan made before the update is kept.
- Adapting can be turned off in Settings.
- **Reminders** are shown while the app is open. The app has no server that knows your plan, so it cannot send a notification while it is closed.

## XP, levels, badges and streaks

There are no daily or weekly challenges. XP follows from ordinary studying (`src/lib/learning/xp.ts`).

| Source | XP | Limit |
|---|---|---|
| Exam | 2 per correct, 1 per wrong answer; +10 for a finished exam of 10+ items, +40 for a mock board | 250 a day; each question counts once a day; nothing below 3 seconds per answer or for blanks |
| Flashcards | 1 per different card reviewed that day | 40 a day |
| Plan task | 10 | 4 a day, only on a day with real study |
| Lesson | 15, the first time | 4 a day, only with reading time |
| Improvement | 25 when an exam of 20+ mostly new questions beats the best earlier one of its kind by 5 points | 1 a day |
| Consistency | 5 per study day, 25 for every 7 in a row | |
| Subject mastery | 100, once per subject, at 80% mastery over 60 different questions | |

Every award has a key naming what earned it, so reloading, restoring a backup or a second tab never pays twice.

## Weakness Analysis and HIMMEL's explanation

**Statistics → Weakness Analysis.** The numbers come from `src/lib/learning/weakness.ts`: accuracy by subject, topic and concept, repeated mistakes, strengths and the trend. Blank answers are left out.

"Ask Himmel to Explain My Weaknesses" sends the finished results to the AI and asks for six short parts. The AI never calculates:

- Each part is checked. A part with a number that is not in the results, or that is empty or far too long, is replaced by the same part written on the device.
- Order: Groq, Gemini, the other provider, the offline model, then the device's own wording. The page works in every case and says which one wrote it.
- The last 10 explanations are kept on the device with their time, and can be read offline.

## HIMMEL's greeting

Once each time the app is opened (or comes back after 3 hours in the background), never on a refresh or when moving between pages. It uses the active profile's name and only facts from the records: the streak, last exam, readiness, due cards, today's plan, days to the exam or days away. It is written on the device, so it works offline and costs no AI request.

**Sound.** Settings → Himmel Preferences → **Enable sound** (on by default):

- **On:** HIMMEL says his welcome every time. Browsers may refuse sound before the first tap; then the first tap anywhere starts him. If that tap opens another page, he finishes there, except on an exam, exam results, the chat and Help. Closing the welcome first keeps him silent.
- **Off:** the welcome is text only, every time. Turning it off while he speaks silences him at once.

The same section turns the whole welcome off and changes its language, kind and volume.

## Where it is stored

IndexedDB `aflr-rpm`, version 3. Opening the app upgrades version 1 or 2 in place.

| Table | What it holds |
|---|---|
| `flashcardReviews` | one row per card review |
| `readiness` | one Readiness Score snapshot per day |
| `xpEvents` | one row per award |
| `badges` | badges earned and when |
| `analyses` | HIMMEL's saved explanations |

The upgrade also stores, on each finished exam, which answers were right (`marks`), so a later correction of a question never changes an old result, and marks planner items as made by the planner or by the user (`origin`). No row is removed. All five tables are in backups and are cleared by Settings → Delete all data.

## What HIMMEL's AI receives

| Action | Sent to the online AI |
|---|---|
| Ask Himmel to Explain My Weaknesses | Name HIMMEL uses, subject and topic percentages with counts, most-missed concepts, trend, next steps |
| Explain, Simplify, Example on a card | That card's question, choices, correct answer, your answer and its explanation |
| Chat | Your message. A study summary is added only if you ask about your progress **and** allowed it (off by default; Settings → HIMMEL Preferences) |

With **Local AI Only** none of this leaves the device. Notes, the question texts of your exams and your profile are never part of these summaries.
