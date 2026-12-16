# Collaboration queue architecture

## Stores

| Store                        | Contents                                                                     | Displayed as                                    |
| ---------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------- |
| `masba-offline/outbox`       | Snapshot operations (whole-workspace structural changes)                     | “Pending snapshot changes” (Cloud Sync)         |
| `masba-offline/collabOutbox` | Single-record operations: mark upserts, learner updates, subject submissions | “Queued collaboration changes” (Shared Classes) |

Counts are never summed across stores. `pendingCount` for collaboration counts rows not in `conflict`/`rejected` status (including `failed` rows awaiting retry).

## Lifecycle

1. **Plan** (`planCollabOperations`): workspace edits become per-record operations with stable `operationId`s and the base value the editor last saw. Marks first created by a structural edit are not queued (they travel in the snapshot).
2. **Enqueue**: rows are written to IndexedDB (`pending`) before any network call.
3. **Process** (`CollabEngine`): starts on initialize when work exists, on enqueue (debounced), on `online`, after sign-in, on retry wake-up, and on explicit **Sync queued changes**. A single in-flight guard prevents duplicate processors.
4. **Batch**: at most 100 operations per `collab:applyOperations` call (server maximum 500), oldest first. Auth is rechecked by the gateway per call; an auth failure stops remaining batches with unsent rows preserved.
5. **Acknowledge**: only server-acknowledged operations (`applied`/`duplicate`) are deleted locally. `conflict` rows keep the server value for review; `rejected` rows stay for review; transient batch failures mark only that batch `failed` with exponential backoff and schedule the earliest due retry.
6. **Rebase**: after a batch, later queued edits of the same mark are rebased onto acknowledged values (one pending scan per batch).
7. **Malformed rows**: unparseable payloads surface as an `invalid` marker, are parked `rejected`, and are never sent — one bad row cannot block the queue.

## Server contract (`convex/collab.ts:applyOperations`)

- Operations carry workspace **client IDs** (including `classId`); the server resolves the class document for the calling user (owned, then membership) and authorises against the resolved class at apply time.
- Per operation, in order: duplicate `operationId` → `duplicate`; already-achieved mark value → `applied` no-op (even with stale base or after finalization); permission/finalization/active-learner checks; stale base → `conflict` with current value; otherwise apply + audit + record.
- Unresolvable class → per-operation `rejected`; batch mates still apply. Every submitted operation returns a result; partial success reconciles row-by-row on the client.
- Finalized subjects reject real mark changes (`LOCKED`) until reopened by an authorized teacher.

## Refresh semantics

Shared Classes **Refresh classes** reloads memberships/invitations only. It never submits queued work. **Sync queued changes** is the explicit processing action.

## Diagnostics and recovery

Settings → Download sync diagnostic reports counts by store/type/status/class, duplicate and invalid operation IDs, oldest/newest timestamps, conflict record IDs, auth status and sync timestamps — no payloads, names, marks, or tokens. The Recovery Export preserves both outboxes and all conflict records; restore is idempotent by operation ID (server duplicate check).

## Backlog safeguard

On initialize, a pre-existing queue larger than `BACKLOG_PAUSE_THRESHOLD` (20) stays paused until explicit teacher approval (**Sync queued changes**), recorded per device. Load, sign-in, reconnect and service-worker updates never submit a paused backlog. Messages use the same shared auth state: signed-out/expired blocks sending with an inline notice and preserves drafts; delivery ticks map sending → sent (acknowledged) → delivered (present in server list).
