# Owner data protection and recovery — Phase 11

**Date:** 15 December 2026
**Scope:** The class and imported workbook the owner created through staging.
**Rule:** No storage was cleared, no service worker was deleted, no database was reset, no data was re-imported, and no settings were changed while preparing this phase.

## 1. Plain-English answer

The class and the imported workbook are **normal application records**, not the workbook file itself. When a workbook is imported, MaSBA reads it in the browser and stores the parsed years, terms, classes, learners, subjects, assessment schemes and marks in the local workspace. The original `.xlsx` file is never uploaded and is not kept by MaSBA.

The records are stored in this browser's IndexedDB, inside an encrypted workspace. If the teacher signed in with Google, a copy may also exist in the Convex development backend. Because sign-in was failing, the safe assumption is that **the local IndexedDB copy is the only copy the owner currently controls**. Treat it as valuable and potentially the only copy.

## 2. Exact storage locations

### Primary record store

| Item                            | Value                                                       |
| ------------------------------- | ----------------------------------------------------------- |
| IndexedDB database              | `masba`, version 1                                          |
| Object store                    | `kv` (out-of-line keys)                                     |
| Key holding the whole workspace | `workspace`                                                 |
| Other keys in the same store    | `pending` (unsaved snapshot), `recovery` (pre-restore copy) |
| Source                          | `src/data/localRepository.ts:12-30,83-152`                  |

The `workspace` object contains `academicYears`, `terms`, `classes`, `learners`, `subjects`, `schemes`, `marks`, `finalizations`, `audits`, `interventions`, `observations`, `riskAcknowledgements` and `settings`. Both the created class and every imported learner, subject and mark are in this one encrypted record.

### Supporting local stores

| Database / store                 | Holds                                            | Source                                      |
| -------------------------------- | ------------------------------------------------ | ------------------------------------------- |
| `masba-offline` / `outbox`       | Queued whole-workspace sync operations           | `src/offline/offlineDb.ts:15-19,137-149`    |
| `masba-offline` / `collabOutbox` | Queued single-record mark and learner operations | `src/offline/offlineDb.ts:27-36,233-303`    |
| `masba-offline` / `conflicts`    | Local and server copies for conflict review      | `src/offline/offlineDb.ts:21-25,175-209`    |
| `masba-offline` / `meta`         | Sync revision and timing                         | `src/offline/offlineDb.ts:20,50-52,117-135` |
| `masba-offline` / `security`     | App PIN verifier and encrypted vault key         | `src/offline/offlineDb.ts:26,57-59,211-231` |
| `masba-drafts` / `cells`         | Raw mark text, including incomplete values       | `src/offline/drafts.ts:8-33,61-75`          |
| `localStorage`                   | `masba.entered` welcome flag only                | `src/App.tsx:77,104`                        |

`masba-drafts`, `security`, `outbox`, `conflicts`, `meta`, `pending` and `recovery` are device-only. They are never pushed to Convex.

### Cloud copy

`src/offline/collabOps.ts:24-38` marks structural changes (new class, subject, scheme, learner or finalization) as needing a whole-workspace snapshot. An import triggers that path. `src/offline/syncEngine.ts:169-194,243-275` queues the snapshot; `convex/sync.ts:43-126` writes it after Google authentication. Marks also travel as single-record collaboration operations.

**Unknown until the owner signs in:** whether the owner's import actually reached Convex. Sign-in was failing, so the working assumption is local-only. No backend record was changed during this phase.

## 3. Encryption and recovery of the local records

- Master key: random 32-byte AES-GCM key, held in memory only (`src/offline/crypto.ts:34,106-108`).
- Wrapping key: PBKDF2-SHA-256, 310,000 iterations, random 16-byte salt (`src/offline/crypto.ts:17-19,59-70`).
- Each encrypted record has a fresh 12-byte nonce and the prefix `enc:v1:` (`src/offline/crypto.ts:16,19,73,147-149`).
- `kv` keys `workspace`, `pending` and `recovery` are encrypted at rest (`src/data/localRepository.ts:30,52,57`).
- Unlock requires the recovery passphrase chosen when the vault was created (`src/app/DataVaultScreen.tsx:16-24`, `src/app/AppLockContext.tsx:98-105`).
- The app PIN is a separate lock. It does not encrypt data (`src/offline/appLock.ts:16-26,56-80`).
- A forgotten recovery passphrase makes local records unreadable. Recovery then depends on a JSON backup, a Google Drive backup, or the Convex copy.

Two older documents (`docs/ARCHITECTURE.md:130` and `docs/operations/OFFLINE_AND_SYNC.md:79`) say IndexedDB is plaintext. The code implements AES-GCM at rest. The documents are wrong on this point and are corrected in this phase.

## 4. Safe recovery procedure for the owner

Do this before any further testing or any update to staging:

1. Unlock MaSBA with the recovery passphrase, then the PIN if one is set.
2. Open **Archives → Download full backup**. Save the JSON file in a private location. Do this even if the app looks wrong. This is a read-only export.
3. If the app reports recovered unsaved changes, let them save. Do not clear the unsaved recovery copy.
4. Check **All records by term** and confirm the class, learner count and marks are present.
5. Optional after sign-in works: open **Settings → Cloud sync** and reconcile. If a conflict appears, compare counts before choosing a copy.
6. If a restore is ever needed, use **Archives → Restore backup**, review the preview, then confirm. The previous workspace is automatically kept as the device recovery copy.
7. If a restore went badly, use **Archives → Recovery copy on this device → Review and restore**.
8. If no local JSON exists, use **Archives → Google Drive backups** after reconnecting, then restore from a `MaSBA-backup-*.json` row.
9. CSV export is for inspection only. It cannot restore marks or learner identities.

## 5. Operations that must not be used on this data

| Operation                                                                                                           | Why it is dangerous here                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Sign out and clear device cache** (`src/pages/SettingsPage.tsx:175-182,958-984`)                                  | Deletes `workspace`, `pending`, `recovery`, outbox, conflicts, sync metadata and vault records from this browser. Convex and Drive copies are not deleted.     |
| **Clear unsaved recovery copy** (`SettingsPage.tsx:376-385`)                                                        | Deletes the pending snapshot and its edits.                                                                                                                    |
| **Restore backup / recovery copy** (`src/data/store.ts:338-348`)                                                    | Replaces the active workspace. Safe only after the backup in step 2 and after reviewing the preview.                                                           |
| **Keep my copy / Use stored copy** in a sync conflict                                                               | Discards one side. Compare counts first.                                                                                                                       |
| **`destroyVault()`** (`src/offline/crypto.ts:179-183`)                                                              | Deletes the vault record and in-memory key; local records become unreadable.                                                                                   |
| **Browser site-data clear, PWA uninstall, storage reset**                                                           | Destroys all local records and the vault. No in-app recovery without a JSON, Drive or Convex copy.                                                             |
| **Re-importing the workbook over existing records**                                                                 | Creates new learners and subjects instead of preserving stable IDs; can duplicate the roster.                                                                  |
| **Structural snapshot from a stale local workspace** (`convex/lib/workspace.ts:750-770,839-864,989-1009,1066-1074`) | The backend deletes classes, learners, subjects, schemes and marks absent from the pushed snapshot. Never push a snapshot from a device that has lost records. |

## 6. What this phase changed

Nothing in this phase touched IndexedDB schema, the vault, the outbox, the service worker's data handling, the Convex schema, or the owner's records. All new tests use synthetic learners. The sign-in fix changes error handling and configuration, not the local workspace. The learner sort/filter changes the displayed order only; it never rewrites learner records. The subject workflow adds records without deleting or replacing existing ones.

**Status:** VERIFIED from source inspection. Live recovery of the owner's actual copy remains **OWNER ACTION REQUIRED**; no real learner data was accessed by this analysis.
