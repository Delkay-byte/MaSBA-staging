# Owner action register

**Date:** 14 December 2026

| #   | Action                             | Exact steps                                                                                                                                                                                                                                  | Unblocks                                          |
| --- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| 1   | Approve staging publication        | Review `docs/release/STAGING_PUBLICATION_CHECKLIST.md` and reply with explicit approval. Nothing is published by this document.                                                                                                              | Staging URL, phone acceptance, authenticated DAST |
| 2   | Add a second Google test identity  | Sign in to `https://console.cloud.google.com/apis/credentials/consent?project=939269777400` as the project owner → **Audience** → **Test users** → **Add users** → enter the second account → Save. Then sign that account in once to MaSBA. | Live two-account collaboration                    |
| 3   | Retest Drive expiry and revocation | In the staging or local app: connect Drive, then revoke MaSBA at `https://myaccount.google.com/permissions`, return to Archives and try a backup. Expected: "Reconnect needed", token cleared, records kept. Reconnect and retry.            | Drive expiry/revocation gate                      |
| 4   | Phone acceptance                   | After staging is live, follow `docs/DEVICE_QA.md` on the physical phone and fill the results table.                                                                                                                                          | Phone gate                                        |
| 5   | Teacher acceptance                 | `docs/release/TEACHER_ACCEPTANCE.md` with wife and selected teachers, synthetic data.                                                                                                                                                        | Teacher gate                                      |
| 6   | Independent penetration test       | Deferred to **12 June 2027**. Commission an independent tester before production learner data if policy requires it.                                                                                                                         | Residual security risk                            |
| 7   | Production deployment approval     | Separate from staging. Production Convex and frontend publication are not approved.                                                                                                                                                          | Production                                        |

No owner action in this register has been performed.

## Phase 9 additions

| #   | Action                           | Details                                                                                   |
| --- | -------------------------------- | ----------------------------------------------------------------------------------------- |
| 8   | Create the staging repository    | Create `Delkay-byte/MaSBA-staging` (or confirm access if private). It does not exist yet. |
| 9   | Approve the staging publication  | After the repository exists and variables/environment are configured.                     |
| 10  | Complete the live mark scenarios | Both profiles: different learners, same mark conflict, offline interruption, revocation.  |

## Class Teacher model actions

| #   | Action                       | Details                                                                                                                                                                |
| --- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 11  | Live handover acceptance     | Use both Chrome profiles: initiate a handover from the current Class Teacher, accept it in the other, confirm the new role and the previous teacher's retained access. |
| 12  | Decide account-loss recovery | If a Class Teacher loses their Google account, there is no approved recovery path today. A controlled auditable process needs an owner decision.                       |

## Phase 10 status

| Action                                                                 | Status                                                                  |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Create staging repository and publish                                  | **COMPLETED** (public deployment-only repository, Pages run successful) |
| Open staging on the phone and install the PWA                          | **NEXT**: https://delkay-byte.github.io/MaSBA-staging/                  |
| Sign in on staging with both accounts and run collaboration acceptance | **PENDING**                                                             |
| Authenticated DAST session                                             | **PENDING** (blocked until sign-in)                                     |
| Teacher acceptance                                                     | **PENDING**                                                             |
| Independent penetration test                                           | **DEFERRED** to 12 June 2027                                            |
| Production deployment                                                  | **NOT APPROVED**                                                        |

## Phase 11 status

| Action                                                                                                | Status                                                                                              |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Back up the existing class and workbook                                                               | **DO THIS FIRST**: Archives → Download full backup. See `docs/release/OWNER_DATA_PROTECTION.md`.    |
| Approve the corrected staging publication                                                             | **REQUIRED BEFORE RETEST**. Nothing was published in this phase.                                    |
| Retest Google sign-in on staging after the update                                                     | **OWNER ACTION REQUIRED**. Root cause was found locally; the live result needs your Google profile. |
| Retest tutorials, notification panel, install prompt, learners, sections and Add Subject on the phone | **OWNER ACTION REQUIRED** after publication                                                         |
| Authenticated DAST session                                                                            | **PENDING** (blocked until sign-in works)                                                           |
| Two-account collaboration acceptance                                                                  | **PENDING**                                                                                         |
| Teacher acceptance                                                                                    | **PENDING**                                                                                         |
| Independent penetration test                                                                          | **DEFERRED** to 12 June 2027                                                                        |
| Production deployment                                                                                 | **NOT APPROVED**                                                                                    |

## Sync failure actions - 15 December 2026

| Action                                                                          | Status                       |
| ------------------------------------------------------------------------------- | ---------------------------- |
| Keep the existing class and workbook; do not clear storage or uninstall the PWA | **REQUIRED**                 |
| Download a full backup (Archives) before retesting                              | **REQUIRED**                 |
| Confirm the class, learners and marks are present after unlocking               | **OWNER ACTION REQUIRED**    |
| Approve the staging update that contains the bounded pull protocol              | **REQUIRED BEFORE RETEST**   |
| Sign in on the updated staging and retry the download                           | **OWNER ACTION REQUIRED**    |
| If a conflict appears, compare the values before Keep my copy / Use cloud copy  | **OWNER ACTION REQUIRED**    |
| Report the remaining pending-change count and whether any record is missing     | **OWNER ACTION REQUIRED**    |
| Independent penetration test                                                    | **DEFERRED** to 12 June 2027 |
| Production deployment                                                           | **NOT APPROVED**             |

## Recovery and dev-backend preparation - 15 December 2026

| Action                                                                    | Status                                                                            |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Development Convex functions deployed (additive, no migration)            | **COMPLETED**                                                                     |
| Live `pullWorkspacePage` verified with a synthetic workspace              | **COMPLETED** (13 pages, counts matched)                                          |
| Private recovery export (workspace + outbox + conflicts)                  | **IMPLEMENTED AND TESTED**; run it on the device after the update                 |
| Restore of a recovery export with synthetic data                          | **VERIFIED**                                                                      |
| Actual pending-operation and resolved-conflict counts on the owner device | **OWNER ACTION REQUIRED**: open Settings, Cloud sync, or export the recovery file |
| Confirm the class, workbook, learners, subjects and marks are intact      | **OWNER ACTION REQUIRED** (read-only)                                             |
| Approve the staging frontend update                                       | **REQUIRED**                                                                      |
| Google OAuth authorised origins                                           | **OWNER ACTION REQUIRED** if sign-in still fails                                  |
| Staging frontend publication                                              | **NOT DONE** (waits for approval)                                                 |
| Production                                                                | **NOT APPROVED, NO-GO**                                                           |

## Conflict comparison update - 15 December 2026

| Action                                                                 | Status                                                               |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Approve the staging update containing the conflict comparison          | **OWNER ACTION REQUIRED** — nothing is published by this register    |
| Download a fresh Recovery Export and keep it private                   | **OWNER ACTION REQUIRED** before resolving (never share or paste it) |
| Open Settings → Cloud Sync → Review this conflict                      | **OWNER ACTION REQUIRED** after the update is published              |
| Read the record, fields, and This device / Cloud values                | **OWNER ACTION REQUIRED** — do not choose while values are not shown |
| Choose Keep my copy or Use cloud copy and confirm                      | **OWNER ACTION REQUIRED** — neither choice is made for you           |
| Verify counts: pending, unresolved, resolved kept, last pull/push/sync | **OWNER ACTION REQUIRED** after resolution                           |
| Report which record the comparison showed (type only, no learner data) | **OWNER ACTION REQUIRED**                                            |

## Final sync closure actions - 15 December 2026

| Action                                                                                    | Status                                                                |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Approve corrected staging candidate **including** dev Convex deploy of `convex/collab.ts` | **OWNER ACTION REQUIRED**                                             |
| After publication: sign in with Google (same account)                                     | **OWNER ACTION REQUIRED**                                             |
| Download sync diagnostic if counts still look wrong (keep private; counts only)           | **OWNER ACTION REQUIRED**                                             |
| Open the finalization conflict → Check again → read cloud version → choose                | **OWNER ACTION REQUIRED** — do not choose while cloud copy not loaded |
| Production                                                                                | **NOT APPROVED, NO-GO**                                               |

## Collaboration queue actions - 15 December 2026

| Action                                                                                          | Status                                      |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Approve corrected staging candidate **including** dev Convex deploy of the class-resolution fix | **OWNER ACTION REQUIRED**                   |
| After publication: sign in, open Shared classes, read the queued preview counts                 | **OWNER ACTION REQUIRED** (read-only)       |
| Choose **Sync queued changes** only when ready; watch progress/conflicts                        | **OWNER ACTION REQUIRED** — never automatic |
| Refresh classes does not upload; use Sync queued changes for upload                             | **NOTED**                                   |
| Production                                                                                      | **NOT APPROVED, NO-GO**                     |

## Cloud Sync, teacher access and mobile marks entry actions - 16 December 2026

| Action                                                                                                                                                                                        | Status                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Review `docs/release/CLOUD_SYNC_ACCESS_MOBILE_MARKS_REPORT.md` and the local diff                                                                                                             | **OWNER ACTION REQUIRED**                                         |
| Approve deploying the changed Convex functions (`convex/collab.ts`, `convex/subjects.ts`, `convex/lib/pull.ts`) to the development deployment                                                 | **OWNER ACTION REQUIRED** — nothing deployed in this phase        |
| Approve staging publication of the frontend build                                                                                                                                             | **OWNER ACTION REQUIRED**                                         |
| Reconcile the development deployment before the approved release is deployed: `sessions` table and `session:*` functions exist there from an unapproved upload (see the release-scope report) | **OWNER ACTION REQUIRED** — nothing reconciled or deployed        |
| After publication: two-account check (Class Teacher creates/invites, second account accepts, is assigned a subject, enters marks, no FORBIDDEN error, both see the same Class Teacher name)   | **OWNER ACTION REQUIRED**                                         |
| After publication: phone check of student entry, drafts after close/refresh/offline restart, installed PWA                                                                                    | **OWNER ACTION REQUIRED**                                         |
| Decide on any legacy classes with duplicate or missing active Class Teacher memberships or name-only teacher labels                                                                           | **OWNER ACTION REQUIRED** — reported, not rewritten automatically |
| Production                                                                                                                                                                                    | **NOT APPROVED, NO-GO**                                           |
