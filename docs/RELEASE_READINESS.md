# Release Readiness

**Date:** 14 December 2026
**Repository state:** local Git repository, branch `main`. Nothing pushed or deployed.
**Decision:** **Ready for owner review. Not yet ready for real learner data.**

The application is complete and tested locally. Real classroom use is blocked by Google Cloud setup, school data approval and an owner decision about the backend-authority conflict.

## 1. Final acceptance criteria

|   # | Criterion                                                       | Status                                  | Evidence                                                                                                      |
| --: | --------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
|   1 | Application launches correctly                                  | **VERIFIED**                            | Production build; Playwright journeys on desktop and mobile                                                   |
|   2 | Brand and monogram implemented                                  | **VERIFIED**                            | SVG monogram, wordmark in sidebar and welcome screen, favicon, app icon, manifest; visual QA                  |
|   3 | Approved palette and visual reference followed                  | **VERIFIED**                            | Graphite/navy/blue/silver tokens; dark dashboard; visual QA at 1440 and 390                                   |
|   4 | Google Drive connects correctly                                 | **BLOCKED**                             | Code implemented; no OAuth client ID or owner account. See F-006.                                             |
|   5 | Data saved and retrieved correctly                              | **VERIFIED (local) / BLOCKED (Google)** | IndexedDB autosave, reload and restore in E2E; live Drive not verified                                        |
|   6 | Supplied Excel workbook can be imported                         | **VERIFIED**                            | Real workbook parsed locally; 294 learner-subject parity comparisons, 0 mismatches; synthetic import E2E      |
|   7 | Learners mapped across subjects                                 | **VERIFIED**                            | Master learner IDs; explicit spelling decisions; unit tests                                                   |
|   8 | Assessment components configurable                              | **VERIFIED**                            | Scheme editor; unit tests with different maxima                                                               |
|   9 | Marks entered quickly through the grid                          | **VERIFIED**                            | Keyboard navigation, paste, subject tabs, E2E                                                                 |
|  10 | Marks validated and automatically saved                         | **VERIFIED (local)**                    | Over-maximum rejection, saved badge, autosave debounce                                                        |
|  11 | Continuous assessment totals correct                            | **VERIFIED**                            | Unit tests and workbook parity                                                                                |
|  12 | Examination marks scaled correctly                              | **VERIFIED**                            | Unit tests and workbook parity                                                                                |
|  13 | Final subject totals correct                                    | **VERIFIED**                            | Unit tests and workbook parity                                                                                |
|  14 | Individual subject positions correct                            | **VERIFIED**                            | Competition ranking tests and workbook parity                                                                 |
|  15 | Overall class positions correct                                 | **VERIFIED**                            | Equal weighting, normalization and tie tests; single-subject guard; requires two or more required subjects    |
|  16 | Tied positions handled correctly                                | **VERIFIED**                            | `1,2,2,4`, multiple tie groups, floating-point ties                                                           |
|  17 | Incomplete marks cannot silently generate final results         | **VERIFIED**                            | Final positions withheld; finalization gated; unit tests                                                      |
|  18 | Analytics dashboard uses actual records                         | **VERIFIED**                            | Derived from the workspace; E2E on imported synthetic data                                                    |
|  19 | Results summary convenient for report cards                     | **VERIFIED**                            | Learner results view, CSV, print stylesheet                                                                   |
|  20 | CSV exports work                                                | **VERIFIED**                            | Unit tests for escaping; E2E download of class results                                                        |
|  21 | Complete backups and restoration work                           | **VERIFIED**                            | Checksum tests; E2E download → review → restore                                                               |
|  22 | Historical terms remain retrievable                             | **VERIFIED**                            | E2E: reuse roster in a new term (marks cleared), reopen old term from Archives (marks return)                 |
|  23 | Security and data protection documented and tested              | **PARTIAL**                             | Profile, threat model, findings, data protection; dependency and secret hygiene. No DAST or penetration test. |
|  24 | All critical automated tests pass                               | **VERIFIED**                            | 58 unit tests; 18 Playwright checks passed, 4 intentionally skipped                                           |
|  25 | Desktop, tablet and mobile QA completed                         | **VERIFIED with limitation**            | Desktop and mobile visual QA; tablet (820) overflow check; no real-device matrix                              |
|  26 | No known broken buttons, links, controls or unfinished sections | **VERIFIED for exercised journeys**     | No known breakage. Exhaustive control-by-control audit not performed.                                         |
|  27 | GitHub Actions builds the deployable static app                 | **IMPLEMENTED BUT NOT VERIFIED**        | Workflows written; local build verified; workflows have not run on GitHub                                     |
|  28 | Owner setup tasks and release blockers identified               | **VERIFIED**                            | This document and F-005/F-006/F-015                                                                           |

Legend: **VERIFIED**, **IMPLEMENTED BUT NOT VERIFIED**, **BLOCKED**, **OWNER ACTION REQUIRED**, **NOT IMPLEMENTED**.

## 2. Product requirement verification

### 2.1 Empty and reusable class setup

**VERIFIED.**

- `createEmptyWorkspace` has no academic years, terms, classes, learners, subjects, marks or finalizations. Unit test: `src/data/seed.test.ts`.
- No workbook learner record is seeded in application code. The supplied workbook is read only by a temporary local parity test, which was deleted.
- Browser test: a fresh workspace shows **No class yet**, no marks grid, **No academic year yet** in Classes, and **No class selected** in Learners.
- Live browser verification: the synthetic demo data was cleared from IndexedDB and localStorage; MaSBA returned to the welcome screen and then to an empty Overview. The app is currently empty in the browser.
- The teacher creates years, terms, classes, subjects and learners, or explicitly imports her own workbook.

### 2.2 All-subject and single-subject teachers

**VERIFIED for teacher scope and overall-position safety. Multi-teacher sharing is NOT IMPLEMENTED by design.**

- Each subject has `assignedToMe` (teacher scope), `includeInOverall` (required for overall) and an optional source label.
- Classes → Manage subjects lets the teacher choose which subjects she handles, which count towards overall, and add her own subject.
- Marks Entry defaults to **My subjects** with an **All subjects** switch. Analytics has the same scope filter.
- A single-subject teacher can manage learners, enter marks, see totals, subject positions and subject analytics without setting up unrelated subjects.
- Overall positions need at least two required subjects. With one required subject, no overall average or position is produced and the UI says **Overall positions unavailable**.
- With two or more required subjects but missing results, positions are provisional and incomplete subjects are listed.
- Data-layer finalization refuses an overall finalization unless every required subject is complete.
- Combining teachers is supported only at the data level (per-subject results keyed by one learner ID plus a source label). MaSBA does not let several teachers share or edit one workspace. That needs an explicit sharing and authorisation design, which is not implemented.
- Evidence: assessment unit tests, action-guard tests, serialization round-trip, browser subject-scope journey, desktop and mobile QA.

## 3. Release blockers

| Blocker                                     | Status                           | Owner action                                                                                          |
| ------------------------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Google OAuth client and APIs not configured | **Owner action required**        | Follow `docs/setup/GOOGLE_CLOUD_SETUP.md`                                                             |
| Live Drive/Sheets integration not verified  | **Blocked by the above**         | Run the verification checklist with the teacher's account                                             |
| Backend-authority conflict not accepted     | **Owner decision**               | Accept the residual risk for a single-teacher tool, or approve a backend (changes hosting constraint) |
| School data approval not confirmed          | **Owner action required**        | Confirm with the school before real learner data                                                      |
| Deployment not approved                     | **Owner action required**        | Review, then approve the manual Pages workflow                                                        |
| CI workflows not executed on GitHub         | **Implemented but not verified** | Push to the repository only after owner approval, then run CI                                         |

## 4. What is not implemented

- A backend or server-side authority. Excluded by the hosting requirement.
- Remote error monitoring (Sentry). Optional at Tier 1; not approved.
- Prometheus/Grafana. Not applicable to a static host.
- Automated scheduled backups. The teacher downloads backups.
- Multi-teacher sharing or roles. **Not implemented.** Combining subject results is supported at the data level, but shared editing needs an explicit authentication and authorisation design.
- Automatic merging of another teacher's workspace or live records.
- Student/parent access. Not required.
- Automated legal retention or deletion. Owner/school policy required.
- App-level encryption of the IndexedDB cache.

## 5. Exact steps to publish

1. Owner reviews this repository and approves the release.
2. Create the GitHub repository (private recommended) and configure the remote.
3. Push `main` **only after approval**.
4. In the repository, add `VITE_GOOGLE_CLIENT_ID` as an Actions variable.
5. Enable Pages with **Source: GitHub Actions**.
6. Create the `github-pages` environment with the owner as required reviewer.
7. Confirm CI passes on the commit.
8. Run **Actions → Deploy MaSBA to GitHub Pages → Run workflow**.
9. Approve the environment deployment.
10. Verify the deployed URL: connect Google, import, enter a mark, confirm saved, open Results, download a backup.

Commands for step 3 (do not run without approval):

```bash
git remote add origin https://github.com/<owner>/<repository>.git
git push -u origin main
```

## 6. Residual risks

See `docs/security/SECURITY_FINDINGS.md` and `docs/security/THREAT_MODEL.md`. The main ones are the absence of a backend authority, unverified Google integration, plaintext device cache, main-thread workbook parsing and the lack of DAST/penetration testing.

## 7. Release decision

**Do not declare the product production-ready for real learner data yet.** It is production-_quality_ in implementation and local verification, but three things are outside engineering's power to verify here: the owner's Google configuration, the school's data approval, and the owner's acceptance of the architecture constraint. Once those are resolved and the deployed smoke test passes, the blocker set is cleared.
