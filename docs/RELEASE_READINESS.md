# Release Readiness

**Date:** 14 December 2026
**Repository:** local `main`, no remote configured. Nothing pushed, merged or deployed publicly.
**Decision:** **Not production-ready.** Development backend is live. Several release gates are open.

Statuses used: VERIFIED, IMPLEMENTED BUT NOT VERIFIED, BLOCKED, OWNER ACTION REQUIRED, NOT IMPLEMENTED.

## 1. Repository state

- Branch: `main`; HEAD before Phase 3: `4e52c7807675af3da27f47d467f2fed838c4e8c8`.
- Phase 3 changes are uncommitted until the final local commit recorded in the final report.
- No push, merge, billing activation, permission change or frontend deployment.

## 2. Development Convex and Google

| Item                                 | Status                    | Evidence / blocker                                                                                                                                            |
| ------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Development deployment               | **VERIFIED**              | `npx convex dev --once --env-file .env` succeeded against `dev/saviour-amegayie`, host `fast-meerkat-264.convex.cloud`. Schema, indexes and functions pushed. |
| Deployment-key scope                 | **VERIFIED**              | `CONVEX_DEPLOYMENT` prefix `dev`; deploy key starts `dev:`. No production command used.                                                                       |
| Backend env                          | **VERIFIED**              | `GOOGLE_CLIENT_ID` set on the development deployment only; value never printed.                                                                               |
| Live authentication enforcement      | **VERIFIED**              | Unauthenticated `users:bootstrap` and `collab:classesForMe` both returned `UNAUTHENTICATED`.                                                                  |
| Google identity / Drive live flow    | **OWNER ACTION REQUIRED** | Credential names confirmed; one owner consent gesture needed. Not claimed verified.                                                                           |
| Production Convex, billing, frontend | **BLOCKED**               | Explicit owner approval required.                                                                                                                             |

## 3. Collaboration and synchronisation

| Item                                   | Status                                | Evidence / blocker                                                                                                                                               |
| -------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Roles and invitations                  | **VERIFIED locally**                  | Backend tests cover owner, invited teacher, viewer and assignment enforcement.                                                                                   |
| Incremental per-record operations      | **VERIFIED locally**                  | `convex/collab.ts` with 7 `convex-test` cases: different subjects, same-mark conflict, replay, revocation, unauthenticated access, progress view, review/submit. |
| Optimistic concurrency and idempotency | **VERIFIED locally**                  | Base-value conflict check plus stable operation IDs.                                                                                                             |
| Revocation of stale offline writes     | **VERIFIED locally**                  | Revoked teacher operations rejected at apply time.                                                                                                               |
| Class-teacher consolidation view       | **VERIFIED locally**                  | `collab:classProgress` returns required subjects, teachers, completion and submission state.                                                                     |
| Shared editing through the frontend UI | **NOT IMPLEMENTED**                   | Backend API exists; the browser still pushes owner workspace snapshots. Live two-account trial not run.                                                          |
| Snapshot sync                          | **IMPLEMENTED BUT NOT VERIFIED live** | Owner-only by design; cannot erase another teacher's subject records.                                                                                            |

## 4. Data protection and zero-loss

| Item                            | Status                                | Evidence / blocker                                                                                                                                      |
| ------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Encryption at rest              | **VERIFIED locally**                  | AES-GCM-256; random master key wrapped by PBKDF2-SHA-256 key, 310,000 iterations, random salt and per-record nonce. `crypto.test.ts`, `drafts.test.ts`. |
| Versioned migration             | **VERIFIED locally**                  | Plaintext records re-encrypted on unlock; pending edits retained.                                                                                       |
| Passphrase recovery design      | **IMPLEMENTED BUT NOT VERIFIED live** | High-entropy passphrase UI at startup and in Settings; forgotten passphrase requires authorised backup restore.                                         |
| Raw mark drafts                 | **VERIFIED**                          | Exact raw value restored after refresh, subject switch and offline restart; invalid text retained with its error.                                       |
| Failure paths                   | **VERIFIED locally**                  | IndexedDB failure, quota failure, expired auth and conflict store tests.                                                                                |
| Offline operations              | **VERIFIED for exercised set**        | Add learner, analytics, gender analysis, roster CSV and full backup while offline.                                                                      |
| PWA install on physical devices | **BLOCKED**                           | Emulation only. See `docs/DEVICE_QA.md`.                                                                                                                |

## 5. Security and observability

| Item                         | Status                                   | Evidence / blocker                                                                                                                              |
| ---------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| SAST                         | **VERIFIED locally**                     | Semgrep 4 BloomCore rules, 104 files, 0 findings.                                                                                               |
| Dependency audit             | **VERIFIED**                             | `npm audit --audit-level=high` exit 0; 4 moderate dev-tooling advisories remain.                                                                |
| Secret scan                  | **IMPLEMENTED BUT NOT VERIFIED locally** | Custom tracked-file check found 0 credential values; local gitleaks binary unavailable. CI workflow pins the official binary.                   |
| ZAP passive baseline         | **VERIFIED**                             | 0 FAIL, 10 WARN, 58 PASS against the local dev frontend; report `docs/security/masba-zap-report.html`, scope `docs/security/DAST_SCOPE.md`.     |
| Authenticated active DAST    | **BLOCKED**                              | No approved staging target.                                                                                                                     |
| Independent penetration test | **BLOCKED**                              | Package prepared at `docs/security/PENETRATION_TEST_PACKAGE.md`; no independent tester.                                                         |
| Sentry                       | **IMPLEMENTED BUT NOT VERIFIED**         | Browser SDK ready with `sendDefaultPii: false`, release tag, PII scrubbing; no DSN, so no live event. Backend SDK impossible on managed Convex. |
| Prometheus/Grafana           | **OWNER ACTION REQUIRED**                | Managed Convex has no owner-controlled `/metrics`; exception and alternatives documented.                                                       |
| Printable PDF                | **IMPLEMENTED BUT NOT VERIFIED**         | Chromium A4 PDF generated from synthetic results; page layout and physical printer not inspected.                                               |

## 6. Automated results

| Command                        | Result                                                                |
| ------------------------------ | --------------------------------------------------------------------- |
| `npm run format:check`         | Passed                                                                |
| `npm run lint`                 | 0 errors, 9 warnings (4 generated files, 5 context-hook fast-refresh) |
| `npm run typecheck`            | Passed                                                                |
| `npm run typecheck:convex`     | Passed                                                                |
| `npm test`                     | 109 passed, 17 files                                                  |
| `npm run build`                | Passed; PWA service worker generated                                  |
| `npx playwright test`          | 35 passed, 5 skipped (desktop + mobile)                               |
| `npm audit --audit-level=high` | exit 0                                                                |
| Semgrep                        | 4 rules, 104 files, 0 findings                                        |
| ZAP passive baseline           | 0 FAIL, 10 WARN, 58 PASS                                              |

## 7. Release blockers

1. Google consent and live Drive backup verification (**OWNER ACTION REQUIRED**).
2. Live Sentry DSN and synthetic event verification (**OWNER ACTION REQUIRED**).
3. Authenticated DAST on an approved staging deployment (**BLOCKED**).
4. Independent penetration test (**BLOCKED**).
5. Physical device and browser matrix (**BLOCKED**).
6. Frontend wiring of incremental collaboration and a two-account live trial (**NOT IMPLEMENTED**).
7. Print layout inspection and physical printer check (**IMPLEMENTED BUT NOT VERIFIED**).
8. Owner decision on the managed-Convex observability exception (**OWNER ACTION REQUIRED**).
9. Production deployment approval (**BLOCKED**).

## 8. Residual risks

- Encryption does not protect data while MaSBA is unlocked, or from malware and browser extensions.
- A forgotten recovery passphrase makes local records unreadable.
- Snapshot sync remains owner-oriented; shared edits use a separate backend API that has not been driven by the browser.
- Provider-managed Convex has no owner-controlled metrics endpoint; no independently verifiable production monitoring exists.
- No legal certification is claimed. School usage approval was confirmed by the owner and is recorded as owner-confirmed, not a general compliance finding.

## 9. Publish steps — do not run without approval

1. Owner approves release and the observability exception.
2. Configure repository variables `VITE_GOOGLE_CLIENT_ID`, `VITE_CONVEX_URL` and, if approved, `VITE_SENTRY_DSN`.
3. Confirm CI passes with the pinned security gates.
4. Run the GitHub Pages workflow manually and approve the environment deployment.
5. Verify sign-in, sync, marks, results, offline reload and backup on the published URL with synthetic data.

## 10. Phase 4 status - 14 December 2026

**Decision: NOT PRODUCTION-READY.** Development backend is live. The project is ready for owner review of the remaining gates.

| #   | Question                                                             | Status                                                                                                                                                                                                                                                                                                                                                                           |
| --- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Has browser collaboration replaced snapshot synchronisation?         | **PARTIAL.** Marks and learner edits are planned as single-record operations and queued in an encrypted outbox. Snapshot push remains only for structural changes (classes, subjects, schemes, terms, new learners, finalizations), which the backend accepts from the owning teacher only. Settings and Marks Entry expose shared-class, submission, conflict and rejection UI. |
| 2   | Can two real authenticated teacher accounts work in the same class?  | **OWNER ACTION REQUIRED.** Backend behaviour is covered by `convex/collab.test.ts` (7 cases). No second Google account was signed in, so no live session is claimed.                                                                                                                                                                                                             |
| 3   | Do Google Drive upload/download/restore work with the owner account? | **OWNER ACTION REQUIRED.** Credentials are configured by name only. No live consent was performed.                                                                                                                                                                                                                                                                               |
| 4   | Do all offline autosave and recovery scenarios pass?                 | **VERIFIED for the exercised set.** 121 unit/backend tests and 6 zero-loss browser journeys. Raw drafts survive refresh, subject switch and offline restart; IndexedDB, quota, auth and cloud failures keep local data.                                                                                                                                                          |
| 5   | Are security warnings triaged?                                       | **VERIFIED.** Production-build ZAP: 0 FAIL, 1 WARN (Non-Storable Content, accepted). Dev-server warnings documented as development-only.                                                                                                                                                                                                                                         |
| 6   | Was Gitleaks actually run?                                           | **VERIFIED.** Version 8.30.1 official binary, SHA-256 checked, history and working tree clean.                                                                                                                                                                                                                                                                                   |
| 7   | Was authenticated DAST completed?                                    | **BLOCKED.** No staging target or authenticated test accounts.                                                                                                                                                                                                                                                                                                                   |
| 8   | Is Sentry operational?                                               | **IMPLEMENTED BUT NOT VERIFIED.** Browser SDK is ready and redacted but has no DSN. Backend reporting is a Convex Professional-plan dashboard integration.                                                                                                                                                                                                                       |
| 9   | Is the Convex observability exception approved?                      | **OWNER ACTION REQUIRED.** `docs/security/OBSERVABILITY.md` prepares it; it is not self-approved.                                                                                                                                                                                                                                                                                |
| 10  | Was PDF print output visually inspected?                             | **VERIFIED for browser PDF.** All four Results views were rendered from a 40-learner synthetic class and inspected page by page. Sticky-header misplacement, missing repeated headers and an empty trailing page were fixed. Physical printer output: **BLOCKED**.                                                                                                               |
| 11  | Which physical device tests remain?                                  | Windows Chrome and Firefox, Android Chrome, iPhone Safari, iPad Safari, physical PWA install and touch. **BLOCKED** (`docs/DEVICE_QA.md`).                                                                                                                                                                                                                                       |
| 12  | Does independent penetration testing remain outstanding?             | **BLOCKED.** Package prepared at `docs/security/PENETRATION_TEST_PACKAGE.md`; no independent tester has run it.                                                                                                                                                                                                                                                                  |
| 13  | Remaining risks and owner actions                                    | Google consent; Sentry DSN and Convex plan decision; staging approval for authenticated DAST; independent penetration test; physical devices; owner approval of the observability exception; a second Google account for live collaboration; production deployment approval.                                                                                                     |

### Phase 4 automated results

| Command                         | Result                                                               |
| ------------------------------- | -------------------------------------------------------------------- |
| `npm test`                      | **121 passed**, 19 files                                             |
| `npx playwright test`           | **36 passed, 6 skipped** (desktop + mobile projects)                 |
| `npm run typecheck`             | Passed                                                               |
| `npm run typecheck:convex`      | Passed                                                               |
| `npm run build`                 | Passed, PWA precache 19 entries                                      |
| `npm run format:check`          | Passed                                                               |
| `npm run lint`                  | **0 problems**                                                       |
| `npm audit --audit-level=high`  | exit 0; 3 moderate build-tool advisories (F-029)                     |
| Semgrep (BloomCore rules)       | 4 rules, 114 files, **0 findings**                                   |
| Gitleaks 8.30.1                 | History and working tree: **0 leaks**                                |
| ZAP baseline (production build) | **0 FAIL, 1 WARN, 67 PASS**                                          |
| Development Convex              | Schema, indexes and functions deployed to the development deployment |

### Skipped browser tests

Six skips are environment-dependent, not hidden failures: mobile project skips of desktop-only journeys (history, tablet-width check) and Chromium-only PDF generation, plus the mobile print journey. No failing assertion is suppressed.

### Phase 4 live Google Drive verification

The owner completed real Google consent. Verified live: connection, backup creation, upload, listing, download and restore of the downloaded backup into the workspace (a changed mark returned to its backed-up value). Three runtime defects were found and fixed: F-032 (IndexedDB schema), F-033 (diff crash on imported workspace), F-034 (own backup rejected on restore).

Still OWNER ACTION REQUIRED: Drive restore after token loss, token expiry and revoked-consent behaviour. Production deployment, billing and frontend publishing remain unapproved.

## 11. Phase 5 status - 14 December 2026

**Decision: NOT PRODUCTION-READY. Staging build is ready for a specific owner approval.**

| #   | Question                                                            | Status                                                                                                                                                                                                                                   |
| --- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Has browser collaboration replaced snapshot synchronisation?        | **PARTIAL.** Marks and learner edits use incremental operations. Structural changes still use the owner snapshot, now hardened so it cannot delete another teacher's subject, scheme, components or marks (F-035, with regression test). |
| 2   | Can two real authenticated teacher accounts work in the same class? | **OWNER ACTION REQUIRED.** Backend multi-account tests pass. A second Google account must sign in for the live UI test.                                                                                                                  |
| 3   | Do Drive upload/download/restore work with the owner account?       | **VERIFIED** for upload, list, download and restore of the downloaded backup. Restore after reload, expiry and revocation: **OWNER ACTION REQUIRED**; reconnect UX and token clearing are implemented and unit-tested (F-036).           |
| 4   | Do all offline autosave and recovery scenarios pass?                | **VERIFIED for the exercised set.** 132 unit/backend tests and 36 browser checks.                                                                                                                                                        |
| 5   | Are security warnings triaged?                                      | **VERIFIED.** Production-build ZAP: 0 FAIL, 1 WARN (Non-Storable Content), 67 PASS. The warning is accepted because offline caching belongs to the service worker.                                                                       |
| 6   | Was Gitleaks actually run?                                          | **VERIFIED.** Pinned 8.30.1 binary, checksum checked, history and tracked files clean.                                                                                                                                                   |
| 7   | Was authenticated DAST completed?                                   | **BLOCKED.** No published staging target and no test accounts with a live session.                                                                                                                                                       |
| 8   | Is Sentry operational?                                              | **OWNER-ACCEPTED EXCEPTION.** Not required for this release. Browser SDK stays optional and off without a DSN.                                                                                                                           |
| 9   | Is the Convex observability exception approved?                     | **APPROVED BY OWNER** on 14 December 2026 (`docs/security/OBSERVABILITY.md`).                                                                                                                                                            |
| 10  | Was PDF print output visually inspected?                            | **VERIFIED for browser PDF** across all four Results views. Physical printer: **BLOCKED**.                                                                                                                                               |
| 11  | Which physical device tests remain?                                 | Phone acceptance is **OWNER ACTION REQUIRED** (`docs/DEVICE_QA.md`). Windows Firefox, Android Chrome, iPhone and iPad Safari remain **BLOCKED**.                                                                                         |
| 12  | Does independent penetration testing remain outstanding?            | **DEFERRED BY OWNER to 12 June 2027.** Not verified.                                                                                                                                                                                     |
| 13  | Remaining risks and owner actions                                   | Approve staging publication; second Google account; phone acceptance; production deployment approval; optional Sentry DSN.                                                                                                               |

### Phase 5 automated results

| Command                                  | Result                                                    |
| ---------------------------------------- | --------------------------------------------------------- |
| `npm test`                               | **132 passed**, 22 files                                  |
| `npx playwright test`                    | **36 passed, 6 skipped**                                  |
| `npm run typecheck` / `typecheck:convex` | Passed                                                    |
| `npm run build`                          | Passed, PWA precache 19 entries                           |
| `npm run format:check` / `lint`          | Passed / 0 problems                                       |
| `npm audit --audit-level=high`           | exit 0; 3 moderate build-tool advisories accepted (F-029) |
| Semgrep (BloomCore rules)                | 4 rules, 119 files, 0 findings                            |
| Gitleaks 8.30.1                          | 0 leaks                                                   |
| ZAP baseline (production build)          | 0 FAIL, 1 WARN, 67 PASS                                   |
| Development Convex redeploy              | Functions ready with the Phase 5 backend changes          |

### Staging build verification

A staging build with `VITE_BASE_PATH=/MaSBA-staging/`, the development Convex URL and the public Google client ID was produced locally. Asset paths, relative manifest scope, service-worker precache and absence of `CONVEX_DEPLOY_KEY` and `NEON_API_KEY` in the bundle were verified. **Publication requires explicit owner approval** (`docs/deployment/STAGING_DEPLOYMENT.md`).

### Deferred and accepted items

- Independent penetration test: **DEFERRED BY OWNER**, review 12 June 2027 (formal risk acceptance in `SECURITY_FINDINGS.md`).
- Observability exception: **APPROVED BY OWNER**, 14 December 2026.
- Physical phone acceptance: **OWNER ACTION REQUIRED**.
- Production Convex deployment and frontend publication: **BLOCKED** pending separate approvals.

### ZAP correction (Phase 5)

The authoritative latest passive baseline on the production build is **0 FAIL, 7 WARN, 61 PASS**, not the earlier 1 WARN result. All seven warnings are triaged in `docs/security/DAST_SCOPE.md`: header-only checks that GitHub Pages cannot satisfy, informational caching/SPA notices, and COEP deliberately omitted for Google Identity. No warning was suppressed.

## 12. Phase 6 status - 14 December 2026

**Decision: NOT PRODUCTION-READY. Staging publication is the next owner approval.**

| #   | Question                                                                      | Status                                                                                                                                                                                                                                                               |
| --- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Is the redesigned frontend complete?                                          | **IMPLEMENTED.** Shared design-system refinements (tokens, spacing, focus, tables, marks focus, responsive, reduced motion), a Help page, tutorials, staging docs and the k6 suite. Page structure was not rebuilt.                                                  |
| 2   | Are all major pages visually verified?                                        | **VERIFIED for layout.** Screenshots at 1440 and 390 px for Overview, Marks, Results, Analytics, Settings and Help; no horizontal overflow at 1440, 1280, 820, 390 or 360 px across 11 routes. Pixel-level aesthetic review is subjective and was only spot-checked. |
| 3   | Does first-login onboarding work?                                             | **VERIFIED** in Chromium desktop and mobile projects. Welcome can be started, skipped or closed, and progress is per teacher.                                                                                                                                        |
| 4   | Can tutorials be reopened?                                                    | **VERIFIED.** Help lists all eight guides with Start, Continue and Review states plus reset.                                                                                                                                                                         |
| 5   | Are contextual tutorials available?                                           | **VERIFIED for the framework.** Eight guides target real controls with route changes, fallbacks, keyboard navigation and mobile placement.                                                                                                                           |
| 6   | Does marks-entry autosave remain reliable?                                    | **VERIFIED.** 137 unit/backend tests and 40 browser tests, including raw-draft recovery, offline restart and subject switching.                                                                                                                                      |
| 7   | Does k6 demonstrate acceptable performance?                                   | **PARTIAL.** Smoke against the production build: 1 VU, 5 s, 0% failures, p95 8.21 ms. Collaboration load scenarios are prepared but **NOT RUN**: no JSON function endpoint or short-lived synthetic token was available.                                             |
| 8   | Are concurrent collaboration operations correct?                              | **VERIFIED locally** with `convex-test`: parallel marks are retained, same-mark races never yield two silent successes, replay is idempotent, revocation rejects.                                                                                                    |
| 9   | Are test accounts ready?                                                      | **IMPLEMENTED as a strategy** (`docs/testing/TEST_ACCOUNTS.md`). Live Google test users: **OWNER ACTION REQUIRED**.                                                                                                                                                  |
| 10  | Is the staging build ready to publish?                                        | **VERIFIED locally, NOT PUBLISHED.** Base path, manifest scope, service worker, dev Convex host and absence of backend secrets were checked.                                                                                                                         |
| 11  | Can the owner install MaSBA on a phone immediately after staging publication? | **YES, after publication.** The phone acceptance guide is in `docs/DEVICE_QA.md`. Publication needs explicit approval.                                                                                                                                               |
| 12  | What remains before real learner records?                                     | Staging publication approval; phone acceptance; live second-account collaboration; Drive expiry/revocation retest; authenticated DAST; independent penetration test (deferred to 12 June 2027).                                                                      |

### Phase 6 automated results

| Command                                  | Result                                             |
| ---------------------------------------- | -------------------------------------------------- |
| `npm test`                               | **137 passed**, 23 files                           |
| `npx playwright test`                    | **40 passed, 8 skipped**                           |
| `npm run typecheck` / `typecheck:convex` | Passed                                             |
| `npm run build`                          | Passed, PWA precache 19 entries                    |
| `npm run format:check` / `lint`          | Passed / 0 problems                                |
| `npm audit --audit-level=high`           | exit 0 (3 moderate build-tool advisories accepted) |
| Semgrep (BloomCore rules)                | 4 rules, 129 files, 0 findings                     |
| Gitleaks 8.30.1                          | 0 leaks                                            |
| k6 2.4.0 smoke                           | 1 VU, 5 s, 0% failed, p95 8.21 ms                  |
| k6 collaboration suite                   | Prepared, **NOT RUN**                              |

### Defects found and fixed in Phase 6

- Welcome tutorial reopened after an import changed the teacher name. Progress now migrates to the new per-teacher record.
- The welcome dialog could block the page indefinitely. Escape and backdrop click now dismiss it.
- Responsive overflow coverage at all five required widths was added to the browser suite.

### Tutorials

Eight written guides are implemented with a reusable overlay: app tour, class creation, learners, marks entry, results, analytics, backup, collaboration. Progress is per teacher in local storage, never global. See `docs/user-guide/TUTORIALS.md`.

## 13. Phase 7 pointer - 14 December 2026

Phase 7 is a release-closure phase. The current decision, evidence and remaining gates are in:

- `docs/release/PHASE_7_BASELINE.md`
- `docs/release/RELEASE_REGISTER.md`
- `docs/release/OWNER_ACTIONS.md`
- `docs/release/PHASE_7_REPORT.md`

Decision: **NO-GO for production learner records.** Mandatory gates remain: staging publication approval, authenticated DAST, live two-account collaboration, Drive expiry/revocation retest, physical-phone acceptance, teacher acceptance and the deferred independent assessment.

## 14. Phase 8 pointer - 15 December 2026

Staging candidate: **READY FOR STAGING PUBLICATION APPROVAL**.
Production with real learner records: **NO-GO**.

Evidence: `docs/release/PHASE_8_REPORT.md`, `docs/release/RELEASE_REGISTER.md`, `docs/release/OWNER_ACTIONS.md`.

## 15. Staging destination correction (Phase 9)

GitHub Pages serves one site per repository, and a project site's URL comes from the repository name. The staging destination is therefore the dedicated repository **`Delkay-byte/MaSBA-staging`**, served at **`https://delkay-byte.github.io/MaSBA-staging/`** with base path `/MaSBA-staging/`. A sub-path inside the `MaSBA` repository would not produce that URL. As of Phase 9 the repository does not exist or is not accessible (`git ls-remote` returned "Repository not found"). No remote was added and nothing was pushed.

## 16. Phase 11 status - 15 December 2026

**Decision: READY FOR STAGING UPDATE AND OWNER RETEST. Production with real learner records remains NO-GO.**

Full report: `docs/release/STAGING_DEFECT_RESOLUTION_REPORT.md`.

| Question                                              | Status                                                                                                                                                                                                                           |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Is the owner's existing class and workbook protected? | **VERIFIED from source.** One encrypted IndexedDB workspace. Nothing in this phase cleared, migrated or re-imported it. Recovery procedure in `docs/release/OWNER_DATA_PROTECTION.md`. Live backup is **OWNER ACTION REQUIRED**. |
| Was the sign-in "Failed to fetch" cause found?        | **VERIFIED LOCALLY.** The live staging CSP `connect-src` omitted the Convex origin used by the deployed bundle. The CSP is now derived from `VITE_CONVEX_URL`. Live sign-in: **OWNER ACTION REQUIRED**.                          |
| Tutorial Next on mobile                               | **VERIFIED** at 1440, 390 and 360 px across route changes.                                                                                                                                                                       |
| Notification panel clipping                           | **VERIFIED LOCALLY** by placement tests at 320-1440 px and DOM tests.                                                                                                                                                            |
| PWA install prompt                                    | **IMPLEMENTED**, tested; phone installation **OWNER ACTION REQUIRED**.                                                                                                                                                           |
| Learner sorting and gender filtering                  | **VERIFIED**. No third gender option; unknown values are flagged for correction.                                                                                                                                                 |
| Mobile All Sections menu                              | **VERIFIED**. Every route listed and opened.                                                                                                                                                                                     |
| Add Subject after import                              | **VERIFIED**. Existing data preserved; duplicate and authority rules enforced.                                                                                                                                                   |
| Intelligence calculations                             | **VERIFIED with synthetic data**. Twelve defects corrected.                                                                                                                                                                      |
| Authenticated DAST                                    | **BLOCKED** until a signed-in staging session exists.                                                                                                                                                                            |
| Staging update publication                            | **OWNER ACTION REQUIRED**. Nothing published in this phase.                                                                                                                                                                      |
| Independent penetration test                          | **DEFERRED** to 12 June 2027.                                                                                                                                                                                                    |
| Production deployment                                 | **NOT APPROVED**.                                                                                                                                                                                                                |

Automated results: 198 unit/backend tests passed; 63 browser tests passed and 9 environment-dependent tests skipped; typecheck, Convex typecheck, lint and format passed; production build passed; `npm audit --audit-level=high` exit 0; Semgrep 0 findings; Gitleaks 0 leaks; ZAP passive baseline 0 FAIL, 7 WARN, 61 PASS.

## 17. Sync failure resolution - 15 December 2026

**Decision: FIX VERIFIED LOCALLY - READY FOR STAGING UPDATE APPROVAL. Production remains NO-GO.**

Report: `docs/release/CONVEX_SYNC_FAILURE_REPORT.md`. Protocol: `docs/architecture/SYNC_PROTOCOL.md`.

| Question                                                 | Status                                                                                                                                                                                               |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Why did `pullWorkspace` fail?                            | **VERIFIED LOCALLY.** The returned `marks` dynamic record exceeded Convex's 1024-field object limit. Reproduced with 1025 synthetic marks.                                                           |
| Did selecting the Cloud copy change local data?          | **VERIFIED from code.** It marked the conflict resolved and deleted that outbox operation, then the pull failed. The local workspace and revision were not replaced. Fixed: the pull now runs first. |
| Are the three pending changes preserved?                 | **OWNER ACTION REQUIRED** to inspect the owner device. The pull path no longer deletes any outbox row.                                                                                               |
| Is the owner's class and workbook intact?                | **OWNER ACTION REQUIRED** to confirm on the device. No storage, vault, outbox or service worker was cleared by this work.                                                                            |
| New pull protocol                                        | **IMPLEMENTED LOCALLY.** Bounded typed pages, one paginate per call, snapshot fingerprint, durable staging, manifest check, staged promotion, pending-operation preservation, no last-write-wins.    |
| Large-workspace regression                               | **VERIFIED.** 1025 marks across bounded pages, no duplicates, every object under 1024 fields; the legacy shape exceeds the limit.                                                                    |
| Interruption, restart, quota and stale-snapshot recovery | **VERIFIED LOCALLY** with fake IndexedDB. Real browser kill: IMPLEMENTED BUT NOT VERIFIED.                                                                                                           |
| Handover after pull                                      | **VERIFIED** in `convex-test`.                                                                                                                                                                       |
| Live development deployment                              | **BLOCKED.** Deploying the new functions to development was not authorised.                                                                                                                          |
| Staging publication                                      | **OWNER ACTION REQUIRED.**                                                                                                                                                                           |

## 18. Development backend sync verification - 15 December 2026

| Item                                                               | Status                                             |
| ------------------------------------------------------------------ | -------------------------------------------------- |
| Additive function deployment to `dev/saviour-amegayie`             | **VERIFIED**, no schema change, no reset           |
| `sync:pullWorkspacePage` live with a synthetic populated workspace | **VERIFIED**, 13 bounded pages, counts matched     |
| Private recovery export and restore                                | **IMPLEMENTED AND TESTED** with synthetic data     |
| Owner's actual outbox and resolved conflicts                       | **OWNER ACTION REQUIRED**                          |
| Owner's actual class and marks intact                              | **OWNER ACTION REQUIRED** (read-only confirmation) |
| Staging frontend update                                            | **NOT PUBLISHED**, waits for owner approval        |
| Production                                                         | **NO-GO**                                          |

## 19. Conflict comparison and safe resolution - 15 December 2026

Report: `docs/release/CONFLICT_RESOLUTION_REPORT.md`.

| Item                                                                                   | Status                                                                                            |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Owner's one unresolved conflict: record identity, local/cloud values, base             | **BLOCKED** — device-only IndexedDB data; legacy record stored no cloud copy, base or change list |
| Field-level comparison (Original / This device / Cloud) with confirmation gate         | **IMPLEMENTED**, verified locally with synthetic data                                             |
| Keep-local resolves only after server acknowledgement; failed push keeps conflict open | **VERIFIED LOCALLY** (regression test)                                                            |
| Stale local/cloud version checks before applying a choice                              | **VERIFIED LOCALLY**                                                                              |
| Pull no longer claims fully-synced while a conflict is unresolved                      | **VERIFIED LOCALLY**                                                                              |
| Previous resolved conflict record retained; Recovery Export unchanged in format        | **VERIFIED** from code and existing recovery tests                                                |
| Owner device inspection and resolution                                                 | **OWNER ACTION REQUIRED** after separately approved staging update                                |
| Staging publication / production                                                       | **NOT DONE / NO-GO**                                                                              |

## 20. Conflict-resolution staging publication - 15 December 2026

Report: `docs/release/CONFLICT_PUBLICATION_REPORT.md`. Source commit `06f8566`; staging deployment commit `1f18d0e`; Actions run `49647891894` success. Full unit suite 242/242 (pull-test timeout raised to 300s with justification; seeding cost, assertions unchanged). No backend deployment required. Owner conflict inspection/resolution remains **OWNER ACTION REQUIRED** on device. Production **NO-GO**.

## 21. Final sync closure candidate - 15 December 2026

Report: `docs/release/FINAL_SYNC_CLOSURE_REPORT.md`. Shared auth state, bounded collaboration batching (server 500 limit), same-value no-op ordering, structural-import queue suppression, disabled-until-loaded conflict choices, finalization context/consequences, and a redacted sync diagnostic. **Not published**; requires separate approval including the development Convex deploy for `convex/collab.ts`. Owner's 1,327 collaboration operations preserved untouched on device. Production **NO-GO**.

## 22. Final sync closure staging publication - 15 December 2026

Report: `docs/release/FINAL_SYNC_CLOSURE_PUBLICATION_REPORT.md`. Source `1d2c4e5`; dev Convex deployed to `dev/saviour-amegayie` and synthetic-verified live; staging deployment `b173ea8`, Actions `49663932029` success. Owner reauthentication, queue inspection and finalization decision remain **OWNER ACTION REQUIRED**. Production **NO-GO**.

## 23. Collaboration queue investigation - 15 December 2026

Report: `docs/release/COLLAB_QUEUE_INVESTIGATION_REPORT.md`. Root causes: server required Convex document class IDs while clients send workspace client IDs (whole-batch validation failure); no startup processing; retry stall after backoff; Refresh only reloaded classes. Fixes: client-ID class resolution with per-operation rejection, startup/reconnect/retry-scheduled processing, malformed-row parking, distinct Refresh classes vs Sync queued changes actions with preview/progress. Owner queue untouched; processing requires owner sign-in + explicit action after separate publication approval. Production **NO-GO**.

## 24. Collaboration queue staging publication - 16 December 2026

Report: `docs/release/COLLAB_QUEUE_PUBLICATION_REPORT.md`. Source `7196462`; dev Convex deployed to `dev/saviour-amegayie` and synthetic-verified with client-UUID class IDs; staging deployment `ad8bf05`, Actions `49684030826` success. Large backlogs stay paused until explicit owner sync. Message auth/ticks/layout fixes included. Production **NO-GO** (clean workspace, separate deployment when approved).

## 25. Cloud sync, teacher access and mobile marks entry - 16 December 2026

Report: `docs/release/CLOUD_SYNC_ACCESS_MOBILE_MARKS_REPORT.md`.

| Item                                                       | Status                    | Evidence / blocker                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Role-aware snapshot protection and single-record sync      | **VERIFIED locally**      | `syncEngine.test.ts` (+6), `collabOps.test.ts` (+2), `convex/masba.test.ts` stale-snapshot conflict test; backend guard unchanged.                                                                                                                                 |
| Cloud Sync UI separates snapshot and collaboration changes | **VERIFIED locally**      | Settings cards `collab-sync-summary` and `snapshot-sync-summary`; truthful status labels; `conflict-review.spec.ts` updated.                                                                                                                                       |
| Verified subject assignment and access gating              | **VERIFIED locally**      | `ClassesPage` member selector, `collab.assignTeacher`; `convex/subjects.ts` and `convex/lib/pull.ts` derive `assignedToMe` from `canEnterMarks`; `useClassAccess` gates editing.                                                                                   |
| Class Teacher display from membership records              | **VERIFIED locally**      | `HandoverPanel.test.tsx` (3), loading state, duplicate/missing reporting, no silent role rewrites.                                                                                                                                                                 |
| Mobile student entry, durable drafts and Save All          | **VERIFIED in emulation** | 6 mobile e2e tests; 10 domain tests; drafts in IndexedDB with stable keys, single-transaction outbox + marks commit, draft deletion only after both succeed.                                                                                                       |
| Automated gates                                            | **VERIFIED**              | format, lint, typecheck, typecheck:convex, build pass; 304 unit/backend tests; 90 browser tests passed, 24 skipped, 0 failed; audit exit 0 (4 moderate build-tool advisories); Semgrep 0 findings; heuristic secret scan 0 findings (gitleaks binary unavailable). |
| Backend deployment of this phase's Convex changes          | **OWNER ACTION REQUIRED** | `convex/collab.ts`, `convex/subjects.ts`, `convex/lib/pull.ts` verified with `convex-test` only; not deployed to the development deployment in this phase.                                                                                                         |
| Live two-Google-account flow and physical PWA on staging   | **OWNER ACTION REQUIRED** | Needs staging publication approval, two Google accounts and a physical phone.                                                                                                                                                                                      |
| Production                                                 | **NO-GO**                 | No push, merge, permission change, staging publication or deployment was performed.                                                                                                                                                                                |
