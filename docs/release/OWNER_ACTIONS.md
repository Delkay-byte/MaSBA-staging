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
