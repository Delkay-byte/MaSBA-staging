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
