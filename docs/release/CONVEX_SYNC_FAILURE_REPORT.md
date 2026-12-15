# Convex sync failure: oversized `pullWorkspace` response

**Date:** 15 December 2026
**Repository:** `C:\Users\SAVIOUR\Documents\DScience\MaSBA`
**Branch:** `main`
**Severity:** critical (cloud synchronisation unavailable; no data loss identified)
**Owner report:** signed in on staging, selected the cloud copy after a conflict prompt, pull failed with `Server Error Function sync.js:pullWorkspace return value invalid: Object has too many fields (1334 > maximum 1024)`. Request ID `51e2d4bd1d63778c`. Cloud Sync showed 3 pending changes, 0 conflicts, cloud revision 1, last successful sync 15 December 2026 14:48.
**Approval boundary:** no push, no staging publication, no deployment, no database reset, no clearing of device data. This report stops for approval.

Status labels: VERIFIED · IMPLEMENTED BUT NOT VERIFIED · BLOCKED · OWNER ACTION REQUIRED · DEFERRED · NOT IMPLEMENTED.

## 1. Source state

| Item                           | Value                                                          |
| ------------------------------ | -------------------------------------------------------------- |
| Branch                         | `main`                                                         |
| HEAD at the start of this work | `90deb6f`                                                      |
| Working tree                   | Changes from this phase are uncommitted at the time of writing |
| Remote                         | `staging` only                                                 |
| Push / deploy                  | None                                                           |

## 2. The oversized object and why it had 1334 fields

**VERIFIED LOCALLY for the mechanism; the exact owner count was not inspected on the owner's device.**

`convex/sync.ts` `pullWorkspace` returns `buildWorkspace(...)`. In `convex/lib/workspace.ts` the returned workspace has two dynamically keyed objects:

- `marks`: `Record<string, WMark>`, keyed by mark ID (`subject::learner::component`). One field per mark.
- `finalizations`: `Record<string, WFinalization>`, keyed by finalization ID. At most one per subject plus one per class.

Everything else is a fixed-shape object or an array of small records. Only `marks` grows with every mark in every subject and can reach 1334 fields for a real class. The error names no path, so this conclusion rests on the return shape, not on a guess about a table:

- A synthetic workspace with 1025 marks reproduces the oversized shape: `Object.keys(legacy.marks).length === 1025` and the recursive field count of the response exceeds 1024 (`convex/pull.test.ts`).
- Each page of the new protocol has fewer than 1024 fields in every object, measured recursively.

Read-only counts from the development deployment (no names, marks, emails or IDs printed) show three accounts:

| Account                        | Classes | Learners | Subjects | Marks    |
| ------------------------------ | ------- | -------- | -------- | -------- |
| Owner account A                | 2       | 12       | 4        | 120      |
| Owner account B                | 2       | 56       | 8        | **1384** |
| Synthetic verification account | 1       | 2        | 1        | 10       |

One owner account has **1384 marks**, so its `marks` record alone exceeds 1024 fields. The reported 1334 is consistent with the count at the time of the failure, before later marks were added. The exact failing response was not captured.

## 3. What selecting the Cloud copy did

**VERIFIED from the client code.**

The conflict button labelled **Use cloud copy** calls `resolveConflict(operationId, 'use-server')`. Before this phase it:

1. marked the conflict record resolved (`resolvedAt`);
2. **deleted the conflicting outbox operation**;
3. called `pullNow({ force: true })`.

The pull then failed at the server query. Because it failed before `onRemoteWorkspace`, it did **not** replace the local workspace, and it did **not** update the cloud revision metadata. The local class, learners, subjects and marks therefore remain as they were, and the local copy of the conflicting change remains in the resolved conflict record's `localWorkspaceJson`. After a successful pull, the cloud value for the conflicted records is now applied explicitly, so choosing the cloud copy actually takes it.

**This was still a defect:** a failed pull consumed a pending operation. It is fixed. Now the pull runs first, and the operation and conflict are removed only after a complete, promoted download. On failure nothing is removed.

Whether the three pending changes the owner saw are the same operations as the report is **OWNER ACTION REQUIRED**: the owner's IndexedDB was not read.

## 4. Are the three pending operations intact?

| Question                                     | Answer                                                                                                  |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Were they removed by this phase?             | **No.** No owner device was accessed.                                                                   |
| Does the old Use cloud copy path remove one? | **Yes**, the conflicting operation, before the failed pull. Its payload remains in the conflict record. |
| Does the pull path remove any?               | **No.** It never deletes outbox rows. `applyRemoteWorkspace` no longer clears the pending snapshot.     |
| Are their idempotency keys intact?           | The outbox rows are untouched by a pull. `operationId` is the idempotency key.                          |
| Can they be inspected?                       | **OWNER ACTION REQUIRED.** The owner device holds them; no report prints their contents.                |

Safest owner sequence: download a full backup, do not clear storage, do not remove the PWA, then retest after the corrected build.

## 5. Is the owner's class and workbook data intact?

**VERIFIED from code for a failed pull; OWNER ACTION REQUIRED for the actual device.**

- A failed pull never reaches workspace replacement.
- The class and imported workbook live in the encrypted `masba` / `kv` / `workspace` record.
- The failed command did not clear IndexedDB, the vault, the outbox or the service worker.
- The owner should confirm the class and learners after unlocking, and keep the downloaded backup.

The backup mechanism covers the workspace, pending and recovery records, **but not the outbox**. Pending operations remain only in the device's `masba-offline` database. Do not clear browser data before they are pushed or resolved.

## 6. New pull protocol

Full design: `docs/architecture/SYNC_PROTOCOL.md`.

- `sync:pullWorkspacePage` returns bounded pages of typed records. Marks are an array, not a dynamic object.
- Every query is indexed and paginated. One `.paginate()` per function call.
- The client walks an opaque token chain, validates every page, stages pages durably in a separate `masba-pull` IndexedDB database, and checks a completion manifest.
- A snapshot fingerprint (cloud revision, settings, class revisions, memberships) is checked on every page. A change aborts with `SNAPSHOT_STALE`; the client restarts once safely.
- Promotion is all-or-nothing after assembly and merge. The previous workspace is kept as a recovery copy.
- Pending operations are preserved, and records they name keep their local values. Newer local records are not overwritten. No last-write-wins rule is added.

## 7. Boundary and large-workspace tests

`convex/pull.test.ts` (convex-test, synthetic data):

| Test                                                                          | Result                  |
| ----------------------------------------------------------------------------- | ----------------------- |
| 1024-field object accepted by the limit helper; 1025 rejected                 | **VERIFIED**            |
| 205 learners × 5 components = 1025 marks                                      | **VERIFIED**            |
| Legacy response field count exceeds 1024                                      | **VERIFIED** (`> 1024`) |
| New pages return all 1025 marks, no duplicates, all objects under 1024 fields | **VERIFIED**            |
| Largest mark page is at most 100 records                                      | **VERIFIED**            |
| Structure group returns the single class across pages                         | **VERIFIED**            |
| Snapshot change during pagination is rejected                                 | **VERIFIED**            |
| Malformed cursor is rejected                                                  | **VERIFIED**            |
| An invited teacher pulls the shared class                                     | **VERIFIED**            |

`src/offline/pullProtocol.test.ts`: full assembly, duplicate page rejection, out-of-order page rejection, incomplete download rejection, missing next cursor, merge protection, cloud deletion handling, newer cloud value, and identity/active-class preservation. **8 passed.**

## 8. Multi-page, interruption, retry and recovery tests

`src/offline/syncEnginePull.test.ts`:

| Scenario                                          | Result                                                                                   |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Three pending operations, pull fails after page 1 | **VERIFIED**: all three remain, nothing promoted, status failed with a session reference |
| Resume the same staged session                    | **VERIFIED**: promoted, all three operations still present                               |
| Use cloud copy with a failing pull                | **VERIFIED**: conflicting operation and conflict remain                                  |
| Repeated page delivery                            | **VERIFIED**: rejected, no promotion                                                     |
| Snapshot changed during pagination                | **VERIFIED**: one safe restart from page 0, then success                                 |
| Expired cursor                                    | **VERIFIED**: one safe restart from page 0, then success                                 |
| Promotion quota failure                           | **VERIFIED**: staged pages and 3 pending operations kept, then resumed                   |
| Repeating a full sync                             | **VERIFIED**: no duplicate push, pending reaches 0                                       |
| Another device changed the cloud copy             | **VERIFIED**: conflict retained, two operations remain pending                           |

Browser closure mid-pull is covered by the durable staging design and the resume test; a real browser-kill test is **IMPLEMENTED BUT NOT VERIFIED** because it would need a live multi-page backend.

Storage quota and failed IndexedDB write during promotion are handled by keeping the staged session and the old workspace. The repository failure tests cover quota and IndexedDB errors at the store layer, and `syncEnginePull.test.ts` now verifies that a quota failure during promotion keeps both the staged download and all pending operations, then resumes. **VERIFIED LOCALLY.**

## 9. Collaboration and handover regression

Existing `convex/collab.test.ts` and `convex/masba.test.ts` pass, covering Class Teacher authority, subject teacher limits, viewer access, handover and shared marks. The new pull reads through the same membership rules and includes every active membership. A handover-then-pull case is **VERIFIED**: after a handover, the new Class Teacher pulls the class and can add a subject.

## 10. Full results

| Command                        | Result                                                                             |
| ------------------------------ | ---------------------------------------------------------------------------------- |
| `npm test`                     | **226 passed**, 34 files (includes 6 Convex pull tests, slow large-workspace case) |
| Playwright desktop + mobile    | **65 passed, 9 skipped, 0 failed**                                                 |
| `npm run typecheck`            | Passed                                                                             |
| `npm run typecheck:convex`     | Passed                                                                             |
| `npm run lint`                 | 0 problems                                                                         |
| `npm run format:check`         | Passed                                                                             |
| `npm run build`                | Passed, 19 precache entries                                                        |
| `npm audit --audit-level=high` | exit 0; 4 moderate build-tool advisories                                           |
| Semgrep                        | **0 findings**, 263 rules, 221 files                                               |
| Gitleaks 8.30.1                | **0 leaks**, 21 commits                                                            |

## 11. Verified locally versus live

**Verified locally:** the return-shape defect, the page protocol, pending-operation preservation, conflict ordering, assembly, manifest, snapshot restart, duplicate detection and merge rules, all with synthetic data via `convex-test` and fake IndexedDB.

**Not verified live:** the owner's actual workspace, the owner's outbox, live sign-in, and the development Convex deployment. Deploying the new functions to development would modify the deployment and is not authorised here.

## 12. Remaining owner actions

1. Keep the existing data. Do not clear storage or uninstall the PWA.
2. Download a full backup from Archives.
3. Approve the staging update when ready.
4. After publication, sign in and retest the download.
5. If a conflict appears, read the difference before choosing. "Use cloud copy" now keeps your change until the download succeeds.
6. Report whether the existing class, learners and marks are intact.

## 13. Additional owner safeguards - 15 December 2026

### 13.1 Private recovery export

**IMPLEMENTED.** Archives now has **Recovery export** and **Restore recovery**. The export is one JSON file containing the workspace, every outbox operation (payload, status, retry count, idempotency key) and every conflict record, including resolved ones, plus non-secret sync metadata. It has a manifest with counts and a SHA-256 checksum. It contains no Google token, vault key or passphrase, and is only written to a file the teacher downloads.

Restore validates the manifest, checksum, schema and workspace first, shows the counts, and requires confirmation. The current workspace becomes the device recovery copy. Outbox rows and conflicts are written by their stable IDs, so restoring twice does not duplicate them. Nothing is pushed.

**VERIFIED with synthetic data** in `src/offline/recoveryExport.test.ts`: lossless counts, resolved conflict retained, no credential strings, tamper rejection, foreign file rejection, schema mismatch rejection, restore and idempotent re-restore. A browser test downloads the export and opens the restore preview without changing data.

**Built-in backup limitation:** the ordinary Archives backup includes the workspace, not the outbox. Use the recovery export before resolving conflicts. The owner must run it on the device; that needs the updated frontend.

### 13.2 Actual owner pending and conflict counts

**OWNER ACTION REQUIRED.** The owner's IndexedDB was not read. The Cloud Sync panel already shows pending changes and unresolved conflicts. It now also shows **Resolved conflict records kept**, read from the conflict store. The recovery export manifest reports operations, conflicts and resolved conflicts. Counts-only, no learner data.

### 13.3 The previous Cloud selection

**VERIFIED from code.** The resolved conflict row is retained with `resolvedAt`, `resolution` and `localWorkspaceJson`; it is not deleted. It is now included in the recovery export and counted in Settings. The outbox operation it consumed was deleted before the failed pull.

The new pull does not resurrect that operation. It merges the cloud snapshot with local data: a record named by a remaining pending operation keeps its local value, a local record newer than the cloud copy is kept, and otherwise the cloud copy wins. For the old conflict, the local payload is recoverable from the conflict record; the owner can compare it before deciding. If they want the cloud value, they can set it through the normal conflict UI only if the conflict is still unresolved; a resolved one needs the recovery export for comparison.

### 13.4 Owner class, learners, subjects and marks

**VERIFIED for the cloud copy, OWNER ACTION REQUIRED for the device.** Read-only development counts show both owner accounts have classes, learners, subjects and marks (12 learners/120 marks and 56 learners/1384 marks), so the imported records reached the backend. The local device was not accessed; no operation in this phase clears or migrates the local workspace. Confirming the local class and workbook needs the owner's device.

### 13.5 Development backend deployment

**VERIFIED.** `npx convex dev --once --env-file .env` deployed only to `dev/saviour-amegayie` (`https://fast-meerkat-264.convex.cloud`). The CLI banner confirmed development. No `--prod` command ran. No schema change, reset or migration was needed or performed.

A synthetic identity (`synthetic-sync-verification`) was created for verification. It is not the owner's account and is not a member of the owner's classes. The synthetic push added one class with 2 learners, 1 subject, 10 marks and one audit entry. The owner's records were not read or changed.

### 13.6 Live verification of `pullWorkspacePage`

**VERIFIED** on the development deployment: the empty first page returned `meta` with a snapshot and next token; a populated synthetic workspace was walked in **13 pages** until `done`, returning exactly 2 learners, 1 scheme, 1 subject, 10 marks and 1 audit, with no duplicates or missing records.

**Limitation:** the Windows command line (about 8 KB) prevented pushing a 1025-mark payload through the CLI. The 1024-field boundary is verified locally with `convex-test`. A larger live dataset needs an authenticated app session.

### 13.7 Staging frontend uses the matching backend

**VERIFIED for the candidate build.** The compiled staging-mode bundle references `sync:pullWorkspacePage`, contains only `https://fast-meerkat-264.convex.cloud`, and its CSP allows the exact HTTPS and WSS origins. The frontend is **not published**.

## Decision

**FIX VERIFIED LOCALLY — READY FOR STAGING UPDATE APPROVAL**

Production remains NO-GO. Staging publication needs separate owner approval.
