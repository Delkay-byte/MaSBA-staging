# Intelligence validation with populated synthetic data

**Date:** 15 December 2026
**Feature:** `src/pages/IntelligencePage.tsx` and `src/domain/advancedAnalytics.ts`
**Synthetic dataset and independent expectations:** `src/domain/intelligenceValidation.test.ts`
**Result:** **VERIFIED for the validated calculations below.** Remaining limitations are listed in section 9.
**Data used:** synthetic learners and synthetic marks only. The owner's workbook and real learner records were never read, copied or used.

## 1. Feature inventory

| View / calculation           | Function                                      | What it shows                                                                                                                     |
| ---------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Overview KPIs                | `computeClassSummary`, `classSubjectAnalysis` | Class average, complete learners, strongest and weakest subject, at-risk count                                                    |
| Subject performance          | `classSubjectAnalysis`                        | Per-subject average, spread, support count, excelling count, completion                                                           |
| Boys vs girls                | `genderAnalysis`                              | Group count, results, average, highest, lowest, support count, distribution                                                       |
| Subject comparison by gender | `genderAnalysis`                              | Boys/girls average and n per subject, difference                                                                                  |
| Across terms                 | `genderAnalysis`                              | Boys/girls average and n per term snapshot                                                                                        |
| Learner profile              | `learnerProfile`                              | Per-subject percentage, class average, difference, classification, reason, history, change since the previous term, interventions |
| Strength and support lists   | `learnerProfile`                              | Subjects at or above the strength threshold, at or below the support threshold                                                    |
| At-risk register             | `atRiskLearners`                              | Rule-based indicators with evidence and acknowledgement state                                                                     |
| Trends across terms          | `performanceTrends`                           | Improving, declining and stable learners, score and position change                                                               |
| Assessment quality           | `assessmentQuality`                           | Component averages, below-threshold and target ratios, CA vs exam, unusually difficult subjects                                   |

## 2. Data sources used

- `workspace.marks` keyed by subject, learner and component (`src/domain/types.ts`).
- `workspace.subjects`, `workspace.schemes`, `workspace.classes`, `workspace.terms`, `workspace.learners`.
- `workspace.settings` thresholds: strength 70, support 40, target 60, decline 5.
- `workspace.observations`, `workspace.interventions`, `workspace.riskAcknowledgements`.
- Derived results from `src/domain/assessment.ts` (`computeSubjectResults`, `computeOverallResults`).

## 3. Calculations and rules

- Subject percentage = `(sum of CA marks + exam scaled) / maximum × 100`. A missing mark is `null`, never zero. A subject is `complete` only when every CA component and the examination are present.
- Overall average = mean of non-null subject percentages for subjects with `includeInOverall`. Overall position is final only when every required subject is complete. One subject never produces an overall position.
- Learner classification: `strength` when the subject is **complete** and percentage ≥ strength threshold; `support` when complete and percentage ≤ support threshold; `incomplete` otherwise.
- At-risk rules: overall average at or below support (complete results only); two or more complete subjects at or below support; any missing marks; a decline of at least the decline threshold across terms.
- Trends need at least two terms with **complete** comparable results. A single assessment cannot be a trend.
- Gender comparisons use recorded gender only and are not causal.

## 4. Synthetic dataset design

Seven learners in Basic One, two subjects (English Language, Mathematics), five components per subject:

| Learner       | Recorded gender | English                       | Mathematics                   | Term 2 overall          |
| ------------- | --------------- | ----------------------------- | ----------------------------- | ----------------------- |
| Ama Mensah    | girl            | 80                            | 60                            | 85 (improved)           |
| Kofi Boateng  | boy             | 50                            | 30                            | 20 (declined)           |
| Efua Asante   | girl            | 90                            | 85                            | 90                      |
| Yaw Owusu     | boy             | 40                            | 20                            | 60 (strong improvement) |
| Adwoa Baah    | girl            | 70                            | 75                            | 72.5 (stable)           |
| Kwame Nkrumah | boy             | one CA mark only (incomplete) | one CA mark only (incomplete) | 60                      |
| Nii Tetteh    | not recorded    | 60                            | 60                            | 65                      |

The second term is a separate class with its own subject records, linked by stable master learner IDs. This mirrors real term structure and prevents one term's marks from leaking into another.

## 5. Independent expected calculations

All expectations are plain arithmetic in the test file, never produced by the application functions.

| Quantity                         | Independent calculation                                      | Expected |
| -------------------------------- | ------------------------------------------------------------ | -------- |
| Ama English                      | 16 + 8 + 8 + 8 CA = 40; exam 80 scaled 40; 80/100            | 80%      |
| Ama overall                      | (80 + 60) / 2                                                | 70%      |
| Girls average (term 1)           | (70 + 87.5 + 72.5) / 3                                       | 76.67%   |
| Boys average (term 1)            | Kofi 40, Yaw 30; Kwame incomplete excluded                   | 35%      |
| English subject average          | (80 + 50 + 90 + 40 + 70 + 60) / 6                            | 65%      |
| Mathematics subject average      | (60 + 30 + 85 + 20 + 75 + 60) / 6; Kwame incomplete excluded | 55%      |
| Ama change across terms          | 85 − 70                                                      | +15      |
| Kofi change across terms         | 20 − 40                                                      | −20      |
| Adwoa change across terms        | 72.5 − 72.5                                                  | 0        |
| English Test 1 component average | mean of (16, 10, 18, 8, 14, 12) / 20 × 100                   | 65%      |

## 6. Actual application outputs

Produced by `npx vitest run src/domain/intelligenceValidation.test.ts`:

| Check                                | Application result                                                                   | Matches independent value |
| ------------------------------------ | ------------------------------------------------------------------------------------ | ------------------------- |
| Ama subject percentages              | English 80, Mathematics 60                                                           | VERIFIED                  |
| Ama overall average and completeness | 70, complete                                                                         | VERIFIED                  |
| Kwame Mathematics classification     | `incomplete`, missing marks reported                                                 | VERIFIED                  |
| Nii gender                           | `unspecified`, listed for correction                                                 | VERIFIED                  |
| Girls count, with results, average   | 3, 3, 76.67                                                                          | VERIFIED                  |
| Boys count, with results, average    | 3, 2, 35                                                                             | VERIFIED                  |
| English and Mathematics averages     | 65 and 55                                                                            | VERIFIED                  |
| Strongest / weakest subject          | English Language / Mathematics                                                       | VERIFIED                  |
| Ama, Kofi, Adwoa term changes        | +15, −20, 0                                                                          | VERIFIED                  |
| Term 1 change badge                  | No previous term, no badge                                                           | VERIFIED                  |
| Term 2 previous term and change      | First Term, +15                                                                      | VERIFIED                  |
| At-risk evidence                     | Kofi overall below support; Yaw two subjects; Kwame missing marks; no duplicate rows | VERIFIED                  |
| Test 1 component average             | 65%                                                                                  | VERIFIED                  |
| Empty workspace                      | No averages, insufficient trend, no at-risk rows, no strongest subject               | VERIFIED                  |

## 7. Defects found and corrected

| #    | Defect                                                        | Effect before                                                               | Correction                                                                     |
| ---- | ------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| I-1  | A partial subject total was classified as strength or support | A learner with one CA mark could look "weak" when marks were merely missing | Classification requires `complete`. The reason says the subject is incomplete. |
| I-2  | Subject class average included incomplete results             | Distorted comparison against the class                                      | Complete results only                                                          |
| I-3  | Boys/girls summary averaged incomplete overall results        | Group averages mixed partial totals with real averages                      | Complete overall results only                                                  |
| I-4  | Trend detection accepted incomplete results                   | A partial total could look like improvement                                 | Complete results only                                                          |
| I-5  | Trend subject changes keyed by subject name                   | Duplicate subject names overwrote each other                                | Keyed by subject ID                                                            |
| I-6  | "Previous term" could be a later term                         | The change badge could compare against a future term                        | Uses the preceding history row only, and hides the badge when there is none    |
| I-7  | Support threshold used `<` in some views and `<=` in others   | A mark exactly on the threshold changed category by view                    | `<=` consistently for support                                                  |
| I-8  | Null averages were drawn as zero                              | A missing average looked like a real zero score                             | Null rows are omitted and components say "No entered marks"                    |
| I-9  | Gender differences were shown for very small groups           | A one-learner group looked like a finding                                   | "Small sample" below 3 per group plus a visible warning                        |
| I-10 | Term comparison had no sample sizes                           | No way to judge reliability                                                 | Boys n and girls n columns added                                               |
| I-11 | Learners with no recorded gender were only counted            | The teacher could not correct them                                          | They are named in the gender view, with a link to the correction rule          |
| I-12 | The class summary averaged incomplete overall results         | Missing marks lowered the class average, median, lowest score and pass rate | `computeClassSummary` uses complete results only, with a regression test       |

## 8. Regression protection

- `src/domain/intelligenceValidation.test.ts`: 8 independent tests.
- `src/domain/advancedAnalytics.test.ts`: updated for complete-result rules, plus a complete low result still classified as support.
- Full suite: **198 unit/backend tests pass**.

## 9. Remaining limitations

- No statistical significance test or confidence interval is shown. Differences remain descriptive.
- Distribution buckets are coarse and not configurable.
- Question-level difficulty is unavailable because the data model stores component marks only.
- Component quality averages include entered marks from incomplete rows. This is documented in the UI as a descriptive measure.
- Trends need at least two terms with complete results. One term is correctly reported as insufficient.
- The "needs support" indicator is a threshold rule, not a diagnosis. It must not be used as one.
- Intelligence is validated with synthetic data. It is not yet validated against the owner's real workbook because that data must stay private and untouched.
