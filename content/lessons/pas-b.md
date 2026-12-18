=== LESSON pas-04
subject: assessment
order: 4
title: Reliability
topics: Reliability
summary: Classical test theory, the main methods of estimating reliability and the error each captures, the standard error of measurement and of the difference, factors that affect reliability, and modern alternatives such as generalizability theory and IRT.
references: Cohen, R. J., Schneider, W. J., & Tobin, R. M., Psychological Testing and Assessment (McGraw-Hill); Nunnally, J. C., & Bernstein, I. H., Psychometric Theory (McGraw-Hill); Cronbach, L. J. (1951). Coefficient alpha and the internal structure of tests. Psychometrika, 16, 297–334

## Classical test theory
Classical test theory states that an observed score is the sum of a **true score** and **error**: **X = T + E**. Error is assumed to be random, with a mean of zero and no correlation with true scores. **Reliability** is the proportion of observed-score variance that is true-score variance (r_xx = σ²T / σ²X). It refers to **consistency**, and it is a property of scores from a particular group and context rather than of the test itself. The **domain sampling model** treats a test as a sample of items from a larger domain.

## Methods of estimating reliability
| Method | Procedure | Main error source |
|---|---|---|
| Test–retest | Same test given twice; correlate scores | Time sampling (changes over time); practice and memory effects |
| Alternate (parallel) forms | Two equivalent forms; correlate scores | Content sampling (and time, if delayed) |
| Split-half | Correlate two halves (for example, odd vs. even items), then apply the **Spearman–Brown** formula | Content sampling |
| KR-20 / KR-21 | Internal consistency for **dichotomous** items (KR-21 assumes equal difficulty) | Content sampling and heterogeneity |
| Coefficient (Cronbach's) alpha | Internal consistency, used for items with more than two response options (on right/wrong items it equals KR-20) | Content sampling and heterogeneity |
| Inter-scorer (inter-rater) | Agreement between scorers; **Cohen's kappa** (two raters, categories) or the intraclass correlation | Scorer differences |

**Parallel forms** have equal means and variances; **alternate forms** are similar but not strictly equal. Split-half reliability underestimates full-test reliability because each half is shorter, which the **Spearman–Brown** formula corrects. Internal consistency should **not** be used for **speed tests**, which artificially inflate it; use test–retest or alternate forms, or split the test by timed halves.

## Interpreting reliability
Reliabilities of about **.90 or higher** are expected for important individual decisions; **.70–.80** may suffice for research or screening. Reliability increases with **more items** (Spearman–Brown), **greater score variability** (heterogeneous samples), items of moderate difficulty and good administration; it decreases with **restriction of range**, guessing and fatigue. Reliability sets a ceiling on validity: a validity coefficient cannot exceed the square root of the reliability (and the **correction for attenuation** estimates the correlation if measures were perfectly reliable).

## Standard errors
- **Standard error of measurement (SEM)** = SD × √(1 − r_xx). It describes the spread of a person's observed scores around the true score and is used to build **confidence intervals** (±1 SEM ≈ 68%; ±1.96 SEM ≈ 95%).
- **Standard error of the difference** = SD × √(2 − r₁ − r₂) for comparing two scores; it is larger than either SEM. It is also the basis of **banding** and **reliable change indices**.
- Do not confuse the SEM with the **standard error of estimate**, which describes errors in predicting a criterion from a test.

Difference scores (such as gain scores) are often less reliable than either test, especially when the two tests are highly correlated.

## Beyond classical test theory
- **Generalizability theory** (Cronbach) analyzes multiple sources of error (**facets**, such as raters, occasions and items) at once, producing generalizability coefficients for specific **universes** of conditions.
- **Item response theory (IRT)** replaces a single reliability coefficient with **test information** and a standard error that varies across ability levels.
- **Criterion-referenced tests** focus on the consistency of mastery decisions rather than correlations.

### TERMS
- True score :: The hypothetical average score a person would obtain over infinite testings.
- Reliability coefficient :: The proportion of observed-score variance attributable to true-score variance.
- Test–retest reliability :: Consistency of scores across two administrations of the same test.
- Spearman–Brown formula :: A formula estimating reliability when test length changes.
- Coefficient alpha :: An internal consistency estimate based on item variances.
- KR-20 :: An internal consistency estimate for dichotomously scored items.
- Standard error of measurement :: An estimate of the error around an individual's observed score.
- Standard error of the difference :: The error used to judge whether two scores differ meaningfully.
- Generalizability theory :: A framework for estimating several sources of measurement error at once.
- Correction for attenuation :: Estimating the correlation between two variables if both were measured without error.

### THEORISTS
- Charles Spearman :: Early classical test theory and the Spearman–Brown formula (with William Brown).
- Lee Cronbach :: Coefficient alpha and generalizability theory.
- G. Frederic Kuder and Marion Richardson :: KR-20 and KR-21 formulas.
- Jacob Cohen :: The kappa coefficient of agreement.

### EXAMPLES
- A test has SD = 15 and reliability .91, so SEM = 15 × √.09 = 4.5; a score of 100 has a 68% confidence band of about 95.5 to 104.5.
- Doubling the length of a test with reliability .60 raises estimated reliability to 2(.60) / (1 + .60) = .75.

=== LESSON pas-05
subject: assessment
order: 5
title: Validity and Test Utility
topics: Validity and Test Utility
summary: The unified concept of validity and its sources of evidence, criterion-related validation and decision accuracy, construct validation, and how utility analysis, base rates and selection ratios determine a test's practical value.
references: AERA, APA, & NCME, Standards for Educational and Psychological Testing (2014); Messick, S. (1995). Validity of psychological assessment. American Psychologist, 50, 741–749; Campbell, D. T., & Fiske, D. W. (1959). Convergent and discriminant validation by the multitrait-multimethod matrix. Psychological Bulletin, 56, 81–105; Cohen, R. J., Schneider, W. J., & Tobin, R. M., Psychological Testing and Assessment (McGraw-Hill)

## The concept of validity
The *Standards* define validity as the degree to which **evidence and theory support the interpretations of test scores for proposed uses**. Validity is a property of **interpretations**, not of the test itself, and it is a matter of degree. Messick's unified view treats all validity as **construct validity** and includes the **consequences** of test use. The *Standards* list five sources of evidence: **test content**, **response processes**, **internal structure**, **relations to other variables** and **consequences of testing**.

## Content and face validity
- **Content validity** — how well items represent the domain, established by expert judgment and a **test blueprint (table of specifications)**. Lawshe's **content validity ratio**: CVR = (nₑ − N/2) / (N/2), where nₑ is the number of experts rating an item essential.
- **Face validity** — whether a test appears to measure what it claims to the test taker; it affects acceptance and motivation but is not technical evidence.

## Criterion-related validity
- **Concurrent** — test and criterion measured at about the same time.
- **Predictive** — test scores predict a later criterion (such as grades or job performance).
- The **validity coefficient** is the correlation between test and criterion; its square shows explained variance. Coefficients of .30–.50 are often useful.
- A good criterion is **relevant**, **reliable** and **uncontaminated**. **Criterion contamination** occurs when the criterion is influenced by knowledge of test scores.
- **Incremental validity** — how much a test adds to prediction beyond existing predictors.
- **Range restriction** lowers validity coefficients; **cross-validation** on a new sample usually shows **shrinkage**.
- **Validity generalization** (Schmidt and Hunter) showed that much variation in validity across studies is due to artifacts such as small samples and unreliability.
- **Moderator variables** change the strength of a relationship; **suppressor variables** improve prediction by removing irrelevant variance.

## Construct validity
Evidence includes **convergent** correlations (with measures of the same construct), **discriminant** correlations (low correlations with measures of different constructs), **factor analysis** (exploratory or confirmatory), **developmental changes**, **contrasted (known) groups** and experimental effects. Campbell and Fiske's **multitrait-multimethod (MTMM) matrix** supports construct validity when same-trait, different-method correlations (**validity diagonal**) exceed correlations between different traits.

## Decision accuracy and utility
| | Criterion success | Criterion failure |
|---|---|---|
| Selected (above cut) | True positive | **False positive** |
| Rejected (below cut) | **False negative** | True negative |

Testing textbooks often call every correct classification a **hit** and every wrong one a **miss**. In signal-detection terms, a hit is a true positive and a true negative is a **correct rejection**.

**Sensitivity** is the proportion of true cases correctly identified; **specificity** is the proportion of non-cases correctly identified. The **base rate** is the proportion of people who would succeed (or have the condition); with low base rates, even good tests produce many false positives. The **selection ratio** is the proportion of applicants hired; a low ratio makes a valid test more useful. **Taylor–Russell tables** estimate the proportion of successful hires from validity, base rate and selection ratio; **Naylor–Shine tables** estimate the gain in average criterion score; the **Brogden–Cronbach–Gleser** formula estimates monetary utility. Raising a cut score reduces false positives but increases false negatives.

### TERMS
- Validity :: The degree to which evidence and theory support score interpretations for their intended uses.
- Content validity ratio :: Lawshe's index of expert agreement that an item is essential.
- Predictive validity :: Evidence that test scores predict a criterion measured later.
- Criterion contamination :: Influence of predictor information on criterion ratings.
- Incremental validity :: The added predictive value of a test beyond existing measures.
- Discriminant evidence :: Low correlations with measures of theoretically different constructs.
- Base rate :: The proportion of a population that has a characteristic or would succeed.
- Selection ratio :: The number of people hired divided by the number of applicants.
- False positive :: A person predicted to succeed or have a condition who does not.
- Shrinkage :: The decrease in validity when a prediction equation is applied to a new sample.

### THEORISTS
- Samuel Messick :: Unified construct-based view of validity, including consequences.
- Lee Cronbach and Paul Meehl :: Construct validity and the nomological network.
- Donald Campbell and Donald Fiske :: Multitrait-multimethod matrix.
- C. H. Lawshe :: Content validity ratio.
- H. C. Taylor and J. T. Russell :: Taylor–Russell utility tables.

### EXAMPLES
- Eight of ten experts rate an item essential: CVR = (8 − 5) / 5 = 0.60.
- A depression screener is used in a population where only 2% are depressed; even with good sensitivity and specificity, many positive results will be false positives.

=== LESSON pas-06
subject: assessment
order: 6
title: Test Development and Item Analysis
topics: Test Development and Item Analysis
summary: The stages of test construction, item formats and writing guidelines, scaling methods, classical item analysis indices, and item response theory.
references: Cohen, R. J., Schneider, W. J., & Tobin, R. M., Psychological Testing and Assessment (McGraw-Hill); DeVellis, R. F., Scale Development: Theory and Applications (Sage); Embretson, S. E., & Reise, S. P., Item Response Theory for Psychologists (Erlbaum)

## Stages of test development
1. **Test conceptualization** — define the construct, purpose and audience; review existing tests; plan a **pilot study**.
2. **Test construction** — choose a **scaling method** and **item format**, write an **item pool** (usually about twice the number of items needed).
3. **Test tryout** — administer to people similar to the target population (a common rule is at least 5–10 people per item).
4. **Item analysis** — evaluate item difficulty, discrimination, reliability and validity.
5. **Test revision** — revise or drop items, cross-validate, and eventually re-norm (tests age because of content and norm changes).

## Item formats and writing
- **Selected-response** — multiple choice, true–false, matching. Good multiple-choice items have a clear stem, one correct answer and **plausible distractors**; avoid "all of the above", double negatives and grammatical cues.
- **Constructed-response** — completion, short answer, essay; require scoring rubrics.
- **Scaling methods** — **Likert** (summated ratings of agreement), **Guttman** (cumulative items, where agreeing with a stronger item implies agreeing with weaker ones), **Thurstone** (equal-appearing intervals), **paired comparisons**, **semantic differential**, and categorical or comparative sorting.
- **Scoring models** — **cumulative** (more points = more of the trait), **class/category** (placement in a category) and **ipsative** (comparisons within the person).

## Classical item analysis
- **Item difficulty (p)** — the proportion answering correctly (higher p = easier item). The **optimal difficulty** for a four-option multiple-choice item is about halfway between chance (.25) and 1.00, about **.625**; for discrimination, items around .50 maximize variance.
- **Item discrimination (d)** — how well an item separates high and low scorers; computed as the difference in proportions correct between the upper and lower groups (often the **top and bottom 27%**), or as the **point-biserial** correlation with total score. Negative discrimination signals a flawed item or key.
- **Distractor analysis** — a good distractor attracts more low scorers than high scorers; a distractor no one chooses is useless.
- **Item reliability and validity indices** — an item's contribution to internal consistency and to prediction of a criterion.
- **Floor effects** (too hard to distinguish low scorers) and **ceiling effects** (too easy to distinguish high scorers) restrict range.
- **Qualitative item analysis** — think-aloud administration, expert panels and examinees' feedback.

## Item response theory
IRT models the probability of a correct (or keyed) response as a function of the test taker's latent trait level (θ). The **item characteristic curve (ICC)** is S-shaped. Parameters: **b** (difficulty: the θ level at which the probability is .50), **a** (discrimination: the slope) and **c** (guessing: the lower asymptote). The **Rasch (one-parameter)** model estimates difficulty only. IRT supports **computerized adaptive testing**, item banking, test equating and detecting **differential item functioning (DIF)**. Unlike classical statistics, IRT item parameters are designed to be **sample invariant**.

### TERMS
- Item pool :: The collection of items from which the final test is drawn.
- Likert scale :: A summated rating scale of agreement with statements.
- Guttman scale :: A cumulative scale in which items are ordered by intensity.
- Item difficulty index :: The proportion of test takers answering an item correctly.
- Item discrimination index :: How well an item differentiates high and low scorers.
- Distractor :: An incorrect option in a multiple-choice item.
- Ceiling effect :: Inability to distinguish among high scorers because a test is too easy.
- Item characteristic curve :: A graph of the probability of a correct response across trait levels.
- Computerized adaptive testing :: Testing in which items are selected based on previous responses.
- Differential item functioning :: An item functioning differently for groups with equal trait levels.

### THEORISTS
- Rensis Likert :: Summated rating scales.
- Louis Guttman :: Cumulative (Guttman) scaling.
- Louis Thurstone :: Method of equal-appearing intervals.
- Georg Rasch :: One-parameter logistic IRT model.
- Frederic Lord :: Development of item response theory.

### EXAMPLES
- On an item, 80% of the upper group and 30% of the lower group answer correctly: d = .80 − .30 = .50, a strongly discriminating item.
- A distractor chosen mostly by high scorers suggests the item is ambiguous or miskeyed and should be reviewed.
