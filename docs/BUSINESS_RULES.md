# MaSBA Business Rules

These rules are authoritative for the product. They were derived from the supplied workbook `SBA_BASIC_ONE_Fixed.xlsx`, the teacher's stated workflow and the BloomCore secure-engineering standard. Do not change them silently. A change requires an explicit product decision, updated tests and updated documentation.

## 1. Assessment scheme

An assessment scheme belongs to a subject and contains:

- one or more **continuous assessment (CA)** components, each with a maximum;
- **exactly one examination** component with a raw maximum;
- an **examination scale maximum** (the workbook uses 50).

The total maximum is `sum(CA maxima) + exam scale maximum`.

The default scheme reproduces the supplied workbook:

| Component         | Kind           | Maximum |
| ----------------- | -------------- | ------: |
| Test 1            | CA             |      20 |
| Group Work        | CA             |      10 |
| Test 2            | CA             |      10 |
| Project Work      | CA             |      10 |
| Terminal Exam     | Exam (raw)     |     100 |
| Examination scale | Output maximum |      50 |

CA maximum = 50. Final subject maximum = 100.

Schemes are configurable per subject. Different subjects may use different schemes.

## 2. Mark semantics

1. **Blank is not zero.** A blank mark is stored as `null` and remains missing.
2. **Zero is a real mark.** A stored `0` contributes zero and counts as entered.
3. A mark must be a finite number between `0` and the component maximum.
4. At most two decimal places are accepted by default.
5. Negative marks and marks above the maximum are rejected.
6. The UI never commits an invalid value. It highlights the cell and shows a clear message.

## 3. Subject calculation

For each active learner and subject:

```
CA total       = sum of entered CA component marks
                 (blank if no CA component is entered)
exam scaled    = raw exam / raw exam maximum × exam scale maximum
                 (blank if the raw exam is blank)
subject total  = (CA total or 0) + (exam scaled or 0)
                 (blank only if both are blank)
percentage     = subject total / subject total maximum × 100
complete       = every CA component entered AND the exam entered
```

The partial-CA rule deliberately matches the workbook formula `=IF(COUNT(B:E)=0,"",SUM(B:E))`. A partially entered CA still shows a partial total, but the result is **incomplete** and cannot be final.

No rounding is applied internally. Display uses one decimal place. Ranking compares values at six decimal places to avoid floating-point noise.

## 4. Ranking

- Ranking is descending by final total.
- Competition ranking applies: `1, 2, 2, 4`.
- Genuine ties share a position. Ties are never broken alphabetically or by row order.
- Equal means equal at the defined comparison precision (`1e-6`).
- Every subject has an independent ranking.
- The overall class position uses the same rule on the overall average.

## 5. Overall class result

Default and documented behaviour:

- Include every subject with `includeInOverall = true` for the class, regardless of who teaches it.
- Normalize each subject to a percentage out of 100, so different maxima remain comparable.
- Average the percentages with **equal weight**.
- Rank descending with shared positions.

**A single subject never produces an overall position or overall average.** At least two required subjects must have results before overall positions are calculated. This is deliberate: one subject is a subject result, not a class position.

Overall positions are:

- **unavailable** when there are fewer than two required subjects, or when no learner results exist;
- **provisional** when at least two required subjects exist but some learner results are incomplete;
- **final** only when every active learner is complete in every required subject.

The results page states which case applies and names the missing subject count. Subject positions remain available regardless.

Custom weights are allowed only when the teacher explicitly switches to custom weighting in Settings. A weight of zero excludes that subject from the average. At least one weight must be positive. There is no hidden weighting.

A learner's overall result is **complete** only when every included subject is complete.

## 6. Provisional versus final

- Provisional positions are for review only and are always labelled.
- A subject's final positions are produced only when every active learner in that class is complete for that subject.
- Overall final positions are produced only when every active learner is complete in every included subject.
- A blank mark never silently produces a final result.
- Incomplete learners are listed with the subjects they are missing.
- Finalization is blocked while results are incomplete.

## 7. Finalization and locking

- The teacher may finalize a complete subject result set or the overall class result.
- Finalization locks marks for that subject (or the whole class for overall finalization) until reopened.
- Reopening requires a written reason, confirmation, and creates an audit entry.
- Re-finalization replaces the prior finalization record for that scope.

## 8. Learner rules

- Each learner has a permanent opaque ID.
- Names are editable; IDs are not reused.
- A normalized name is used only for matching suggestions.
- Two similar names are never merged automatically.
- Inactive and transferred learners remain in history but are not actively ranked.
- Reusing a class roster in a new term copies active learners and subjects, clones schemes, and **does not copy marks**.

## 8.1 Teacher subject scope

A class may hold subjects taught by more than one teacher. Each subject records:

| Field              | Meaning                                                | Default                                                         |
| ------------------ | ------------------------------------------------------ | --------------------------------------------------------------- |
| `assignedToMe`     | The teacher using this workspace handles this subject. | `true`; legacy records without the field are treated as `true`. |
| `includeInOverall` | This subject is required for overall class positions.  | `true` on create/import.                                        |
| `teacherLabel`     | Optional source or teacher label for combined results. | empty                                                           |

Rules:

1. Scope controls the marks tabs and analytics filter. It does **not** silently remove a subject from overall positions.
2. A single-subject teacher can create or import only her subject, manage the shared learner list, enter marks, see subject totals and positions, and use subject analytics. She does not have to set up unrelated subjects.
3. If other subjects exist, she can mark them "not mine"; they stay visible under **All subjects** and continue to count towards overall positions unless their `includeInOverall` is turned off.
4. Turning off `includeInOverall` for all but one subject makes overall positions unavailable by design.
5. Overall results always use all required subjects, never only the teacher's own subjects.
6. Combining results from several teachers is a **data-model capability, not a sharing feature**. Results are stored per subject and keyed by the same master learner ID, with an optional source label. MaSBA does not let several teachers share or edit one workspace. That would need an explicit sharing, authentication and authorisation design, which is not implemented.
7. Learner identity stays stable across subjects and terms through the opaque learner ID. A future merge must reconcile names to IDs explicitly, never by automatic fuzzy merge.

## 9. Import rules

1. The original workbook is never modified.
2. Every worksheet with a `Student Name` header is shown, including duplicates.
3. A duplicate worksheet must receive an explicit decision.
4. A possible spelling match must receive an explicit decision.
5. Original values are preserved in the preview until confirmation.
6. Invalid marks block the import until corrected.
7. Missing sheets, missing columns and unreadable rows are reported.
8. The import creates stable learner IDs and maps confirmed name variants to one master learner.
9. No worksheet is silently discarded.
10. Importing into an existing class reuses exact normalized name matches and adds new learners.

## 10. Pass threshold and grades

- The pass threshold is `null` by default.
- Pass rate is shown only after the teacher configures a threshold.
- MaSBA does not invent grades, grade bands or a pass mark.
- No ranking is based on a pass mark.

## 11. Export rules

- CSV exports are UTF-8 with a BOM and CRLF line endings for Excel.
- Text cells beginning with `=`, `+`, `-`, `@`, tab or carriage return are prefixed with an apostrophe to prevent spreadsheet formula injection.
- Numeric cells are not altered.
- A CSV export is not a backup. Only the structured JSON backup preserves schemes, settings, academic structure and audit records.
- A restore is reviewed first, checks the schema and SHA-256 checksum, and keeps a recovery copy of the current workspace on the device before replacement.

## 12. Audit rules

Audited actions include mark updates, bulk marks, undo, imports, learner changes, class/term creation, subject creation, scheme changes, finalization, reopening, settings changes and restore. Entries contain a timestamp, actor label, action, entity and human summary. They never contain OAuth tokens. The audit list is capped at 500 entries in the workspace.

## 13. Supplied workbook: verified facts

The workbook was inspected directly (openpyxl). These are observations, not assumptions:

- 7 visible worksheets: ENGLISH, MATHS, SCIENCE, RME, ` HISTORY 1`, CREATIVE ARTS, Sheet1.
- 49 learner rows per sheet (rows 10–58).
- Every sheet uses the same 10-column layout and the same maxima (20/10/10/10/50/100/50/100).
- `Sheet1` duplicates ENGLISH for learners and marks. Two formula cells differ: one hard-coded scaled exam value and two formula cells where ENGLISH has hard-coded values. The hard-coded values equal the formula results.
- SCIENCE has one learner-name spelling difference against the other sheets (`... FLAGBE` versus `... ELAGBE`).
- MATHS, SCIENCE, RME and CREATIVE ARTS have **no terminal exam marks** for any learner.
- ENGLISH is missing one terminal exam mark.
- HISTORY has one hard-coded scaled exam cell that equals its formula result.
- The workbook formulas are:
  - CA: `=IF(COUNT(B:E)=0,"",SUM(B:E))`
  - Scaled exam: `=IF(G="","",G/100*50)`
  - Total: `=IF(AND(F="",H=""),"",N(F)+N(H))`
  - Position: `=IF(I="","",RANK(I,$I$10:$I$58,0))`
- Excel `RANK` uses competition ranking and ranks rows with partial totals. MaSBA keeps this for **provisional** positions but refuses to call them final while marks are missing.

## 14. Parity evidence

A local-only test imported the real workbook into the MaSBA engine and independently reimplemented the workbook formulas for every learner and subject. It compared **294 learner-subject totals and provisional ranks: 294 compared, 0 mismatches**. The test file was deleted afterwards and no learner data entered the repository.

## 15. Named invariants

Every one has an automated regression test unless marked otherwise.

1. Blank ≠ zero.
2. CA total equals the sum of entered CA components.
3. Exam scaling uses the scheme's raw maximum and scale maximum.
4. Subject total equals CA + scaled exam when present.
5. Positions use competition ranking and preserve ties.
6. Final positions are withheld while results are incomplete.
7. Overall averages normalize differing subject maxima.
8. Overall finalization requires all learners complete.
9. Custom weights apply only when explicitly selected.
10. A mark above maximum is rejected.
11. CSV formula injection is neutralized.
12. A backup with a mismatched checksum is rejected.
13. A mark outside range or an orphan mark invalidates the workspace.
14. A scheme must have exactly one exam component.
15. Finalized marks cannot be edited until reopened. (Enforced in the data layer; covered by code review, not yet by an automated test.)
16. A stale session cannot overwrite a newer revision. (Repository check implemented; live Google path unverified.)
17. An empty workspace has no classes, learners, subjects or marks. (Unit test and browser test.)
18. One subject never produces an overall position or overall average. (Unit, data-layer and browser tests.)
19. Overall finalization is refused by the data layer when required subjects are incomplete. (Unit test.)

## 16. Cloud authority and synchronisation

- Convex is the authoritative store for persisted records, permissions, mark validation, calculations, rankings, finalization and audit.
- The browser may calculate provisional values for speed. It must label them provisional.
- Every local change gets an operation ID. A replayed operation must not apply twice.
- A push must match the cloud base revision. A mismatch is a conflict shown to the teacher, never a silent last-write-wins.
- Conflict choices: keep the local copy (rebased onto the cloud revision) or use the cloud copy. Both are explicit.
- Transient failures stay queued with exponential backoff. Authorisation expiry stops retrying and asks for sign-in.
- Snapshot sync is limited to the Class Teacher. Simultaneous multi-teacher editing is **not implemented**.
- Background Sync may only nudge open clients. It never holds credentials.

## 17. Gender analysis

- The learner UI offers only **boy** and **girl**. New learners require one of them. Existing records with no value stay `unspecified` until the teacher corrects them, and are shown as **Needs correction**. There is no third gender category.
- Gender is never inferred from a name.
- Import maps only an explicitly labelled gender column: `male`/`M` to boy, `female`/`F` to girl, and existing boy/girl values unchanged. Blank, unknown or conflicting values stay unspecified and are reported for correction.
- The boys-versus-girls comparison excludes unspecified learners. Whole-class analytics still include them.
- Every comparison shows group sample sizes. A difference is shown only when each group has at least 3 complete results.
- Only complete results are used for averages, support indicators and trends. Missing marks are never treated as zero.
- Differences are descriptive. MaSBA makes no causal claim and no individual ability judgement.
- Pass marks, grades or ability labels are never derived from gender.

## 18. Performance thresholds and at-risk indicators

- Strength, support, target and decline thresholds are teacher-configurable.
- A subject is a strength at or above the strength threshold, support at or below the support threshold, and developing in between.
- At-risk indicators are rule-based and must show their exact evidence: low overall average, multiple low subjects, missing marks or decline across terms.
- Indicators are not diagnoses of any learning difficulty.
- A teacher can acknowledge, dismiss or mark an indicator for follow-up with a note.

## 19. Interventions

- An intervention records learner or group, subject, topic, difficulty, suggested action, actual action, dates and notes.
- An intervention can only be marked **improved** when a later performance value and written evidence are recorded.
- Improvement is never claimed from attendance or effort alone.
- Pending, overdue, completed and continued-support states are visible.

## 20. Assessment quality

- Component-level analysis is shown only where component marks exist.
- Question-level analysis is explicitly unavailable because individual question marks are not captured.
- Below-threshold and target percentages are shown only against configured thresholds.
- An assessment is flagged unusually difficult only with enough complete results and an average below the support threshold.

## Phase 3 collaboration and preservation rules

- A mark cell draft is persisted before it is parsed. Incomplete and invalid raw text survives refresh, tab close, restart and subject switches. A draft is not a saved mark.
- Blank remains distinct from zero. A blank draft is restored as blank text.
- Shared classes use single-record operations. An operation is applied once by operation ID. A stale base value produces a visible conflict instead of an overwrite.
- Writes from a revoked teacher are rejected on the server, including operations queued while offline. Rejected work stays in the local outbox for review.
- Subject submission follows Draft to Reviewed to Submitted to Finalized. Only complete subject results can be submitted. Finalized results block writes until an authorised, audited reopen.
- Overall positions remain unavailable until every required subject is complete. Subject rankings remain available independently.
- Local learner records are encrypted at rest. Losing the recovery passphrase loses local records; recovery comes only from an authorised cloud or Drive backup. BloomCore cannot recover it.

## Phase 11 additions

- A new subject is created only by the Class Teacher of that class. A subject teacher with edit permission is refused by the backend.
- A subject name must be unique within its class, compared case-insensitively.
- A subject needs a valid scheme: exactly one examination component and a positive maximum for every component and for the examination scale.
- Adding a subject never seeds marks. Every existing learner has blank marks until the teacher enters them; blank is never zero.
- Adding a required subject with missing marks makes the overall result incomplete or provisional. It never silently changes a previous final position.
- Learner list sorting and filtering are display-only. They never rewrite learner order, gender or identity.
