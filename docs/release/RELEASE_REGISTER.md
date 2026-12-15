# Release register

**Date:** 14 December 2026
**Statuses:** VERIFIED · IMPLEMENTED BUT NOT VERIFIED · BLOCKED · OWNER ACTION REQUIRED · DEFERRED · NOT IMPLEMENTED

| #   | Gate                                                          | Status                                                                                                                    | Evidence / blocker                                                                                        |
| --- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 1   | No unresolved critical/high data-integrity or security defect | **VERIFIED locally**                                                                                                      | Findings register: all critical/high code findings fixed; live-only gaps tracked separately               |
| 2   | Local-first marks persistence and recovery                    | **VERIFIED**                                                                                                              | 137 tests, raw-draft E2E, offline restart, failure-path store tests                                       |
| 3   | Collaboration permissions and conflicts                       | **VERIFIED locally**                                                                                                      | `convex/collab.test.ts` 8 cases, frontend outbox tests                                                    |
| 4   | Authenticated collaboration performance                       | **BLOCKED**                                                                                                               | No JSON function endpoint or short-lived synthetic token. Static frontend baseline measured at 1/5/10 VUs |
| 5   | Google Drive backup and recovery                              | **VERIFIED live** for connect/upload/list/download/restore. **OWNER ACTION REQUIRED** for reload/expiry/revocation retest |
| 6   | Authenticated security testing                                | **BLOCKED**                                                                                                               | Staging not published; second authenticated account missing. Passive ZAP baseline VERIFIED                |
| 7   | Staging release checks                                        | **OWNER ACTION REQUIRED**                                                                                                 | Candidate built and verified locally; publication needs explicit approval                                 |
| 8   | Real phone acceptance                                         | **OWNER ACTION REQUIRED**                                                                                                 | Guide ready in `docs/DEVICE_QA.md`                                                                        |
| 9   | Teacher acceptance                                            | **OWNER ACTION REQUIRED**                                                                                                 | Journey ready in `docs/release/TEACHER_ACCEPTANCE.md`                                                     |
| 10  | Production configuration and rollback documented              | **VERIFIED as documentation**                                                                                             | `docs/release/PRODUCTION_DEPLOYMENT_PLAN.md`; nothing deployed                                            |
| 11  | Independent penetration-test deferral handled                 | **DEFERRED**                                                                                                              | Owner risk acceptance, review 12 June 2027. Not verified                                                  |

## Decision rule

Any unmet mandatory gate means **NO-GO** for production learner records. See `docs/release/PHASE_7_REPORT.md`.

## Phase 8 update - 15 December 2026

| #   | Gate                                    | Status                                                                                | Evidence                                                                               |
| --- | --------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 3   | Collaboration permissions and conflicts | **VERIFIED locally**; live two-account membership VERIFIED                            | Backend tests plus live invite acceptance and subject assignment                       |
| 4   | Authenticated collaboration performance | **BLOCKED**                                                                           | No supported authenticated JSON endpoint or short-lived token; static k6 baseline only |
| 5   | Google Drive backup and recovery        | **VERIFIED live** for the round trip; **OWNER ACTION REQUIRED** for expiry/revocation | Phase 4 live test                                                                      |
| 6   | Authenticated security testing          | **BLOCKED**                                                                           | Staging not published; no authenticated ZAP session                                    |
| 7   | Staging release checks                  | **READY FOR APPROVAL**                                                                | `docs/release/STAGING_PUBLICATION_CHECKLIST.md`, `docs/release/PHASE_8_REPORT.md`      |
| 8   | Real phone acceptance                   | **OWNER ACTION REQUIRED**                                                             | After staging publication                                                              |
| 9   | Teacher acceptance                      | **OWNER ACTION REQUIRED**                                                             | Journey prepared                                                                       |
| 11  | Independent penetration-test deferral   | **DEFERRED**                                                                          | Review 12 June 2027                                                                    |

New capability: notification bell and class teacher chat are implemented and covered by backend and browser tests.

## Phase 9 update - 15 December 2026

| #   | Gate                                    | Status                                                                | Evidence                                                            |
| --- | --------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 3   | Collaboration permissions and conflicts | **VERIFIED locally**; live membership/invite/assignment VERIFIED LIVE | Mark-level live scenarios still owner-assisted                      |
| 4   | Authenticated collaboration performance | **BLOCKED**                                                           | No supported authenticated JSON endpoint or short-lived token       |
| 6   | Authenticated security testing          | **BLOCKED**                                                           | Staging not published                                               |
| 7   | Staging release checks                  | **READY FOR APPROVAL**                                                | Dedicated `Delkay-byte/MaSBA-staging` repository does not exist yet |
| 8   | Real phone acceptance                   | **OWNER ACTION REQUIRED**                                             | After publication                                                   |
| 9   | Teacher acceptance                      | **OWNER ACTION REQUIRED**                                             | Journey prepared                                                    |
| 11  | Independent penetration-test deferral   | **DEFERRED**                                                          | 12 June 2027                                                        |

Sidebar, logo and attribution changes are implemented and browser-tested. Notifications and teacher chat are implemented.

## Class Teacher model - 15 December 2026

| Gate                                          | Status                             | Evidence                                                   |
| --------------------------------------------- | ---------------------------------- | ---------------------------------------------------------- |
| Class Teacher is the sole administration role | **VERIFIED LOCALLY**               | `convex/lib/authz.ts`, membership-derived authority        |
| Handover changes authority atomically         | **VERIFIED LOCALLY**               | `convex/collab.test.ts` (14 cases)                         |
| Handover UI                                   | **IMPLEMENTED, NOT VERIFIED LIVE** | `src/components/HandoverPanel.tsx`                         |
| Development schema migration                  | **VERIFIED**                       | 3 memberships, 1 invitation, 0 ambiguous, 0 missing        |
| Production migration                          | **NOT PERFORMED**                  | Not authorised                                             |
| `ownerUserId` creator metadata rename         | **NOT IMPLEMENTED**                | Documented in `docs/release/CLASS_TEACHER_MODEL_REPORT.md` |
| Account-loss recovery                         | **NOT IMPLEMENTED**                | Owner decision required                                    |

## Phase 10 update - 15 December 2026

| Gate                                 | Status                    | Evidence                                                       |
| ------------------------------------ | ------------------------- | -------------------------------------------------------------- |
| Staging repository and deployment    | **VERIFIED LIVE**         | `Delkay-byte/MaSBA-staging`, public deployment-only repository |
| Staging URL                          | **VERIFIED LIVE**         | https://delkay-byte.github.io/MaSBA-staging/                   |
| Staging source commit                | **VERIFIED**              | `f0386fc`, recorded in the staging `DEPLOYMENT.md`             |
| Pages workflow run                   | **VERIFIED**              | Run `49467815355`, conclusion success                          |
| Google sign-in on staging            | **OWNER ACTION REQUIRED** | Button and origin verified                                     |
| Two-account collaboration on staging | **OWNER ACTION REQUIRED** | Both identities exist; simultaneous session sequence pending   |
| Authenticated DAST                   | **BLOCKED**               | Needs an authenticated session                                 |
| Phone acceptance                     | **OWNER ACTION REQUIRED** | PWA published                                                  |
| Independent penetration test         | **DEFERRED**              | 12 June 2027                                                   |

## Phase 11 update - 15 December 2026

| Gate                                        | Status                           | Evidence                                                                                                                 |
| ------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Owner data preservation                     | **VERIFIED from source**         | `docs/release/OWNER_DATA_PROTECTION.md`; no storage cleared, no schema or vault change                                   |
| Google sign-in "Failed to fetch" root cause | **VERIFIED locally**             | Live staging CSP `connect-src` omitted the Convex host in the deployed bundle; CSP is now derived from `VITE_CONVEX_URL` |
| Google sign-in on live staging              | **OWNER ACTION REQUIRED**        | Needs the corrected staging build published and the owner's Google profile                                               |
| Tutorial cross-route navigation             | **VERIFIED**                     | Playwright desktop and mobile at 1440, 390 and 360 px; full guide followed end to end                                    |
| Notification panel clipping                 | **VERIFIED locally**             | Placement unit-tested at 320/360/390/430/768/820/1280/1440; DOM tests for Escape, outside click, long lists              |
| PWA install prompt                          | **IMPLEMENTED**                  | `beforeinstallprompt` captured, Install / Not now, platform guidance; unit and browser tests                             |
| Learner sorting and gender filter           | **VERIFIED**                     | A–Z, Z–A, roster order; All/Boys/Girls/Need gender; no third gender option                                               |
| Mobile All Sections menu                    | **VERIFIED**                     | Every authorised route listed and opened in browser tests                                                                |
| Add Subject after import                    | **VERIFIED**                     | Existing learners and marks preserved; new subject blank; duplicate and authority tests                                  |
| Intelligence calculations                   | **VERIFIED with synthetic data** | `docs/release/INTELLIGENCE_VALIDATION.md`; 12 defects corrected                                                          |
| Staging publication of the correction       | **VERIFIED LIVE**                | Source `858504b`, deployment `0e9d1c7`, run `49562211731`; live CSP, manifest, scope and backend host checked            |
| Google sign-in on the updated staging       | **OWNER ACTION REQUIRED**        | Not claimed fixed without an authenticated sign-in                                                                       |
