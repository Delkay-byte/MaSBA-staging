# MaSBA Phase B — Final Integration, Security and Release-Readiness Gate Evidence Report

**Date:** 18 December 2026
**Worktree:** `C:/Users/SAVIOUR/.deepai-code/worktrees/MaSBA/report-sheet-phase-a`
**Branch:** `feature/official-report-sheet-phase-a`
**Baseline HEAD:** `23b7c9fa928ec8e8f8750001f2daa592f389021c` (`feat(phase-a): role dashboards, automatic shared classes, clean acceptance`)
**State:** Local, uncommitted integrated working tree. No commit, push, pull request, publication, deployment, staging or production access, migration execution, staging cleanup or real learner record change was performed.

## 1. Final status: **CONDITIONAL**

| Status          | Meaning                                                                                                                                                                          |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **GREEN**       | All required local gates pass, no unexplained findings or known release-blocking defects remain, and no unapproved decisions block release.                                      |
| **CONDITIONAL** | Local implementation, integration and verification evidence are complete and passing, but specified live-backend verification or owner policy/risk decisions remain outstanding. |
| **RED**         | A required gate fails, data safety cannot be demonstrated, or an unexplained security/functional defect blocks release.                                                          |

**Decision:** **CONDITIONAL — not GREEN and not RED.**

- All executable local gates pass: format, lint, TypeScript and Convex type-checks, 63 unit/backend test files (452 tests), production build and PWA generation, 104 desktop/mobile E2E tests, visual/responsive checks, axe accessibility scans, Semgrep (0 findings), Gitleaks (0 leaks), and `npm audit` (0 vulnerabilities).
- The result is **not GREEN** because:
  1. Live authenticated verification against a separate isolated Convex backend was not performed. Local E2E runs in local-only mode and backend tests use `convex-test`/gateway fixtures.
  2. The `glob` `14.0.9` override is outside `workbox-build@7.4.1`'s declared `^11.0.1` range and requires explicit owner acceptance.
  3. School approval policy for Head Teacher signature authorisation, and whether official report snapshots/PDFs require server-side recomputation/signing, remain owner decisions.
  4. Independent penetration testing remains deferred to 12 June 2027 per the existing Phase 5 decision and is unverified.
  5. The persistent-session and other uncommitted changes in the main worktree are unapproved and were deliberately not integrated.

## 2. Baseline, preservation and recovery evidence

| Item                                  | Evidence                                                                                                                                                                                                                                                 | Verification                                                                                                                                     |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Original Phase B archive              | `private/phase-b-preservation/phase-b-report-sheet-changes.tar.gz`                                                                                                                                                                                       | SHA-256 `7761136d2f4e617263dc93bdfacc9ab7f39edcb4fdbf0956be0578580180ef6a`; `sha256sum -c` OK; original worktree and archive remain recoverable. |
| Pre-integration working-tree snapshot | `private/phase-b-preservation/gate-2026-12-17/phase-b-working-changes-before.tar.gz`                                                                                                                                                                     | 80 files; SHA-256 `a4511ace6480e045dea6690ad823a44d9ee5d5c63c4fad862be27bba924dd55e`; `sha256sum -c` OK.                                         |
| Baseline branch/HEAD/status/diffstat  | `phase-b-branch.txt`, `phase-b-head.txt`, `phase-b-status-before.txt`, `phase-b-diffstat-before.txt`, `phase-b-files-before.list` in the gate evidence folder                                                                                            | Recorded before integration.                                                                                                                     |
| Original ZAP Phase 11 report          | `private/phase-b-preservation/gate-2026-12-17/masba-zap-phase11-report.html.orig` and `.sha256`                                                                                                                                                          | SHA-256 `feb03c09fa1978748bc799e2c682192f76df2046cc89489abdf24b8e44541fe3`; `sha256sum -c` OK.                                                   |
| Working method                        | Only additive/surgical edits in the Phase B worktree; no reset, clean, discard, stash-based overwrite or recreation. Final integrated state: 64 modified tracked files and 76 untracked files (including the two gate reports); HEAD remains `23b7c9fa`. | Original Phase B worktree (`worktrees/MaSBA/report-sheet`) and main worktree were not modified.                                                  |

## 3. Reconciliation with approved Phase A

### 3.1 Approved source identification

- Phase B base: `23b7c9fa928ec8e8f8750001f2daa592f389021c`.
- Approved Phase A fixes: `d902db4c` (`fix(phase-a): class setup wizard, admission numbers, safe importer, workbooks`) and `ae8fcedc` (`docs(release): record corrected Phase A evidence and staging publication`).
- Staging publication source: `staging/main` = `7ed7b38f853f233c93666f9c27100c96c2e39134`, built from `d902db4c` with site-only publication changes.
- `phase-a-fixes` worktree: clean at `ae8fcedc`; `phase-a-usability` worktree: clean at `c55d2686`.
- Main worktree contains uncommitted persistent-session, cloud-sync and mobile-marks changes. These are **not** an approved commit; the persistent-session report states **NOT READY** and the owner scope excludes them. They were **not** integrated, copied, reset or modified.

### 3.2 Integration scope and conflicts

74 unique Phase A paths (source, tests, documentation and evidence) were integrated in a controlled manner; Phase B functionality was retained. 12 files required manual conflict resolution:

| File                         | Conflict / resolution                                                                                                                                                            |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `convex/collab.ts`           | Phase A `admissionNumber`/`baseAdmissionNumber` operations, validation and registry sync vs Phase B learner audit and OWOP guards; merged and removed duplicate admission field. |
| `convex/learners.ts`         | Adopted Phase A admission-number library/registry sync; kept Phase B `changedFields` audit and admission number in the summary.                                                  |
| `convex/lib/workspace.ts`    | Merged `owopEnabled` and Phase A admission normalization/registry sync; removed duplicate `admissionNumber` interface/parse fields; kept class/learner deletion cleanup.         |
| `convex/schema.ts`           | Kept both admission indexes/tables (`admissionSequences`, `admissionNumbers`), class `owopEnabled`, audit fields and Phase B report tables.                                      |
| `convex/subjects.ts`         | Combined Phase A subject code/`includeInOverall` options with Phase B Basic 1–9 OWOP guards and Nursery/KG opt-in policy.                                                        |
| `src/domain/assessment.ts`   | Kept Phase B OWOP subject-counting helpers and Phase A shared decimal validation.                                                                                                |
| `src/domain/types.ts`        | Single `admissionNumber` field plus `owopEnabled`, report and audit types added by Phase B.                                                                                      |
| `src/domain/owop.ts`         | Combined Basic 1–9 exclusion, Nursery/KG opt-in, creation error, current-curriculum filter and historical normalization helpers.                                                 |
| `src/data/actions.ts`        | Combined Phase A admission validation/conflict/registry options API with Phase B OWOP creation/update/mark guards.                                                               |
| `src/offline/collabOps.ts`   | Kept Phase A admission change emission (`fieldsChanged`) and Phase B OWOP operation validation.                                                                                  |
| `src/pages/LearnersPage.tsx` | Adopted Phase A Add learner/Roster import wizard and generated/manual admission UI; re-applied Phase B OWOP-filtered `subjectsForCurrentCurriculum` in learner details.          |
| `src/import/excelImport.ts`  | Kept Phase A safe decimal parsing, summary-row handling and importer flow plus Phase B OWOP import guards.                                                                       |

### 3.3 Compatibility adjustments after integration

- `src/pages/RosterImportPage.tsx`: updated `addLearner` call to the Phase A options-object API with admission number.
- `src/import/rosterWorkbook.ts`: uses shared Phase A admission cleaning, format validation and school-wide conflict detection; removed the older length-only check.
- `src/import/sbaWorkbook.ts`: uses shared `hasAtMostDecimalPlaces`/`canonicalMarkValue` so decimal marks with binary floating-point noise are accepted while over-precision is rejected.
- `src/pages/SbaWorkbookPage.tsx`: commit-time OWOP Basic 1–9 rejection added alongside the existing server guard.
- `convex/owop.test.ts`: synthetic academic-year names made unique so the test respects the Phase A duplicate-year rule; migration assertions strengthened.
- `tests/e2e/report-sheet*.spec.ts`: adapted the pre-Phase A E2E helpers to the Phase A class/roster-first workflow (`createClassWithRoster` then reviewed marks import, “Summary first”).
- `playwright.config.ts`: preview server runs Vite directly (avoids orphaned Windows child processes) and supports `MASBA_E2E_PORT` for isolated parallel worktrees; the default remains port `48123`.

### 3.4 Compatibility verification

Verified through the full unit/backend suite and desktop/mobile E2E suite:

- **Official report sheet:** report preview matches the school form, deterministic A4 PDF, local issue/reopen/reissue, immutable v1/v2 records, offline report fields, signature upload/replacement.
- **SBA importer:** mapping, duplicate/ambiguous/unmatched/invalid handling, admission-number-before-name matching, decimals, operation idempotency, attribution.
- **Roster importer:** header detection, duplicate/existing admission handling, shared admission validation, conflict detection across classes.
- **Admission numbers:** optional, validated, unique per class, matched before exact name in SBA import; no roster-position fallback.
- **OWOP policy:** Basic 1–9 blocked for creation/current assessments/report; Nursery/KG opt-in controls inclusion; historical marks preserved; migration dry-run/apply/idempotency verified.
- **Role permissions:** Class Teacher, Subject Teacher and Viewer server-side rejections/reads and SBA assignment checks pass in `convex/reports.test.ts`; UI role matrix tests pass.

No Phase B functionality was discarded. Existing Phase B offline/reporting, recovery, OWOP, report PDF/signature and collaboration features remain present.

## 4. Semgrep remediation

- Baseline: **46 findings**, all rule `html.security.plaintext-http-link.plaintext-http-link`, in `docs/security/masba-zap-phase11-report.html`. They were the generated ZAP evidence anchors pointing to the isolated local scan target `http://host.docker.internal:4173/...`.
- Chosen smallest safe remediation: converted all 46 anchors in the tracked ZAP evidence report to non-link `<span class="plaintext-evidence-url" title="...">` elements, preserving the visible scan results and URL text without executable plaintext-HTTP anchors.
- Preserved evidence: unmodified original archived at `private/phase-b-preservation/gate-2026-12-17/masba-zap-phase11-report.html.orig` (SHA-256 `feb03c09fa1978748bc799e2c682192f76df2046cc89489abdf24b8e44541fe3`). Sanitised tracked file SHA-256: `1b943008d22a21f8c93dda5da0fdd38d645f6345859cac33e1e51e1a5168c3ea`.
- No Semgrep rule, suppression, CI exclude or scan scope was changed. The existing three other ZAP report exclusions were already in CI; the Phase 11 report remains in scope.
- Remediation documented in `docs/security/DAST_SCOPE.md` (“Phase 11 report SAST remediation”).
- Final scans:
  - Intended CI command (`semgrep scan` with `p/default`, `p/typescript`, `p/react`, `--error`, existing CI excludes): **0 findings, 0 errors** (326 targets, includes untracked Phase B/Phase A source files).
  - Additional all-files scan with `--no-git-ignore`: **0 findings, 0 errors** (`semgrep-final-all-files.json`, 328 targets).
  - E2E test directory scanned separately (Semgrep's default ignore excludes it): found one low-confidence test-only `detect-non-literal-regexp` warning in `tests/e2e/app.ts` for a synthetically constructed dialog regex; replaced with a string selector, rescanned **0 findings** (`semgrep-e2e-tests.json`, 11 targets).

## 5. npm moderate advisories

Baseline (`npm-audit-before.json`): 4 moderate, 0 high, 0 critical.

| Advisory            | Package / range              | Path / exposure                                                                                                                                                                                                                                                                    |
| ------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GHSA-3g3m-2fjr-6pw4 | `glob >=9.0.0 <13.0.7`       | Build-time PWA dependency chain `vite-plugin-pwa@2.0.0` → `workbox-build@7.4.1` → `glob@11.1.0` (prior lock) → `minimatch`; used by `workbox-build` `globSync` during service-worker precache manifest build. Not shipped to the browser and not in learner-data runtime requests. |
| GHSA-c6wh-w8c3-cv3g | `glob <=14.0.5`              | Same build-time chain.                                                                                                                                                                                                                                                             |
| GHSA-g3hv-75wg-m249 | `minimatch >=7.0.0 <11.0.1`  | Transitive via `glob` in the same build-time chain.                                                                                                                                                                                                                                |
| GHSA-c859-jr93-m5j4 | `minimatch >=7.4.0 <=11.0.7` | Transitive via `glob` in the same build-time chain.                                                                                                                                                                                                                                |

Fix assessment:

- `vite-plugin-pwa@2.0.0` is the installed major; `workbox-build@7.4.1` still declares `glob ^11.0.1`; no patched `glob`/`minimatch` exists within that declared range. `npm audit fix --force` proposes a semver-major downgrade to `vite-plugin-pwa@1.1.0`; this was rejected as an unreviewed major downgrade.
- Applied a reviewed, minimal npm override: `"overrides": { "glob": "14.0.9" }`. Lockfile changes resolve `glob@14.0.9`, `minimatch@11.0.15`, `brace-expansion@5.1.6`, `path-scurry@3.0.3`, `@isaacs/nonrecursive-glob-match@1.1.4`.
- Compatibility tested in an isolated temporary install first, then in the Phase B worktree: production build and PWA precache generation succeed (20 entries), full tests/E2E pass, and `npm audit --audit-level=high` reports **0 vulnerabilities** (`npm-audit-final.json`).
- **Remaining risk / owner decision:** the override is outside `workbox-build`'s declared semver range. It is a build-time-only dependency and the observed use is fixed-pattern `globSync`; nevertheless the owner must accept this override for release or choose another route (such as waiting for an upstream compatible release, or accepting a reviewed plugin downgrade). No blanket override for `minimatch` or other packages was added.

## 6. Security and data-protection review

### 6.1 Exact authorization model enforced

| Capability                                                 | Class Teacher             | Subject Teacher                                                                                                              | Viewer                                   | Server enforcement                                                                                                              |
| ---------------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| View report fields, signature versions, issued reports/PDF | Yes, for accessible class | Only with membership `view`, class scope                                                                                     | Only with membership `view`, class scope | `resolveClass` + `assertClassPermission(..., 'view')`; class/term/learner-scoped queries return not-found for out-of-scope IDs. |
| Save report fields                                         | Yes                       | No                                                                                                                           | No                                       | `requireClassTeacher` resolves class/membership and requires `class_teacher` role, then explicit validation.                    |
| Upload/replace Head Teacher signature                      | Yes                       | No                                                                                                                           | No                                       | `requireClassTeacher`; replacement requires active version and reason; PNG magic/IHDR/IEND/size/dimension checks.               |
| Issue / reissue report, store PDF                          | Yes                       | No                                                                                                                           | No                                       | `requireClassTeacher` / explicit `class_teacher` check in `storeIssuedReportPdf`.                                               |
| Enter marks / subject-scope writes                         | Yes (class scope)         | Only membership `enterMarks` **and** teaching assignment `canEnterMarks` for that subject                                    | No                                       | Existing `assertSubjectPermission`/mark guards; `assignedToMe` is display scope, not authorisation.                             |
| SBA import attribution                                     | Any subject in own class  | Only assigned subject with membership `enterMarks` and assignment `canEnterMarks`                                            | No                                       | `recordSbaImport` + `assertSubjectPermission(..., 'enterMarks')`; OWOP Basic 1–9 rejected before write.                         |
| Finalize results                                           | Yes                       | Subject finalize: membership `finalize` + assignment `canFinalize`; overall: class membership `finalize` per existing matrix | No                                       | Existing `ROLE_PERMISSION_MATRIX.md` rules remain unchanged; no new finalize authority was invented.                            |
| Local-only workspace reports                               | Available on that device  | n/a                                                                                                                          | n/a                                      | Local-only mode is single-device; not shared-class authorisation.                                                               |

### 6.2 Report, signature, import and recovery controls verified

- **Report-field saves and conflicts:** local value and outbox operation are written in one IndexedDB transaction before cloud calls; stable `operationId` idempotency; server rejects a missing or stale `baseUpdatedAt` with `CONFLICT`; outbox classifies `CONFLICT`/`VALIDATION`/`INTEGRITY`/`NOT_FOUND` as rejected (no blind retry), retries transient failures with exponential backoff and the same operation ID, isolates learners, and marks older operations synced only when a newer snapshot is acknowledged. Network failure never claims cloud success.
- **Issued report snapshots/PDFs:** `issueReport` requires the active signature version, validates snapshot JSON linkage to learner/term/template/badge/signature, validates exact A4 portrait PDF magic/page size/checksum, stores chunked immutable artifact with checksum/byte length, and writes audit. Reissue requires an existing report for the same learner/term and a non-empty reason, creates a new report ID/version and leaves prior records untouched. No update/delete mutation exists. Queries verify snapshot integrity; artifact retrieval verifies chunk agreement/completeness/checksum and class-scoped access.
- **Local recovery:** `issuedRecovery` verifies snapshot and artifact checksums before attaching; tampered data is rejected without overwriting local records; a redacted recovery placeholder can be replaced only through the explicit placeholder path.
- **Signature versions:** upload validates real PNG bytes and dimensions, increments version, deactivates prior active versions, requires replacement reason, audits `signature.upload`/`signature.replace`, and exposes uploader label from the `users` record. Local cloud merge reconciles a signature replaced on another device so only one version is active.
- **SBA attribution:** `recordSbaImport` audit includes authenticated uploader name/email/ID, prepared-by/on-behalf-of fields, counts and operation ID; duplicate operation returns the original acknowledgement; assigned-subject checks apply to server calls, not only UI. Client local audit records the authenticated teacher and workbook source.
- **OWOP:** Basic 1–9 OWOP creation, current-mark access, current-curriculum subjects and report inclusion are blocked/filtered while historical subjects/marks remain stored. Nursery/KG opt-in is explicit; migration is internal, default dry-run read-only, idempotent, audited and preserves marks.
- **Admission numbers:** shared validation/cleaning and conflict checks across learners, roster preview and SBA imports; deterministic operation IDs; no fuzzy matching or roster-position fallback.
- **Recovery export/restore:** version-2 manifest checksum and array validation; no credentials/tokens; PDF bytes excluded with guidance; embedded signature image bytes redacted from snapshots and redacted snapshots re-checksummed with `snapshotRedacted`; restore verifies snapshot checksums unconditionally, restores idempotently, does not overwrite newer/conflicting immutable records, and only replaces a redacted placeholder with verified cloud records. Signature images remain protected and are recovered through authorised cloud recovery.
- **Credentials/secrets:** no tokens, vault key, passphrase or OAuth secrets in local report stores, exports, logs or new source. Recovery export detection rejects credential-like tokens; Gitleaks found no leaks in history or changed/untracked source.

### 6.3 Adversarial tests added/verified

- `convex/reports.test.ts`: Class Teacher-only field/signature/issuance writes; Subject Teacher/Viewer rejection; missing base timestamp conflict; inactive signature rejection; wrong learner/term/template/badge snapshot linkage rejection; authoritative SBA assignment/attribution; PDF checksum/tamper/format checks; class-scope reads; idempotency.
- `src/offline/reportDb.test.ts`, `reportOutbox.test.ts`: offline-first persistence, retries with stable IDs, ordered concurrent edits, learner isolation, duplicate acknowledgement, stale conflict rejection, one-active signature reconciliation, redacted-placeholder-only replacement, immutable issued records.
- `src/reports/issuedRecovery.test.ts`, `src/offline/recoveryReporting.test.ts`: cross-device exact PDF recovery after empty local store, pagination/history, tamper rejection, idempotency, redacted placeholder replacement, signature redaction, no secrets in exports, restore conflict preservation.
- `src/import/sbaWorkbook.test.ts`, `rosterWorkbook.test.ts`: decimal precision acceptance/rejection, admission validation and conflict preview, ambiguous/duplicate/unmatched handling.
- `convex/owop.test.ts`: Basic 1–9 creation rejection, historical exclusion, migration dry-run/apply/idempotency/preservation, Nursery/KG opt-in.
- E2E: report sheet print layout, offline field persistence/restart, local issuance/reissue, OWOP exclusion, SBA ambiguous resolution/attribution, roster/import flows, responsive overflow checks and axe scans.

### 6.4 Findings, limitations and owner policy decisions

1. **Server does not independently recompute report content.** The authorised Class Teacher client renders the snapshot/PDF; Convex verifies linkage, metadata, checksums, PDF structure and immutability, but does not recompute marks/HTML/PDF from authoritative database values. A compromised or buggy Class Teacher client could submit a self-consistent incorrect report. **Owner decision required** on whether server-side report generation or independent recomputation/signing is required for official school records.
2. **Head Teacher signature authorisation is not cryptographically established.** The signature is an image; audit records uploader, version, time and replacement reason, but not personal Head Teacher approval. **School policy approval required** for signature use, delegation and who may authorise official report management/issuance. No second-human approval workflow is implemented; the role matrix explicitly lists such a workflow as a non-goal unless the owner decides otherwise.
3. **Local at-rest protection depends on vault state.** Report data in IndexedDB is AES-GCM sealed only while the vault key is available/unlocked; otherwise it is stored as JSON protected only by the browser profile/OS. Recovery exports are private JSON files containing confidential data (no raw signature/PDF bytes) and must be handled accordingly. **Owner decision required** on mandatory vault/device policy for real learner data.
4. **Live backend remains unverified.** All backend security evidence is `convex-test`/mock-gateway/formula-level plus local-only E2E; no live OIDC, deployed Convex leakage check, second-device cloud recovery or cross-user live test was run. See the companion live test plan.
5. **npm override acceptance** remains an owner decision (section 5).
6. **Independent penetration test** remains deferred to 12 June 2027 per existing Phase 5 decision; not verified.
7. **Unapproved main-worktree work excluded.** Persistent-session/cloud-sync/mobile-marks changes in the main worktree remain outside this integrated candidate and must not be merged without separate review and approval.

## 7. Verification results

All commands were run in the Phase B worktree with synthetic data only. Live backend verification is **not** claimed.

| Gate                              | Command                                                                                                              | Result                                                                                                                                                                                                     |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Formatting                        | `npm run format:check`                                                                                               | **PASS** (`All matched files use Prettier code style!`)                                                                                                                                                    |
| Lint                              | `npm run lint`                                                                                                       | **PASS**                                                                                                                                                                                                   |
| Frontend TypeScript               | `npm run typecheck`                                                                                                  | **PASS**                                                                                                                                                                                                   |
| Convex TypeScript                 | `npm run typecheck:convex`                                                                                           | **PASS**                                                                                                                                                                                                   |
| Unit/backend tests                | `npm test`                                                                                                           | **PASS** — 63 files, 452 tests                                                                                                                                                                             |
| Seed OWOP migration evidence      | `npx vitest run convex/owop.test.ts --reporter=verbose`                                                              | **PASS** — 3 tests (`owop-migration-evidence.txt`)                                                                                                                                                         |
| Production build + PWA            | `npm run build`                                                                                                      | **PASS** — Vite production build, PWA injectManifest, 20 precache entries (`build-final.txt`). Existing chunk-size warning is informational.                                                               |
| Dependency audit                  | `npm audit --audit-level=high`                                                                                       | **PASS — 0 vulnerabilities** (`npm-audit-final.json`)                                                                                                                                                      |
| Semgrep intended CI scan          | Exact CI flags (`p/default`, `p/typescript`, `p/react`, `--error`, CI excludes)                                      | **PASS — 0 findings, 0 errors** (`semgrep-final.json`/`semgrep-final-all-files.json`)                                                                                                                      |
| Semgrep E2E source scan           | Same rules with default semgrepignore bypass for `tests/e2e`                                                         | **PASS — 0 findings** after removing the non-literal test regex (`semgrep-e2e-tests.json`)                                                                                                                 |
| Gitleaks history                  | Pinned 8.30.1 (`gitleaks git . --config .gitleaks.toml --redact --verbose --exit-code 1`)                            | **PASS — 47 commits, ~23.89 MB, no leaks found** (`gitleaks-git.txt`/`.json`). Pinned Windows ZIP SHA-256 verified against official `checksums.txt` (`d29144de...`).                                       |
| Gitleaks changed/untracked source | `gitleaks dir` over all modified and untracked files with repo config                                                | **PASS — no leaks found** (final rerun includes evidence reports; see `gitleaks-worktree.txt`/`.json`).                                                                                                    |
| Desktop + mobile E2E              | `MASBA_E2E_PORT=48223 npm run e2e` (isolated port; default remains 48123)                                            | **PASS — 104 passed, 32 skipped, 0 failed** (136 total; 5.4 min).                                                                                                                                          |
| Visual/responsive QA              | Playwright captures at 1440, 768 and 390 px across dashboard, marks, learners, reports, SBA import and roster import | **PASS — 18 page/viewport checks, maximum horizontal overflow 0 px** (`visual-qa/visual-qa-report.json`).                                                                                                  |
| Accessibility QA                  | axe-core WCAG 2 A/AA on dashboard, reports, SBA import and roster import at desktop/tablet/mobile                    | **PASS — 12 scans, 0 violations** after fixing one serious `scrollable-region-focusable` issue found on the report preview scroll region at tablet/mobile (`role="region"`, `aria-label`, `tabIndex={0}`). |

### 7.1 E2E skip audit

All 32 skips are explicit, intentional project-specific conditions; every skipped test has a counterpart executed on the other project or an explicit single-project assertion. No genuine test was accidentally skipped.

| Count | Spec / project                                   | Reason                                                                                                                                                                                                                                                                                                                  |
| ----- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 6     | `mobile-marks.spec.ts` on desktop project        | Mobile-only student-entry/draft/Save All/blank-vs-zero/discard/navigation journeys; all 6 run and pass on the mobile project.                                                                                                                                                                                           |
| 17    | `masba.spec.ts` on mobile project                | Desktop spreadsheet grid, keyboard, paste, seeded accessibility scan, term-reuse history, subject-scope, tablet-only overflow, desktop offline shell, desktop draft/navigation/restart, Chromium PDF generation, desktop explicit-width captures and desktop sidebar journeys; their desktop counterparts run and pass. |
| 1     | `phase11.spec.ts:157` on mobile project          | Desktop spreadsheet journey for adding a subject after import; passes on desktop.                                                                                                                                                                                                                                       |
| 5     | `report-sheet-phase-b.spec.ts` on mobile project | Print overflow, SBA manual-resolution, curriculum configuration, offline restart and official issuance journeys explicitly scoped to desktop viewport; all pass on desktop.                                                                                                                                             |
| 3     | `report-sheet.spec.ts` on mobile project         | Official PDF/print and desktop completion/import journeys; all pass on desktop; the responsive overflow test runs and passes on both projects.                                                                                                                                                                          |

Conditional `test.skip` branches in `masba.spec.ts:417` (second subject exists) and `phase11-shots.spec.ts` (synthetic roster guard) were **not** triggered in the final run. The final run used a clean isolated port because another worktree was concurrently running E2E on port 48123; `playwright.config.ts` now invokes Vite directly to prevent orphaned Windows preview processes and accepts `MASBA_E2E_PORT`. The final run left the port free.

### 7.2 Visual and accessibility evidence

- Screenshots: `private/phase-b-preservation/gate-2026-12-17/visual-qa/*.png` (synthetic data only; dashboard, marks, learners, reports preview, SBA import and roster import at desktop 1440, tablet 768 and mobile 390).
- Inspection result: no horizontal page overflow; tables use contained sideways scrolling on mobile; report preview is contained in a keyboard-focusable scroll region; modals/dialogs remain within the viewport; dashboard, SBA preview and roster preview layouts are intact. The report preview scroll container intentionally scrolls vertically/horizontally on small viewports rather than clipping the A4 sheet.
- `visual-qa-report.json` records every page/viewport overflow value and axe result.

## 8. Data migration safety and synthetic OWOP evidence

- No migration was run against staging, production or any real record. `normalizeBasicOwop` is an `internalMutation` (not a public frontend action).
- Safety properties verified in `convex/owop.ts` and `convex/owop.test.ts`:
  - Dry run is the **default** (`args.dryRun !== false`); read-only and writes no audit rows.
  - Explicit `{ dryRun: false }` is required to apply.
  - Only `includeInOverall` on Basic 1–9 OWOP offerings is changed; marks, results, historical reports and other subjects are preserved.
  - Apply writes one audit row (`owop.migration.includeInOverall`, `changedFields: ['includeInOverall']`), and re-running returns zero changes/applied.
  - Basic 1–9 OWOP creation is rejected; Nursery/KG OWOP inclusion requires class opt-in.
- Synthetic before/after evidence from `owop-migration-evidence.txt`: KG opt-in class with OWOP + English + Maths and 5 OWOP component marks → class reclassified Basic 5 without rewriting stored subjects → `classProgress`/`overallResults` count drops from 3 to 2 subjects while OWOP marks remain 5 → omitting `dryRun` returns `dryRun: true`, `applicableOfferings` 1, `changes` `{ from: true, to: false }`, `applied: 0`, subject still `includeInOverall: true`, migration audits 0 → `{ dryRun: false }` returns `applied: 1`, subject `includeInOverall: false`, marks 5 preserved, one audit row → second apply returns `changes: 0`, `applied: 0`. All 3 OWOP policy tests pass.

## 9. Outstanding live tests and approvals

Detailed setup, identities, synthetic data, expected results and approval request are in the companion report:

`docs/release/PHASE_B_OWNER_DECISION_AND_LIVE_TEST_PLAN.md`.

Outstanding before release:

1. Owner approval and execution of the isolated live Convex backend test plan (report field offline sync; second-device issued report/PDF recovery; checksum/immutability; Class Teacher management; Subject Teacher/Viewer read-only and subject assignment; SBA attribution/auth; retry/conflict; OWOP Basic 1–9 + Nursery/KG; browser restart/cache-loss recovery).
2. Owner acceptance/remediation decision for the `glob@14.0.9` override.
3. School approval decision on Head Teacher signature authorisation/delegation and whether server-side report recomputation/signing is required.
4. Owner decision on local vault/device encryption policy.
5. Explicit separate approval for any commit, push, PR, publication, staging change, production deployment or migration. None of those actions is authorized or performed by this gate.

## 10. Evidence index

All paths below are under `private/phase-b-preservation/gate-2026-12-17/` unless noted:

- `phase-b-working-changes-before.tar.gz` + `.sha256`; `phase-b-*.txt`
- `masba-zap-phase11-report.html.orig` + `.sha256`
- `semgrep-zap-before.json`, `semgrep-zap-after.json`, `semgrep-final.json`, `semgrep-final-all-files.json`, `semgrep-e2e-tests.json`
- `npm-audit-before.json`, `npm-audit-final.json`, `npm-ls-deps.txt`
- `final-static-verification.txt`, `build-final.txt`, `e2e-output-final.txt`
- `gitleaks-git.txt`/`.json`, `gitleaks-worktree.txt`/`.json`
- `owop-migration-evidence.txt`
- `visual-qa/` (`visual-qa-report.json`, screenshots, preview log)

**Gate conclusion:** Phase B is locally integrated, tested and ready for the owner’s isolated live-integration test and policy decisions. Status is **CONDITIONAL**, not GREEN, until those items are completed and separately approved. The working tree is preserved; no publication or live integration has been performed.
