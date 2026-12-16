# Sync protocol

**Status:** the bounded pull protocol is implemented locally. It is not deployed to the development Convex backend or published to staging yet.
**Related:** `docs/release/CONVEX_SYNC_FAILURE_REPORT.md`, `docs/operations/OFFLINE_AND_SYNC.md`, `docs/release/OWNER_DATA_PROTECTION.md`.

## 1. Why it changed

The old `sync:pullWorkspace` returned the whole workspace as one object. `marks` is a dynamic record keyed by mark ID (for example `subject::learner::component`), and `finalizations` is dynamic too. Convex rejects any returned object with more than 1024 fields. A class with 1334 marks therefore failed with:

`Server Error Function sync.js:pullWorkspace return value invalid: Object has too many fields (1334 > maximum 1024)`

The failure was in the response shape, not in the data. No learner, subject or mark was invalid.

## 2. Push (unchanged)

`sync:pushWorkspace` is an idempotent, revision-checked mutation:

1. Verify the Google identity.
2. Reject a payload over 12 MB or more than 10,000 changes.
3. Return the original acknowledgement if `operationId` was already applied.
4. Reject with `CONFLICT` if `baseRevision` is not the server revision.
5. Parse and cross-validate the workspace, write normalized tables, recompute results.
6. Advance the server revision, record the operation and an audit entry.

## 3. Pull: bounded pages

`sync:pullWorkspacePage({ clientId, token?, snapshot? })` returns one small page:

```
{
  snapshot, revision, group, pageIndex, next, done,
  meta?, structure?, learners?, schemes?, subjects?, marks?,
  finalizations?, interventions?, observations?, riskAcknowledgements?, audits?
}
```

- `next` is an opaque token. The client passes it back unchanged.
- The first call has no token and no snapshot.
- Every page has a fixed set of fields and one bounded array.
- Groups: `meta`, `structure`, per class `learners`, `schemes`, `subjects`, `marks`, `finalizations`, `interventions`, `observations`, `risk`, then `audits`.
- Page sizes: structure 50, learners 100, schemes 40, subjects 100, marks 100, finalizations 100, interventions 50, observations 100, risk 100, audits 100.
- Every read uses an indexed Convex query with `.paginate()`. Convex allows one paginated query per function call, so selecting the next subject and reading its marks happen on separate pages.
- Marks are returned as an array of `{ id, learnerId, subjectId, componentId, value, updatedAt }`. They are converted to the `marks` record only in client memory.
- Audits are capped at 500, as before.

## 4. Consistency

Convex queries are transactional individually, but there is no cross-query snapshot isolation. The protocol therefore uses a validated optimistic snapshot:

- At the start, the server computes a 128-bit fingerprint of:
  - the client's cloud revision;
  - teacher settings `updatedAt`;
  - each accessible class's `clientId`, `revision` and term;
  - each active membership's class, user, role, status and `updatedAt`.
- Every page recomputes it. A mismatch aborts with `SNAPSHOT_STALE` before any page is accepted.
- The client deletes the staged session and restarts once from page 0. A second failure is reported, not retried forever.
- A page token is only issued by the server and is chained: a missing page cannot be skipped, and a repeated page is rejected by `pageIndex`.
- The client checks the final manifest: contiguous page indexes, a final `done` page, and the assembled revision and snapshot equal to the session's.
- On any failure the staged session is kept for resume. It is never promoted.
- The local workspace is not touched until the full download is assembled and validated.

**Known limitation:** a single-record collaboration write that only changes a mark revision may not bump the class revision. The fingerprint may then not detect it. Two protections remain: the next pull reads the newer values, and the merge keeps a local record when it is newer or referenced by a pending operation. This is documented rather than claiming a perfect MVCC snapshot.

## 5. Client staging and promotion

`masba-pull` (a separate IndexedDB database, version 1) stores:

- `sessions`: session ID, client ID, snapshot, revision, next token, page index, counts, timestamps, last error.
- `pages`: one sealed page per index. Sealed with the vault key when one exists, exactly like the workspace.

The existing `masba` and `masba-offline` databases are not migrated.

Promotion, after the manifest check:

1. Assemble a `Workspace` in memory.
2. Merge with the local workspace (`mergeRemoteWorkspace`):
   - records named by a pending operation keep their local value;
   - a local record newer than the cloud copy is kept;
   - otherwise the cloud copy wins, including cloud deletions.
3. Keep local teacher name, school name and active class/term/year when valid.
4. Write the current workspace to the recovery store.
5. Replace the workspace in one IndexedDB put.
6. Update sync metadata (revision, last pull, last full sync).
7. Delete the staged session.

An interruption before step 5 leaves the old workspace and the staged pages. An interruption between 5 and 6 leaves the new workspace with an older revision, which the next sync detects as a conflict rather than losing data. The recovery copy is additive and never overwritten by a pull failure.

## 6. Pending operations

- A pull never deletes outbox rows.
- `applyRemoteWorkspace` no longer clears the pending snapshot.
- `Use cloud copy` resolves one conflict by pulling first. The operation and conflict are removed only after the pull is promoted. If the pull fails, nothing is removed. For the records named by that conflict, the cloud value is applied explicitly; other pending operations keep their protected local values.
- Pending operations are not silently rebased. After a pull, pushing from an old base revision produces the normal `CONFLICT`, and both versions stay recoverable through the conflict panel and the stored local workspace JSON.
- No last-write-wins rule is introduced.

### Conflict records, comparison and resolution (§6a)

A snapshot push rejected with `CONFLICT` stores a `SyncConflict` in IndexedDB (`masba-offline` / `conflicts`, sealed with the vault key when one exists):

| Field                                                                                      | Meaning                                                                                               |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `operationId`                                                                              | The outbox operation that was rejected (its stable idempotency key)                                   |
| `localWorkspaceJson`                                                                       | The exact local workspace snapshot that was pushed                                                    |
| `serverRevision`                                                                           | Cloud revision reported when the conflict was detected                                                |
| `baseRevision` / `baseWorkspaceJson`                                                       | Revision and workspace before the local change (recorded for new conflicts; absent on legacy records) |
| `changes`                                                                                  | Records the operation changed (`entityType`/`entityId`/`action`), recorded for new conflicts          |
| `serverWorkspaceJson` / `serverSnapshotRevision`                                           | Cloud snapshot fetched for comparison, and its revision                                               |
| `detectedAt`                                                                               | When the conflict was detected                                                                        |
| `resolution`, `resolvedAt`, `resolutionId`, `resolvedServerRevision`, `resolvedByClientId` | Set only after the server confirms a resolution                                                       |

Legacy conflicts recorded before these fields existed have no base or change list. The comparison then falls back to the operation's change list and shows “Original value: not stored” — a base value is never invented.

**Comparison (`loadConflictReview`)** downloads the cloud paged snapshot into staging **without promoting it**, stores it on the conflict record, and builds a field-level comparison (`src/offline/conflictReview.ts`): learner, subject, class, term, year, scheme, mark (with learner/subject/component context and blank-vs-zero), settings, finalization and other record types, with changed fields tagged in text (not colour alone). The visible workspace and outbox are untouched.

**Resolution** is tied to the reviewed versions:

- The UI passes the local fingerprint and the reviewed cloud snapshot revision. If the local copy changed, or a fresh download no longer matches the reviewed snapshot revision, the choice is rejected with `StaleConflictError`, the stored snapshot is refreshed, and the teacher must compare again.
- **Keep my copy** rebases the operation onto the conflict's server revision and pushes with the same stable `operationId`. The conflict record is marked resolved **only after** the push is acknowledged and the operation is deleted. A failed push, or a second conflict, leaves the conflict unresolved and visible.
- **Use cloud copy** downloads and verifies a fresh snapshot, promotes it applying cloud values only to the records named by the conflict, then deletes that one operation and marks the record resolved. A failed or stale download removes nothing.
- Repeated clicks are blocked while a resolution is in flight; a second decision after resolution is rejected as already resolved. The backend `pushWorkspace` duplicate check makes a replayed push idempotent.
- Resolved records are retained (with the previous local version in `localWorkspaceJson`) and included in the Recovery Export. No token or vault key is exported.

**Counts.** Pending operations (outbox rows not in `conflict` status), unresolved conflicts and retained resolved records are counted separately. `lastFullySyncedAt` is set only when there are no pending operations **and** no unresolved conflicts — a successful pull alone never sets it, and the app is not shown as fully synced while a conflict is open. The store “Unsaved” badge means edits not yet flushed to this device's repository; it is labelled “Unsaved on device” and is not a cloud-sync state.

## 7. Retries and failures

- Up to three attempts per page for transient errors (network, 5xx, timeout, auth), with 500 ms and 1000 ms backoff.
- Deterministic failures (stale snapshot, invalid cursor, return-value validation) are not retried blindly.
- A failed pull is never reported as success. The state says which phase failed and includes a short session reference.
- The UI shows separate connection, sign-in, pull, push, pending, conflict, last pull, last push, last full sync and revision rows.
- Retry controls are disabled for a non-retryable failure, with a message to update the app or contact support.

## 8. Limits and future work

- The `meta` and `structure` pages are bounded by page size, but `settings.subjectWeights` was moved into the subject pages as a per-subject value to avoid another dynamic record.
- A workspace with more than 500 audits keeps the most recent 500.
- The legacy `pullWorkspace` query remains for older installed clients and still fails on very large workspaces. The new client does not use it.
- Authenticated, live verification against the development deployment requires an approved deployment and a signed-in session.

### Authentication state, queue definitions and diagnostics

- **One shared auth state.** The Google ID token is memory-only (`src/cloud/googleIdentity.ts`); `getGoogleAuthStatus()` derives `signed-out | signed-in | expired` from it and subscribers are notified on sign-in, sign-out and near expiry. Cloud Sync and Shared Classes both render this state. Reload/PWA update returns to signed-out by design; reauthentication reuses the same Convex user (bootstrap is idempotent by token subject), preserving all local queues and conflict history. Protected mutations stop on `CloudAuthError`.
- **Two distinct queues.** The snapshot outbox (`masba-offline/outbox`, whole-workspace operations, shown as “Pending snapshot changes”) and the collaboration outbox (`masba-offline/collabOutbox`, single-record operations, shown as “queued collaboration changes”) are counted separately. Collaboration flushing sends bounded batches of 100 (server maximum 500 per `applyOperations` call) and stops preserving unsent rows on auth failure. Server-side, a mark operation whose value already equals the stored value is an applied no-op even with a stale base or after finalization; genuine divergences still conflict. Structural imports do not queue per-mark collaboration duplicates (marks travel in the snapshot).
- **Finalization conflicts.** Subject/overall finalizations freeze mark writes until reopened by an authorized teacher. Conflict review loads the cloud snapshot through the paginated pull (which includes finalizations); if that load fails, both choices stay disabled and the reason (sign-in required vs unavailable) is shown. Absence is only claimed after a successful load.
- **Diagnostics.** Settings → Download sync diagnostic writes counts/types/statuses/timestamps/record IDs only — no names, marks, payloads, tokens or keys.

### Collaboration queue processing (supersedes earlier batch notes)

The collaboration engine (`src/offline/collabEngine.ts`) processes `masba-offline/collabOutbox` in bounded 100-operation batches (server maximum 500 per `applyOperations` call), oldest first. It starts on initialize when work exists, on reconnect, after sign-in, on explicit **Sync queued changes**, and at the earliest retry time after backoff — never relying solely on a new sign-in transition. Only acknowledged operations are deleted; conflicts/rejections are preserved for review, auth failure preserves all unsent rows, and malformed rows are parked `rejected` unsent. Server-side, client class IDs are resolved per user at apply time, already-achieved mark values are applied no-ops, and inaccessible classes reject per-operation without failing batch mates. See `docs/architecture/COLLABORATION_QUEUE.md` and `docs/release/COLLAB_QUEUE_INVESTIGATION_REPORT.md`.

## 7. Role-aware snapshot protection and access refresh (2026)

- **Backend-derived roles.** `SyncEngine` accepts a `classRoles` provider backed by `collab:classesForMe`. A snapshot is checked against those roles before any push. Non-Class-Teacher roles park the snapshot locally (`permission-required`, `blockedReason: class-teacher-required`) with no network call.
- **Forbidden once, never retried automatically.** A server `FORBIDDEN` response parks the snapshot the same way. `pendingCount` excludes parked snapshots; `permissionRequiredCount` reports them. `retryNow` ignores them; `recheckPermissionRequired` is the only explicit release path.
- **No automatic whole-workspace replacement after refresh/sign-in/reconnect.** `initialize()` does not auto-push stored snapshots. `online` and service-worker events only continue snapshots created in the live session. An explicit **Sync now** processes pending snapshots.
- **Stale snapshot cannot overwrite newer collaboration changes.** `collab:applyOperations` advances `syncMetadata.serverRevision` for every affected active member after any applied single-record change. An older snapshot then fails `baseRevision` validation with `CONFLICT` and goes through conflict review; nothing is overwritten silently.
- **Access-refresh pull.** `pullNow({ force: true, preserveLocalOnly: true })` is used after invitation acceptance, assignment/revocation, handover acceptance and Shared Classes refresh. With `preserveLocalOnly`, device-only classes, learners, subjects, marks and finalizations are kept, while server-assigned `assignedToMe` (derived from `canEnterMarks`) and `teacherLabel` refresh from the cloud. Pending operations still keep their local records.
- **Verified assignment.** `subjects:listByClass` and pull both compute `assignedToMe` from `teachingAssignments.canEnterMarks === true`. Setting `canEnterMarks`/`canFinalize` to false removes edit access while keeping class view. `teacherLabel` is display-only text and is never matched to an account automatically.
