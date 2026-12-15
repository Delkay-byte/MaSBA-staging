# Phase 8 report

**Date:** 15 December 2026
**Decision:** **READY FOR STAGING PUBLICATION APPROVAL** for the staging candidate.
**Production with real learner records:** still **NO-GO**.

## 1. Repository

| Item          | Value                                                |
| ------------- | ---------------------------------------------------- |
| Branch        | `main`                                               |
| HEAD at start | `d4adb2c` verified                                   |
| HEAD at end   | See `git log -1`; this report is in the final commit |
| Working tree  | Clean at each checkpoint                             |
| Remote action | **None**                                             |

## 2. What changed

- Live authentication: replaced the unreliable One Tap prompt with Google's official sign-in button in Settings.
- Fixed a live defect: the frontend never called `users:bootstrap`, so every authenticated call failed with "User record not found".
- Added owner controls for teacher invitations and subject assignment in Shared classes.
- Added a system-wide notification bell (invitations, submissions, finalizations) with navigation to the relevant page.
- Added class-scoped teacher chat: `messages` table, authorised send/list functions, `/messages` page, polling, audit rows.
- Updated tests, schema and documentation.

## 3. Evidence by status

### VERIFIED LIVE (real Google identities, development backend)

- `saviour.amegayie.ds@gmail.com` signed in through Google and reached the backend; the teacher record was created after the bootstrap fix.
- `amegayiesaviour@gmail.com` signed in in an independent Chrome profile and accepted the invitation to `MaSBA LIVE COLLAB QA`; her membership is active in the backend.
- Owner invited her and assigned MATHEMATICS to her.
- The class `MaSBA LIVE COLLAB QA` with 6 synthetic learners and 2 subjects synced to Convex (cloud revision 2).
- Both classes appear in the shared-class list.

### VERIFIED LOCALLY

- 139 unit/backend tests, 23 files.
- 42 Playwright tests passed, 8 environment-dependent skips.
- Typecheck, Convex typecheck, lint (0 problems), formatting, build.
- Semgrep 0 findings (133 files); Gitleaks 0 leaks; dependency audit exit 0.
- Chat and notification authorisation: non-members cannot read or write messages; blank messages rejected; notification feed is per identity.
- Snapshot protection, conflicts, replay, revocation and offline drafts.

### IMPLEMENTED BUT NOT VERIFIED

- Notification bell and chat in a real signed-in browser session. The E2E test only proves the pages render; backend tests prove permission rules.
- Drive reconnect after reload: UI and unit tests exist; no live retest this phase.

### BLOCKED

- k6 authenticated collaboration load test: no supported JSON function endpoint and no short-lived synthetic token. Static frontend baseline only (1/5/10 VUs, p95 8.21/20.76/15.24 ms).
- Authenticated DAST: staging not published; no captured authenticated session for ZAP.

### OWNER ACTION REQUIRED

- Publish staging (explicit approval).
- Live two-account mark exchange, same-mark conflict, network interruption and revocation. The memberships exist; the mark scenarios were not executed.
- Drive token expiry and revoked consent retest.
- Phone acceptance and teacher acceptance.

### DEFERRED

- Independent penetration test: owner decision, review **12 June 2027**.

## 4. Defects found and fixed this phase

| Defect                                              | Impact                                                        | Fix                                           | Regression                                              |
| --------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------- |
| Missing `users:bootstrap` call after Google sign-in | Every authenticated backend call failed for a first-time user | Bootstrap before sync in the sign-in callback | Existing backend bootstrap tests; live sign-in verified |
| One Tap prompt unreliable                           | No usable sign-in control                                     | Official Google button rendered in Settings   | Manual live check                                       |
| No invite/assign UI                                 | Collaboration could not be set up by the owner                | Owner controls in Shared classes              | Live invite + assign                                    |
| No notifications or chat                            | Requested feature absent                                      | Bell, notice feed, messages page and backend  | 2 backend tests, 1 E2E test                             |

## 5. Staging candidate

Verified locally on the current code: `/MaSBA-staging/` base path, relative manifest scope, 19 static precache entries, development Convex host, no deploy key or Neon key in the bundle. Publication is not approved. See `docs/release/STAGING_PUBLICATION_CHECKLIST.md`.

## 6. Remaining blockers before real learner records

1. Complete live two-account marks, conflict, offline and revocation scenarios.
2. Drive expiry/revocation retest.
3. Authenticated DAST on staging.
4. Phone acceptance and teacher acceptance.
5. Owner decision on the deferred independent assessment.
6. Production Convex deployment and configuration.

## 7. Recommendation

The staging candidate is ready for the owner's explicit publication approval. Production use with real learner records is not yet justified.

### Correction (Phase 9)

The staging destination is the dedicated repository `Delkay-byte/MaSBA-staging` at `https://delkay-byte.github.io/MaSBA-staging/`, not a sub-path of the `MaSBA` repository. The repository does not currently exist or is inaccessible to this environment.
