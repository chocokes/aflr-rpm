# Final QA report: full testing, question bank audit and board exam alignment

**Date:** 22 December 2026 · **Live:** <https://aflr-rpm.netlify.app>

This report answers the 16 points that were asked for. Details are in the linked files.

> The app does not claim official compliance with the PRC. Its questions are practice questions written with AI help, not PRC questions, and no licensed professional has reviewed them yet.

## 1. Overall system test results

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

All of this ran in headless Chromium at phone, tablet and desktop sizes. No physical device was used.

## 2. Feature-by-feature results

Every module passed, except for the parts below. The full table: [complete QA report, sections 2 and 6–8](../AFLR_RPM_COMPLETE_QA_REPORT.md#2-application-modules-inspected).

| Part | Result | Why |
|---|---|---|
| Gemini | PASS | Answers on the live site since 23 December 2026, with the owner's new key |
| Cloud male voice | BLOCKED | The terms of Groq's voice model are not accepted yet |
| Sound of the voice, installing on a phone, screen readers | NOT TESTED | Needs real devices |
| Small offline AI model | PARTIAL | Works offline, but some answers are partly wrong |
| Text at 150–200 % | PARTIAL | Some pages scroll sideways on a phone |

**Exam engine**

| Check | Result |
|---|---|
| Random selection without repeats; subject, topic, difficult, sequential, custom, weakness and reviewer exams | PASS |
| Full mock: 200 items, 20/20/20/40, only items with a verified answer | PASS |
| Order of questions and choices, saving answers, next, previous, jump, mark for review | PASS |
| Timer, automatic submission, resume after closing | PASS |
| No key or explanation in the page before submission | PASS |
| Score, pass rule, correct answers, explanations, references, history, retake | PASS |
| Offline exam and results | PASS |

## 3. Responsive design results

PASS at 46 screen sizes, both themes, 0 layout defects. List of sizes: [section 3](../AFLR_RPM_COMPLETE_QA_REPORT.md#3-devices-and-viewport-sizes-tested).

## 4. Online and offline results

| Check | Result |
|---|---|
| Online: live site, Groq answer from the live page | PASS |
| Online: Gemini | PASS |
| Offline: lessons, exams, flashcards, notes, planner, results, reports | PASS |
| Offline: on-device AI model | PASS (run earlier in this audit; large download) |
| Update to the new version keeps all data | PASS |

## 5. Question bank audit statistics

| Measure | Items |
|---|---:|
| In the bank / read one by one | 1,500 / 1,500 |
| Verified: a source or a calculation supports the answer | 1,353 (90 %) |
| Unverified: no reliable open source found | 145 |
| Duplicate | 2 |
| Needs revision, outdated, needs academic review (still open) | 0 |
| Wrong answer keys | 0 |
| Answer wording corrected | 6 |
| Explanations corrected (one had a factual error) | 57 |
| Ambiguous wording corrected | 3 |
| Wrong subject | 0 |
| Held out of every exam | 12 |
| Allowed in the mock board exam | 1,341 |
| Reviewed by a human expert | **0** |

| Subject | Items | Verified | Unverified | Duplicate |
|---|---:|---:|---:|---:|
| Developmental Psychology | 300 | 289 | 11 | 0 |
| Abnormal Psychology | 300 | 291 | 9 | 0 |
| Industrial-Organizational Psychology | 300 | 262 | 38 | 0 |
| Psychological Assessment | 600 | 511 | 87 | 2 |

"Verified" means that a named source or a calculation supports the answer. It is not approval by a licensed professional.

How the check was done, and results per subject and topic: [QUESTION_BANK_AUDIT.md](QUESTION_BANK_AUDIT.md). In the app: **Content Review → Quality report**, and a label on every question in exam results.

## 6. Subject coverage and alignment

The bank has 300 / 300 / 300 / 600 items, which matches the official weights of 20 / 20 / 20 / 40 %. Difficulty is 30 / 40 / 30 %, as the official Table of Specifications asks; the levels are the author's judgement.

Inside the subjects the spread is uneven:

| Subject | Too many | Too few or missing |
|---|---|---|
| Developmental | Theories (43 % of the items; official 25 %) | Mahler, Wilson, learning theories compared, death and bereavement |
| Abnormal | Specific disorders (63 %; official 50 %) | RA 11036, COVID-19 and mental health, sleep-wake disorders, sexual dysfunctions, paraphilic disorders, gender dysphoria |
| Industrial-Organizational | HR development and management (48 %; official 25 %) | Types of structure, span of control, HRD compared with HRM and OD, stages of team development, large-scale change |
| Assessment | Uses and selection of tools (37 %; official 25 %) | Ethics (8 %; official 15 %), administration and scoring, statistics |

The sorting of items into official areas is ours. Full tables: [TOS_COVERAGE.md](TOS_COVERAGE.md).

## 7. Incorrect answer keys

**None.** No item had a key pointing at the wrong option. In six items the wording of the right answer was wrong, outdated or imprecise and was corrected.

## 8. Incorrect explanations

One explanation had a factual error. 43 named the options by position ("the first option"), which is wrong because the app shuffles the choices. 13 more were incomplete, outdated or cited the wrong source. All are corrected.

## 9. Duplicates and ambiguous questions

- No two questions are the same. Two items ask the same thing as another item; they are marked Duplicate and stay out of the mock exam.
- 17 groups of items are about the same point, for example a definition and a case. They are listed in the [audit](QUESTION_BANK_AUDIT.md#items-on-the-same-point).
- Three items had ambiguous wording and were corrected.

## 10. Guideline alignment

| Rule | Source | In the app |
|---|---|---|
| Subject weights 20/20/20/40 | Board of Psychology Resolution No. 02, s. 2023 | Mock board exam |
| Pass: weighted average of at least 75 %, no subject below 60 % | RA 10029, Section 18 | Mock board scoring |
| Difficulty 30/40/30 | Same resolution, annex | Whole bank; an exam draws at random |
| Scope of a psychometrician's work, supervision | RA 10029, Section 3(d), and its implementing rules | Lessons and questions |
| Code of Ethics for psychology practitioners | Board Resolution No. 11, s. 2017 | Lessons and questions |

**Differences from the real exam:** the PRC gives each subject its own time and set; the mock uses one timer of 4 hours for 200 items. The PRC can change its rules; check [the Board of Psychology page](https://www.prc.gov.ph/Pages/PRBv4/Psychology.htm) before the exam.

**Not available:** the PRC does not publish past questions, item statistics or an official reading list that could be compared with the bank.

## 11. References used

Philippine documents:

- [RA 10029](https://www.prc.gov.ph/sites/default/files/Psychology%20-%20Board%20Law_0.pdf) and its [implementing rules](https://www.prc.gov.ph/sites/default/files/Board%20of%20Psychology%20-%20Implementing%20Rules%20and%20Regulation_0.pdf)
- [Resolution No. 02, s. 2023](https://www.prc.gov.ph/sites/default/files/2023-02%20publishedPSYCHO.pdf) and its [annex with the Table of Specifications](https://www.prc.gov.ph/sites/default/files/2023-02%20published%20Annex%20ABpsycho.pdf)
- [Code of Ethics and Professional Standards](https://www.pap.ph/downloadable/PRC_Code_of_Ethics_and_Professional_Standards_for_Psychology_Practitioners_in_the_Philippines.pdf) (Board Resolution No. 11, s. 2017)

Academic sources: APA Dictionary of Psychology, OpenStax, Lumen Learning, Saylor, StatPearls, MSD Manual, Petersen's *Principles of Psychological Assessment*, PubMed and ERIC abstracts, O*NET and OPM guides, and others. The [audit](QUESTION_BANK_AUDIT.md#sources-used) counts them; `content/validation/evidence.json` names the source, link and quote for each item. Printed textbooks, DSM-5-TR and test manuals were not available and are not cited as checked.

## 12. Corrected questions

547 corrections in 522 questions. Original text, corrected text, reason and reference: [QUESTION_BANK_CORRECTIONS.md](QUESTION_BANK_CORRECTIONS.md).

Most (481) shorten a right answer that could be guessed by its length. IDs and choice positions did not change, so earlier results stay correct.

## 13. Questions that need a human reviewer

159 items: [QUESTIONS_FOR_REVIEW.md](QUESTIONS_FOR_REVIEW.md). Twelve of them are kept out of every exam because an AI checker disagrees with the key, although a source supports it.

## 14. Database integrity

PASS: no new database version was needed; upgrades from versions 1 and 2, backup and restore, two tabs, full storage and a blocked database were tested. Details: [section 10](../AFLR_RPM_COMPLETE_QA_REPORT.md#10-database-integrity-results).

## 15. Production build

PASS: `npm run build` finishes without errors (3,636 modules; 103 files, 9.2 MB, stored for offline use). The content step accepts all 1,500 questions and 47 lessons with 0 errors and 0 warnings. No API key was found in the built files.

**Deployment:** the live site has the audited version (checked 23 December 2026, 01:06 UTC). The owner created the Netlify site again, so the address changed from `aflr.netlify.app`, which no longer exists, to <https://aflr-rpm.netlify.app>. The question data there has the version of this repository (`d8c19dfb05a3`), the main script has the same name as in the tested build, and all three online AI providers answered. Study records belong to the address they were made on: to move them, download a backup on the old address and restore it on the new one.

## 16. Remaining issues and recommendations

1. **Expert review of the bank.** Start with the 12 disputed items, then the Unverified ones.
2. **New questions for the gaps** in section 6. The bank was kept at 1,500 items.
3. **Longest-option pattern:** the right answer is the longest option in 46 % of the items (57 % before; 25 % would be chance).
4. **Tests on real devices**, Safari and screen readers.
5. **Difficulty levels** need answers from real examinees to be confirmed.
