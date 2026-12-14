# Release Readiness

**Date:** 14 December 2026
**Repository:** local `main`, no remote configured. Nothing pushed or deployed.
**Decision:** **Ready for owner review. Not production-ready.**

The local product passes its automated checks. Production readiness is blocked by live Convex/Google configuration, security testing against a deployed staging target, physical-device QA, and owner decisions on billing and monitoring.

## 1. Final release gates

|   # | Gate                                                 | Status                                               | Evidence / blocker                                                                     |
| --: | ---------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------- |
|   1 | Convex backend operational                           | **BLOCKED**                                          | Code typechecks and 12 backend tests pass; no deployment exists.                       |
|   2 | Backend authorisation verified                       | **VERIFIED (local)** / live blocked                  | Cross-user, invitation and subject-assignment tests pass in `convex-test`.             |
|   3 | Data isolation tested                                | **VERIFIED (local)**                                 | Another user cannot read a class or learners by ID.                                    |
|   4 | Offline marks entry works                            | **VERIFIED**                                         | Playwright: offline reload, mark entry, local save.                                    |
|   5 | Offline restart and recovery works                   | **VERIFIED**                                         | Offline reload of the PWA; pending recovery unit tests.                                |
|   6 | Sync works without data loss                         | **VERIFIED (mock)** / live blocked                   | Idempotent replay, stale revision rejection, conflict rebase, retry.                   |
|   7 | Conflict resolution works                            | **VERIFIED (mock)**                                  | No silent last-write-wins; explicit keep-local/use-cloud.                              |
|   8 | PWA installation works on supported devices          | **IMPLEMENTED BUT NOT VERIFIED on physical devices** | Manifest, icons, service worker and offline shell verified in Chromium.                |
|   9 | Gender analysis accurate                             | **VERIFIED**                                         | Unit/backend tests; unspecified excluded from two-group comparison.                    |
|  10 | Strengths and weaknesses accurate                    | **VERIFIED**                                         | Threshold-based tests with reasons.                                                    |
|  11 | Intervention tracking works                          | **VERIFIED**                                         | Evidence requirement tested in frontend and backend.                                   |
|  12 | All critical automated tests pass                    | **VERIFIED**                                         | 84 unit/backend; 24 browser checks passed, 4 skipped.                                  |
|  13 | DAST completed and findings addressed                | **BLOCKED**                                          | No staging deployment; not performed.                                                  |
|  14 | Penetration testing completed or retained as blocker | **BLOCKED**                                          | Retained as a release blocker.                                                         |
|  15 | Real-device QA completed                             | **BLOCKED**                                          | No physical Windows/Android/iOS/iPad devices.                                          |
|  16 | Printing verified                                    | **IMPLEMENTED BUT NOT VERIFIED**                     | Print CSS exists; no PDF/physical printer test.                                        |
|  17 | Backups and restoration verified                     | **VERIFIED (local + Drive code)**                    | Local restore E2E; Drive backup code; live Drive blocked.                              |
|  18 | Documentation current                                | **VERIFIED**                                         | Updated Phase 2 docs.                                                                  |
|  19 | Owner decisions recorded                             | **PARTIAL**                                          | Convex approved; billing, Sentry, shared editing and deployment still owner decisions. |
|  20 | Release pipeline passes                              | **IMPLEMENTED BUT NOT VERIFIED**                     | Workflows prepared with SHA-pinned actions; never run on GitHub.                       |

## 2. Phase 2 requirement status

| Area                                                         | Status                                | Notes                                                                                       |
| ------------------------------------------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------------- |
| Governance and standards                                     | **VERIFIED**                          | Standards read at commit `5962809`; product AGENTS updated.                                 |
| Approved architecture direction                              | **VERIFIED (design)**                 | Convex authoritative, IndexedDB offline, PWA, Drive backup.                                 |
| Convex platform review, auth, cost, portability              | **VERIFIED (documented)**             | `CONVEX_SETUP.md`, `CONVEX_COST_MODEL.md`, `ARCHITECTURE.md`.                               |
| Complete Convex schema                                       | **VERIFIED (local)**                  | Requested entity families modelled, including memberships, interventions and sync metadata. |
| Server-side identity and resource authorisation              | **VERIFIED (local)**                  | Google OIDC config, membership and subject assignment checks.                               |
| Multi-teacher model without shared editing                   | **IMPLEMENTED BUT NOT VERIFIED live** | Invitations accepted explicitly; no simultaneous editing.                                   |
| PWA manifest, icons, service worker, update prompt           | **VERIFIED in Chromium**              | Real-device install blocked.                                                                |
| IndexedDB local database                                     | **VERIFIED**                          | Workspace, outbox, conflicts, lock verifier.                                                |
| Offline operations list                                      | **VERIFIED for the exercised set**    | See `OFFLINE_AND_SYNC.md`.                                                                  |
| Sync outbox, idempotency, retry, conflicts                   | **VERIFIED (mock)**                   | Live Convex blocked.                                                                        |
| Offline privacy: app lock, timeout, sign-out                 | **VERIFIED**                          | PIN verifier only; dev-only browser test.                                                   |
| Gender analytics                                             | **VERIFIED**                          | Sample sizes, no inference, no causal claims.                                               |
| Learner profiles, subject analysis, trends, at-risk, quality | **VERIFIED**                          | Domain tests and Intelligence UI journey.                                                   |
| Intervention register                                        | **VERIFIED**                          | Evidence rule enforced.                                                                     |
| Google Drive backup                                          | **IMPLEMENTED BUT NOT VERIFIED live** | Drive API JSON backup/restore; OAuth owner setup required.                                  |
| Security testing: SAST, SCA, types, secrets                  | **PARTIAL**                           | Semgrep 0, audit 0, typecheck pass. Gitleaks binary not available locally; CI prepared.     |
| DAST and API security testing                                | **BLOCKED**                           | No staging target.                                                                          |
| Independent penetration test                                 | **BLOCKED**                           | No independent tester engaged.                                                              |
| Real-device matrix                                           | **BLOCKED**                           | No physical devices.                                                                        |
| Automated tests for backend/offline/analytics                | **VERIFIED**                          | 84 unit/backend tests.                                                                      |
| Cost and infrastructure controls                             | **VERIFIED (estimate)**               | Free plan expected; no billing activated.                                                   |

## 3. Release blockers

| Blocker                      | Status                    | Owner action                                      |
| ---------------------------- | ------------------------- | ------------------------------------------------- |
| No Convex deployment         | **BLOCKED**               | Create/deploy and set `GOOGLE_CLIENT_ID`.         |
| No Google OAuth project      | **OWNER ACTION REQUIRED** | Configure the Web client and origins.             |
| No school data approval      | **OWNER ACTION REQUIRED** | Confirm with the school.                          |
| No deployment approval       | **OWNER ACTION REQUIRED** | Approve Pages deployment.                         |
| Sentry missing (Tier 2 gap)  | **OWNER ACTION REQUIRED** | Approve Sentry with a DSN or record an exception. |
| DAST not run                 | **BLOCKED**               | Approve staging and scope.                        |
| Penetration test not run     | **BLOCKED**               | Commission an independent test.                   |
| Physical-device QA not run   | **BLOCKED**               | Provide devices or a device service.              |
| Shared multi-teacher editing | **NOT IMPLEMENTED**       | Decide whether it is required.                    |
| Paid Convex plan             | **NOT ACTIVATED**         | Free plan expected sufficient.                    |

## 4. Verified test results

| Command                        | Result                            |
| ------------------------------ | --------------------------------- |
| `npm test`                     | 84 passed, 12 files               |
| `npm run e2e`                  | 24 passed, 4 skipped              |
| `npm run typecheck`            | Passed                            |
| `npm run typecheck:convex`     | Passed                            |
| `npm run build`                | Passed                            |
| `npm run format:check`         | Passed                            |
| `npm run lint`                 | 0 errors, 3 fast-refresh warnings |
| `npm audit --audit-level=high` | 0 vulnerabilities                 |
| Semgrep                        | 263 rules, 126 files, 0 findings  |
| Workbook parity                | 294 comparisons, 0 mismatches     |

## 5. Publish steps

Do not run until the owner approves.

1. Owner reviews this repository and approves release.
2. Create the GitHub repository and add the remote.
3. Push `main`.
4. Set repository variables `VITE_GOOGLE_CLIENT_ID` and `VITE_CONVEX_URL`.
5. Create the `github-pages` environment with the owner as required reviewer.
6. Enable Pages with **Source: GitHub Actions**.
7. Confirm CI passes.
8. Run **Deploy MaSBA to GitHub Pages** manually.
9. Approve the environment deployment.
10. Verify sign-in, sync, import, marks, results, intelligence, offline reload and backup on the deployed URL.

## 6. Residual risks

- The backend is authoritative in code, but no live deployment exists.
- Snapshot sync is owner-oriented; shared multi-teacher editing is not designed.
- IndexedDB is plaintext; the PIN lock is a verifier, not encryption.
- Sentry and owner-controlled metrics are missing.
- No independent security assessment has been completed.
- Real iOS/Android printing and PWA behaviour are unknown.
