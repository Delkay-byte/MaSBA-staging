# Backup and Recovery

## 1. What protects the data

| Copy                        | Covers                                                               | Restorable by MaSBA?                               | Notes                                                        |
| --------------------------- | -------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------ |
| Convex database             | Everything persisted                                                 | Yes, through cloud sync / Convex tooling           | Primary authoritative store.                                 |
| Convex provider backup      | Deployment data                                                      | Depends on the current Convex plan                 | Owner must check the deployed plan. Do not assume it exists. |
| JSON full backup (device)   | Structure, schemes, learners, marks, settings, audits, interventions | **Yes**, Archives → Restore                        | Checksum + review + recovery snapshot.                       |
| JSON backup in Google Drive | Same                                                                 | **Yes**, Archives → Google Drive backups → Restore | Optional `drive.file` integration.                           |
| CSV exports                 | Marks/results for one view                                           | **No**                                             | For Excel and report cards. Formula-injection protected.     |
| IndexedDB workspace         | Last loaded state and pending edits                                  | Indirectly through pending recovery                | Not a substitute for Convex or a backup.                     |
| Device recovery copy        | Previous workspace before restore or connection                      | Yes, Archives recovery card                        | Contains learner data. Cleared on sign-out.                  |

No automatic scheduled backup exists. The teacher or owner must download or upload backups.

## 2. Recommended routine (for owner approval)

- Download a full backup after each significant marks session and before finalization, restore, term change or scheme change.
- Keep at least one copy on different storage from the working computer.
- Upload a Drive backup after the same milestones.
- Keep report-card CSV exports only for the current cycle.
- Test a restore into a safe workspace once per term.

## 3. Create a backup

1. Open **Archives**.
2. Press **Download full backup** for a local JSON file, or connect Google Drive and press **Back up now**.
3. Store it in an access-controlled place. It contains readable learner names and marks.
4. Record the date and reason.

Class results, learner positions, subject marks and all subject marks are exported as CSV on the same page.

## 4. Restore

1. Archives → **Restore backup** (local file) or **Google Drive backups → Restore**.
2. Review the manifest: export date, schema, revision and counts.
3. Confirm **Backup integrity checks passed**.
4. Press **Restore this backup**.
5. MaSBA keeps a recovery copy of the current workspace on the device, then replaces and saves it.
6. Verify counts and a few marks. If wrong, use the recovery copy.

A backup with a bad checksum, unsupported schema or orphan records is rejected. A restore is never silent.

## 5. Recover after an interruption

- Reopen the same browser profile. If a pending snapshot exists and the stored revision has not moved, MaSBA offers to save it.
- If the stored workspace changed elsewhere, a conflict banner appears. Choose **Use stored copy** or **Keep my copy** after review.
- If the browser was cleared, reconnect to Convex and pull, or restore a JSON backup.

## 6. New computer

1. Sign in with the same Google account.
2. Convex sync pulls the authoritative workspace.
3. If Convex is unavailable, restore the latest JSON backup instead.
4. Do not create duplicate classes.

## 7. RPO and RTO

**OWNER DECISION REQUIRED.** No values are agreed.

Factually:

- **Practical RPO** is the time since the last confirmed Convex save or last downloaded backup. Pending edits live in IndexedDB and are lost if the device fails.
- **Practical RTO** is minutes when Convex or a JSON backup is available. Recovering a lost Google account or device can take much longer.
- Suggested for discussion only: RPO 24 h with daily backup, RTO 1 working day.

## 8. Verification

| Check                                 | Evidence                                                                 | Status                             |
| ------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------- |
| Backup integrity and tamper detection | Unit tests: round-trip, bad checksum, unsupported schema, non-MaSBA file | Verified                           |
| Restore through the UI                | Playwright: download → review → integrity passed → restore               | Verified with synthetic data       |
| Recovery snapshot before restore      | Code path plus Archives recovery card                                    | Implemented; not separately tested |
| Drive backup against a real account   | Requires owner OAuth setup                                               | **Blocked**                        |
| Convex restore / provider backup      | Requires deployed plan                                                   | **Blocked**                        |
| Restore drill with the real class     | Requires teacher and real data                                           | **Not performed**                  |

## 9. Handling backups safely

Backups are confidential. Do not email them, commit them to GitHub, or leave them in Downloads on a shared computer. Delete them when no longer needed, subject to school policy.

## Encrypted local migration and recovery

Existing plaintext records are re-encrypted lazily when a recovery vault is unlocked; a pending snapshot is never silently cleared. If encryption migration is interrupted, the next unlock re-encrypts the remaining records. Keep a recovery copy before replacing or restoring a workspace. Losing the recovery passphrase makes local records unreadable and requires restore from an authorised cloud or Drive backup.

## Verified live round trip (14 December 2026)

Real owner consent was used. Backup creation, upload, listing, download and restore of the downloaded JSON were verified against the owner's Drive. Restore was confirmed by reverting a modified mark to its backed-up value.

A backup from an older workspace was initially rejected because newer settings were missing. `normalizeWorkspace` now fills missing settings on load and during inspection, after the checksum is verified. A warning reports that defaults were applied. Do not treat that warning as a checksum failure.
