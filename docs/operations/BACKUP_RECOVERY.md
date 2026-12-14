# Backup and Recovery

## 1. What protects the data

| Copy                               | Covers                                                         | Restorable by MaSBA?                          | Notes                                                                                              |
| ---------------------------------- | -------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Live Google Sheets workbook        | Everything persisted                                           | Yes, through Google Drive / MaSBA connection  | Primary copy. Google version history is the first recovery option.                                 |
| JSON full backup                   | Academic structure, schemes, learners, marks, settings, audits | **Yes**, through Archives → Restore           | Checksum + schema validation + review + recovery snapshot.                                         |
| CSV exports                        | Marks/results for one view                                     | **No.** They are for Excel and report cards.  | Not a backup. Formula-injection protected.                                                         |
| Device IndexedDB workspace         | Last loaded/pending state                                      | Indirectly, through the pending-edit recovery | Not a substitute for Drive. Cleared on sign-out.                                                   |
| Device recovery copy               | Previous workspace before a restore or connection              | Yes, through Archives → recovery card         | Contains learner data. Cleared on sign-out or manual clear.                                        |
| Google Drive trash/version history | Deleted or earlier versions                                    | Google's tooling, not MaSBA                   | Availability depends on Google's current policy. Check it; do not assume a fixed retention period. |

No automatic scheduled backup exists. The teacher must download backups.

## 2. Recommended routine

For the owner to approve:

- Download a full backup after each significant marks-entry session and before any finalization, restore, term change or scheme change.
- Keep at least one backup on a different device or storage location from the working computer.
- Keep exports for the current report-card cycle only; delete them when the school no longer needs them.
- Test a restore into a safe environment once per term.

## 3. Create a backup

1. Open **Archives**.
2. Press **Download full backup**.
3. Store the JSON file in an access-controlled location. It contains learner personal data in readable form.
4. Record the date and reason (for example in the filename or a private note).

CSV exports are on the same page: class results, learner positions, subject marks and all subject marks.

## 4. Restore a backup

1. Open **Archives**.
2. Press **Restore backup** and choose the JSON file.
3. Review the manifest: export date, schema version, revision and counts (learners, subjects, marks).
4. Confirm that **Backup integrity checks passed**.
5. Press **Restore this backup**.
6. MaSBA first keeps a recovery copy of the current workspace on the device, then replaces and saves the workspace.
7. Verify the counts and a few marks. If something is wrong, use the recovery copy.

A backup with a bad checksum, unsupported schema or orphan records is rejected.

## 5. Recover after an interruption

- Reopen MaSBA on the same device and browser profile.
- If a pending edit exists and the stored revision has not moved, MaSBA recovers it and saves it.
- If the revision moved, a conflict banner appears. Choose **Use stored copy** or **Keep my copy** after reviewing. Download a backup first if unsure.

## 6. Recover on a new computer

1. Sign in with the same Google account.
2. Connect Google Drive.
3. MaSBA searches for the existing `MaSBA Data` file and loads it.
4. If the file is not found, restore the latest JSON backup instead. Do not create duplicate classes.

## 7. RPO and RTO

**OWNER DECISION REQUIRED.** No values are agreed.

What can be stated factually today:

- **Practical RPO** equals the time since the last confirmed save or last downloaded backup. Unsaved edits are cached on the device but can be lost if the device fails.
- **Practical RTO** depends on whether Drive is reachable. Reconnecting normally takes minutes. A restore from JSON also takes minutes. Recovering a lost Google account or device can take much longer and depends on Google and the owner.
- Suggested values for discussion (not adopted): RPO 24 hours with a daily backup, RTO 1 working day. The owner must approve or change them.

## 8. Verification

| Check                                 | Evidence                                                                                                 | Status                             |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Backup integrity and tamper detection | Unit tests: round-trip, tampered checksum rejected, unsupported schema rejected, non-MaSBA file rejected | Verified                           |
| Restore through the UI                | Playwright: download full backup → review → integrity passed → restore → success message                 | Verified with synthetic data       |
| Recovery snapshot before restore      | Code path in `WorkspaceStore.restoreWorkspace` plus Archives recovery card                               | Implemented; not separately tested |
| Live Google Drive restore             | Requires the owner's Google project                                                                      | **Not verified**                   |
| Restore drill with the real class     | Requires the teacher and real data                                                                       | **Not performed**                  |

## 9. Handling backups safely

Backups and CSV files are confidential. Do not email them, put them in GitHub, or leave them in Downloads on a shared computer. Delete them when no longer needed, subject to school retention policy.
