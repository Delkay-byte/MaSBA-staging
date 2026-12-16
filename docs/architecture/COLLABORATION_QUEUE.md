# Collaboration queue architecture

## Stores

| Store                        | Contents                                                                     | Displayed as                                                                           |
| ---------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `masba-offline/outbox`       | Snapshot operations (whole-workspace structural changes)                     | “Whole-workspace snapshot changes” (Cloud Sync: Waiting to sync / Permission required) |
| `masba-offline/collabOutbox` | Single-record operations: mark upserts, learner updates, subject submissions | “Queued collaboration changes” (Shared Classes)                                        |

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

## Whole-workspace snapshots are separate and role-aware (2026)

- The snapshot outbox (`outbox`) is never mixed with the collaboration queue. Cloud Sync shows **Single-record collaboration changes** (queued, conflicts, rejected) and **Whole-workspace snapshot changes** (waiting, permission required) as separate cards.
- `planCollabOperations(previous, next, { snapshotFallback })`:
  - Class Teacher / local-only (`snapshotFallback: true`): structural edits travel in the authorised snapshot; first marks created by a structural edit are not duplicated as per-record operations.
  - Subject Teacher / Viewer (`snapshotFallback: false`): first marks are queued as single-record operations even when a structural edit happened, so permitted work syncs independently of any blocked snapshot.
- `SyncEngine` derives class roles from the backend (`collab:classesForMe`) before pushing a snapshot. If any class in the snapshot belongs to an account whose role is not `class_teacher`, the snapshot is parked locally as `permission-required` without a network call. If the server returns `FORBIDDEN: only the Class Teacher can replace this workspace.`, the snapshot is parked once and is never retried automatically (not by `syncNow`, `retryNow`, reconnect, service-worker wake-up or app restart).
- Parked snapshots keep their payload and local records. The teacher sees the exact required action (Class Teacher must sign in and upload) and can explicitly choose **Check permission again** (`recheckPermissionRequired`), which re-reads backend roles and releases the snapshot only when the account is now the Class Teacher of every class in it.
- Snapshots stored by an earlier session are never pushed automatically after refresh, sign-in or reconnect. Only snapshots enqueued in the current live session are scheduled automatically; an explicit **Sync now** processes existing pending snapshots.
- A generic **Sync now** never retries a `permission-required` snapshot.
- Server-side, every applied single-record collaboration operation advances the workspace revision of affected teachers' `syncMetadata` rows. A snapshot created before that change therefore fails the revision check as `CONFLICT` instead of overwriting newer collaboration changes.
- Student-entry **Save All** writes its single-record mark operations to `collabOutbox` in one IndexedDB transaction (`enqueueCollabOperations`) before committing marks and clearing drafts. It never enqueues a workspace snapshot.

## Notifications cover every notice a teacher must attend to (2026)

`notifications:listMine` derives the bell feed from durable records. Every kind is returned to a signed-in teacher, newest first (up to 50):

| Kind                   | Source                                                         | Shown to                                  | Route       |
| ---------------------- | -------------------------------------------------------------- | ----------------------------------------- | ----------- |
| `invitation`           | pending `invitations` addressed to the teacher                 | invited teacher only                      | `/settings` |
| `handover`             | pending `classTeacherHandovers` addressed to the teacher       | receiving teacher only                    | `/settings` |
| `message`              | a `messages` row in a class the teacher is an active member of | every active member except the sender     | `/messages` |
| `submission`           | a `subjectSubmissions` row in `submitted` state                | active class members except the submitter | `/marks`    |
| `finalization`         | an overall `finalizations` row not reopened                    | active class members                      | `/results`  |
| `subject-finalization` | a subject `finalizations` row not reopened                     | active class members                      | `/results`  |

The bell (`NotificationBell`) counts every notice whose id is not in the locally remembered seen set (`masba.notifications.seen`, an array of notice IDs, capped at 400; the legacy ISO timestamp is still honoured as a cutoff). Opening the bell marks the loaded notices seen and clears the counter; a notice that arrives while the panel is open is marked seen immediately. The feed reloads every 15 seconds, when the tab becomes visible, when the device comes back online, and immediately when `refreshNotifications()` is signalled — the Messages page calls it after a successful send. Signed-out or expired sessions hide the counter; a failed request keeps the last known list and never invents alerts. Local-only builds (no Convex URL) do not render the bell.
