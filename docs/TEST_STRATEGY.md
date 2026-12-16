# Test Strategy and Results

## 1. Principles

- Test the rules that decide marks and positions first.
- Use synthetic learner data in every committed test.
- Test the real workbook locally without committing it.
- Do not call a feature tested because a page renders.
- Record what was not tested.

## 2. Layers and tooling

| Layer         | Tool                                              | Scope                                                                                                          |
| ------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Static        | TypeScript, ESLint, Prettier                      | Types, unsafe patterns, formatting                                                                             |
| Unit          | Vitest                                            | Assessment engine, ranking, validation, CSV safety, backup integrity, spreadsheet serialization                |
| Import        | Vitest + SheetJS                                  | Synthetic workbook parsing, duplicates, spelling suggestions, invalid marks, commit and master-learner mapping |
| Browser E2E   | Playwright (Chromium desktop + Pixel 5 emulation) | Import, marks editing, validation, keyboard navigation, paste, results, analytics, backup/restore              |
| Accessibility | axe-core via Playwright                           | Welcome and primary pages, WCAG 2 A/AA tags                                                                    |
| Responsive    | Playwright viewport checks                        | No horizontal page overflow on primary routes                                                                  |
| Dependency    | `npm audit`                                       | Known vulnerable packages                                                                                      |
| Secret scan   | gitleaks (CI, pinned binary)                      | Repository history and worktree                                                                                |
| Load          | k6 smoke script                                   | Prepared; not run because no deployed target exists                                                            |

## 3. Commands and verified results

Run on 14 December 2026 on Windows, Node 22.23.2.

| Command                         | Result                                                                                                                                                                        |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                      | **84 tests passed**, 12 files                                                                                                                                                 |
| `npm run typecheck`             | **Passed**, no errors                                                                                                                                                         |
| `npm run lint`                  | **0 errors**, 3 fast-refresh warnings in context/provider files                                                                                                               |
| `npm run format:check`          | **Passed**                                                                                                                                                                    |
| `npm run build`                 | **Passed**; static bundle with code-split import                                                                                                                              |
| `npm run e2e`                   | **24 passed, 4 skipped** (mobile repeats the accessibility scan, tablet overflow, roster-history and subject-scope checks, skipped because they run from the desktop project) |
| `npm audit --audit-level=high`  | **0 vulnerabilities** after remediation                                                                                                                                       |
| Local real-workbook parity test | **294 learner-subject comparisons, 0 mismatches** (file deleted after the run)                                                                                                |

## 4. Calculation coverage

Unit tests cover:

- workbook maxima and scheme derivation;
- validation: blank, zero, negative, over-maximum, non-finite, decimals, configured precision;
- workbook parity example (CA 35.6, scaled exam 45, total 80.6);
- maximum score 100;
- genuine zero versus blank;
- blank exam with CA present, and partial CA;
- shared subject positions `1,2,2,4`;
- final positions withheld while incomplete;
- a second scheme with different maxima (total 70);
- overall normalization across different subject maxima;
- overall final positions only when complete;
- **one subject never yields an overall average or position**;
- **a missing required subject marks the overall result incomplete while a provisional rank remains**;
- explicit custom weights;
- completion counts;
- competition ranking, multiple tie groups, floating-point ties, negative/zero scores, median.

## 5. Import coverage

Synthetic workbook tests cover:

- subject sheet detection, metadata, components and maxima;
- duplicate worksheet detection without discarding;
- possible spelling discrepancy flagged, never auto-merged;
- out-of-range mark flagged;
- teacher correction before commit;
- commit with stable learner IDs and marks;
- confirmed merge of a name variant into one master learner;
- refusal to commit with no selected sheets.

A separate action test covers subject scope (`assignedToMe`), the one-subject overall guard and the data-layer finalization guards. A seed test proves a new workspace has no classes, learners, subjects or marks.

The real workbook was additionally inspected and compared locally. Observed structure: 7 sheets, 49 learners each, one duplicate sheet, one spelling variant, missing terminal exam marks in four subjects and one English learner. No real learner data was committed.

## 6. Persistence coverage

- IndexedDB repository: exercised by browser E2E through autosave, reload-free navigation and backup restore.
- Save-status lifecycle: E2E checks the Saved badge after a mark commit.
- Convex workspace payload round-trip: structure, marks, settings and audit projection survive push → pull in `convex-test`.
- Backup: checksum verification, tamper rejection, unsupported schema rejection, restore with recovery snapshot (E2E).
- Conflict, retry, revoked authorization and live Google API failure paths: **not exercised automatically** because a live Google project is an owner dependency. They are implemented in `src/data/store.ts` and `src/data/google/`.

## 7. Browser journeys

Each journey runs on desktop Chromium and Pixel 5 emulation:

1. Import a synthetic workbook, edit a mark, verify save, review Results and Analytics, open Archives.
2. Reject an invalid mark and verify Tab navigation.
3. Paste a 2×2 block of marks.
4. Download the full backup and restore it through the review dialog.
5. Automated accessibility scan of welcome, overview, marks, results, analytics and settings (desktop only).
6. CSV export download.
7. Tablet-width overflow check (820×1180, desktop project).
8. Roster reuse in a new term: learners and subjects copied, marks absent; the old term is reopened from Archives and its marks return.
9. Check that no primary route causes horizontal page overflow on desktop and mobile.
10. A fresh workspace starts empty; no reference learners are seeded.
11. Subject scope: hiding a subject the teacher does not teach, showing it again under All subjects, and the one-subject overall-unavailable state.

## 8. Accessibility

- axe-core WCAG 2 A/AA scan passes on primary desktop pages after fixing unassociated form labels and keyboard access to scrollable tables.
- The design uses semantic landmarks, a skip link, labelled controls, visible focus styles, native buttons and table semantics.
- Manual screen-reader testing was **not** performed.
- Colour contrast was checked by axe, not by a vision specialist.

## 9. Responsive and visual QA

Reviewed at 1440×900 desktop and 390×844 mobile emulation.

- No horizontal page overflow on primary routes.
- Marks grid scrolls horizontally inside its container on mobile.
- Mobile bottom navigation provides Home, Marks, Results, All Sections and More. All Sections lists every page, and Settings still links to every section. (Phase 11 replaced the standalone Analytics item.)
- Fixed top bar and tables were adjusted to remove mobile overflow.
- No real learner data was used in screenshots. QA screenshots were written outside the repository.

Not tested: real iOS Safari, Android Firefox, tablet-specific breakpoints, print output on paper, browser zoom beyond default.

## 10. Security testing

Performed:

- dependency audit and remediation;
- secret hygiene review and gitleaks configuration;
- CSV formula-injection unit tests;
- backup tamper test;
- workspace referential validation;
- CSP inspection of the production HTML;
- scope review (`drive.file` only);
- token-storage review;
- input size and row caps.

Not performed:

- DAST, because there is no deployed target and no owner authorization;
- penetration testing;
- load/stress testing;
- Google OAuth abuse testing;
- malicious workbook fuzzing.

## 11. CI gates

`.github/workflows/ci.yml` runs formatting, lint, typecheck, unit tests, production build, dependency audit, pinned gitleaks and Playwright. A separate manual-dispatch workflow deploys to GitHub Pages only after environment approval.

## 12. Test data policy

- Committed fixtures are synthetic.
- The real workbook stays outside the repository and is read only by a temporary local test.
- Production data is never seeded into tests.
- Test artifacts (`test-results/`, `playwright-report/`, `coverage/`, `dist/`) are gitignored.

## 13. Phase 2 additions

| Area                                | Coverage                                                                                                                                             | Result     |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Convex authentication               | Unauthenticated mutation rejected; bootstrap creates one profile and settings row                                                                    | Passed     |
| Cross-user isolation                | Another user cannot read a class or its learners by ID                                                                                               | Passed     |
| Invitations and subject assignments | Accepted invitation is required; unassigned teacher cannot enter marks; owner assignment allows it                                                   | Passed     |
| Authoritative marks                 | Range validation, idempotent same-value save, stale revision conflict                                                                                | Passed     |
| Overall results                     | One subject never yields an average or position; finalization refused; two complete subjects produce final positions                                 | Passed     |
| Subject finalization                | Incomplete results refused; complete results finalized                                                                                               | Passed     |
| Gender analytics                    | Recorded gender only; unspecified excluded from two-group comparison with sample sizes                                                               | Passed     |
| Sync contract                       | Operation replay returns the original result; stale base revision rejected; pull returns the workspace; malformed and out-of-range payloads rejected | Passed     |
| Outbox                              | Queue, push once, replay, conflict and keep-local rebase, transient retry, auth expiry                                                               | Passed     |
| Advanced analytics                  | Gender, learner profile reasons, class subject analysis, trends from actual scores, at-risk evidence and acknowledgement, component quality          | Passed     |
| Device lock                         | PBKDF2 verifier, wrong PIN rejected, disable path                                                                                                    | Passed     |
| PWA                                 | Manifest link, active service worker, online reload, offline reload, offline mark entry and local save                                               | Passed     |
| Intelligence UI                     | Gender, learner profile and assessment quality views render from imported records                                                                    | Passed     |
| SAST                                | Semgrep 263 rules over 126 files                                                                                                                     | 0 findings |

Not covered: live Convex deployment, Google OIDC end-to-end, Drive backup against a real Google account, DAST, independent penetration testing, physical iOS/Android devices, k6 against a deployed host.

## Phase 3 test additions

| Layer      | New file / journey                     | Purpose                                                                                                                                                                        |
| ---------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Backend    | `convex/collab.test.ts` (7 tests)      | Two teachers editing different subjects, same-mark conflict, idempotency, revoked teacher rejection, unauthenticated rejection, shared class progress, review/submit workflow. |
| Crypto     | `src/offline/crypto.test.ts` (7 tests) | Weak passphrase rejection, AES-GCM round trip, fresh nonces, wrong passphrase, encryption at rest, plaintext migration, outbox encryption.                                     |
| Drafts     | `src/offline/drafts.test.ts` (4 tests) | Exact raw draft restoration, invalid value preservation, explicit clearing, encrypted drafts.                                                                                  |
| Store      | `src/data/store.test.ts` (5 tests)     | IndexedDB failure, quota failure, expired auth, conflict, pending recovery.                                                                                                    |
| Monitoring | `src/lib/sentry.test.ts` (2 tests)     | Disabled without DSN; PII-safe options and scrubbing.                                                                                                                          |
| Browser    | Four zero-loss Playwright journeys     | Ten marks across navigation, raw partial value after refresh, offline restart, subject switch.                                                                                 |
| Browser    | Offline operations journey             | Add learner, analytics, gender analysis, roster CSV and full backup while offline.                                                                                             |
| Browser    | Printable PDF journey                  | Chromium A4 PDF from synthetic results.                                                                                                                                        |

Automated results for this session are recorded in `docs/RELEASE_READINESS.md`. Backend collaboration is tested with synthetic identities only; no live two-account collaboration session has been performed.

## Phase 4 test additions

| Layer                           | New coverage                                         | Purpose                                                                                                                                                    |
| ------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend collaboration planning | `src/offline/collabOps.test.ts` (5 tests)            | Mark upserts preserve the base value; deleted marks become null; learner renames carry the base name; structural additions are not invented as operations. |
| Collaboration outbox            | `src/offline/collabEngine.test.ts` (7 tests)         | Acknowledgement, conflict retention, rebase after keep-local, server-value adoption, rejected work retained, auth expiry, replay.                          |
| Browser print                   | Large-class print journey for all four Results views | PDF generation and page inspection.                                                                                                                        |

No test claims a live multi-account session. That remains owner-action-required.

## Phase 4 live verification

- Google Drive round trip performed with the owner's real consent: upload, list, download and restore.
- Defects found live and fixed with regression tests: IndexedDB schema repair, workspace-diff tolerance, legacy-settings restore.
- Live tests are not reproducible in CI because they need the owner's Google account. CI keeps the synthetic coverage.

## Phase 5 test additions

| Layer                      | New coverage                               | Purpose                                                                                                                               |
| -------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Backend snapshot safety    | `convex/masba.test.ts` shared-subject case | An owner snapshot cannot delete another teacher's subject, scheme, components or marks.                                               |
| Google Drive authorisation | `src/cloud/driveBackup.test.ts` (5 tests)  | Expired token is cleared and becomes a reconnect request, successful upload keeps the token, retry after expiry, explicit disconnect. |
| Support diagnostics        | `src/lib/diagnostics.test.ts` (2 tests)    | Counts only; tokens redacted; messages capped.                                                                                        |
| Staging build              | Local `vite build --mode staging`          | Base path, manifest scope, service-worker precache and absence of backend secrets in the bundle.                                      |

Live tests that still need the owner: second authenticated teacher account, Drive restore after reload, token expiry and revocation, phone PWA acceptance.

## Phase 11 test additions

| Layer          | New coverage                                  | Purpose                                                                                                                                                                                      |
| -------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit           | `src/lib/csp.test.ts`                         | The CSP allows the exact Convex origin, uses no wildcard, stays strict elsewhere and ignores malformed or insecure URLs.                                                                     |
| Unit           | `src/cloud/cloudErrors.test.ts`               | Sign-in failures are classified (offline, CSP-blocked, backend unreachable, expired, cancelled, configuration) and never show only "Failed to fetch".                                        |
| Unit           | `src/components/notificationPosition.test.ts` | The notification panel stays inside the viewport at 320–1440 px, both bell edges, safe-area insets and both vertical placements.                                                             |
| Component      | `src/components/NotificationBell.test.tsx`    | Focus, Escape, outside click, empty state and a long list.                                                                                                                                   |
| Component      | `src/app/InstallPrompt.test.tsx`              | First eligible visit, Install accepted, Not now remembered, already installed, `appinstalled` and a dismissed native choice.                                                                 |
| Domain         | `src/domain/intelligenceValidation.test.ts`   | Independent arithmetic for 8 Intelligence calculations on a populated synthetic two-term dataset.                                                                                            |
| Domain         | `src/import/genderMapping.test.ts`            | Boy/girl mapping, unknown values left for correction, gender column detection and required gender on registration.                                                                           |
| Domain         | `src/domain/assessment.test.ts`               | Class summary uses complete results only.                                                                                                                                                    |
| Data           | `src/data/actions.test.ts`                    | Add-subject duplicate, scheme and preservation rules; blank marks; audit.                                                                                                                    |
| Backend        | `convex/masba.test.ts`                        | Subject creation by Class Teacher, duplicate refusal, invalid scale and refusal for a subject teacher.                                                                                       |
| Component      | `src/components/Modal.test.tsx`               | Typing keeps focus and value; initial focus prefers the body field; Escape uses the latest `onClose`.                                                                                        |
| Browser        | `tests/e2e/phase11.spec.ts`                   | Full cross-page tutorial at 1440/390/360, tutorial controls, All Sections routes, 8-width overflow sweep, Add Subject after import, dialog typing focus, install event, learner sort/filter. |
| Browser helper | `tests/e2e/phase11-shots.spec.ts`             | Regenerates synthetic-data mobile screenshots in `docs/release/screenshots-phase11/`.                                                                                                        |

Counts after Phase 11: 198 unit/backend tests in 31 files; 63 browser tests passed with 9 environment-dependent skips.

## Sync failure regression tests - 15 December 2026

| Layer    | New coverage                                 | Purpose                                                                                                                                                                                                                             |
| -------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend  | `convex/pull.test.ts` (6 tests)              | 1024-field boundary, 1025-mark workspace, legacy oversized shape, bounded unique pages, snapshot change, invalid cursor, invited teacher and post-handover Class Teacher.                                                           |
| Recovery | `src/offline/recoveryExport.test.ts` (3)     | Lossless workspace + outbox + resolved conflicts, tamper and schema rejection, idempotent restore.                                                                                                                                  |
| Protocol | `src/offline/pullProtocol.test.ts` (9 tests) | Page validation, full assembly, duplicate and incomplete rejection, merge protection for pending work, cloud deletion, newer cloud value, explicit cloud resolution.                                                                |
| Engine   | `src/offline/syncEnginePull.test.ts` (10)    | Mid-pull failure keeps 3 pending operations, resume after restart, quota failure during promotion, expired cursor, repeated page, stale snapshot, conflict retained, Use cloud copy success and failure, replay without duplicates. |

Counts: 226 unit/backend tests in 35 files. The large-workspace Convex case takes about a minute.

## Cloud sync, teacher access and mobile marks entry additions - 16 December 2026

| Layer          | New coverage                                                                                                               | Purpose                                                                                                                                                                                                                                                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine         | `src/offline/syncEngine.test.ts` (+6 role-aware tests)                                                                     | Subject Teacher snapshot parked without calling the server; server FORBIDDEN parked once and never retried; Class Teacher allowed and Viewer blocked; no automatic push after refresh or reconnect; parked snapshot released only by explicit permission recheck; single-record sync continues while a snapshot is blocked. |
| Planning       | `src/offline/collabOps.test.ts` (+2)                                                                                       | Subject Teacher first mark is queued as a single-record operation even with a structural edit; Class Teacher planning unchanged by default.                                                                                                                                                                                 |
| Domain         | `src/domain/studentEntry.test.ts` (10)                                                                                     | Blank stays null, zero is a real mark, two decimals and comma decimals, over-maximum/negative/non-numeric rejection, stable draft key, batch split into valid/invalid/unchanged, blank clears to null, unchanged drafts not queued, subject separation, provisional total.                                                  |
| Storage        | `src/offline/drafts.test.ts` (+2)                                                                                          | Stable class/term/subject/learner/component draft key; batch draft deletion leaves other drafts.                                                                                                                                                                                                                            |
| Sync protocol  | `src/offline/pullProtocol.test.ts` (+1)                                                                                    | `preserveLocalOnly` keeps device-only classes and refreshes cloud subject access flags.                                                                                                                                                                                                                                     |
| Backend        | `convex/masba.test.ts` (+1), `convex/collab.test.ts` (+2)                                                                  | Stale Class Teacher snapshot rejected after a newer collaboration change; `assignedToMe` true only while `canEnterMarks`; typed teacher label never grants access.                                                                                                                                                          |
| Component      | `src/components/HandoverPanel.test.tsx` (3)                                                                                | Loading state instead of `Not recorded`; Class Teacher name from membership records; duplicate or missing Class Teacher reported without inventing one.                                                                                                                                                                     |
| Browser        | `tests/e2e/mobile-marks.spec.ts` (6, mobile only)                                                                          | Student entry sheet without horizontal overflow; drafts survive close, navigation, refresh and offline reload; Save All commits valid learners and keeps invalid entries; blank versus zero; discard confirmation; Save and Next / Previous Student. Screenshots written to `docs/release/evidence/`.                       |
| Browser helper | `tests/e2e/masba.spec.ts`, `tests/e2e/phase11.spec.ts`, `tests/e2e/conflict-review.spec.ts` (updated locators/skips/state) | Grid-only journeys skip the phone project where the student list replaces the grid; Settings snapshot summary replaces the old pending-snapshot label.                                                                                                                                                                      |

Counts after this phase: 304 unit/backend tests in 44 files passed; 90 browser tests passed, 24 skipped (intentional desktop/mobile project splits), 0 failed. Full report: `docs/release/CLOUD_SYNC_ACCESS_MOBILE_MARKS_REPORT.md`.
