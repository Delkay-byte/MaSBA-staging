# Collaboration queue investigation — why 1,327 operations had not drained

**Date:** 15 December 2026
**Owner queue:** untouched. Nothing was submitted, cleared, regenerated, or deleted on the owner's device during this investigation. All testing used synthetic data in isolated environments.

## 1. What the number is

1,327 genuine **collaboration outbox operations** in `masba-offline/collabOutbox` — single-record mark/learner/submission operations created by `planCollabOperations` on local edits, including the original import. They are operations with stable IDs, not a record count and not the snapshot outbox (which correctly reports 0). Exact device composition (per-type/per-class/duplicate/invalid counts) can only be read on the owner's device; the new redacted diagnostic reports it without payloads. Code inspection establishes the composition mechanisms below.

## 2. Exact causes found (VERIFIED from code)

1. **Server rejected every real client's batch (primary).** Clients send `classId` as the workspace **client ID** (UUID). `convex/collab.ts` validated `classId: v.id('classes')` (Convex document ID). Arg validation failed for the whole mutation before any operation ran. Internal tests passed because they constructed operations with Convex IDs directly.
2. **Oversized single batch.** The engine sent the entire queue in one `applyOperations` call; the server accepts at most 500. Fixed previously with 100-operation batches, but cause 1 still blocked every batch.
3. **No startup processing.** `CollabEngine.initialize()` only counted rows. Processing depended on a new edit (debounced enqueue) or the Settings sign-in callback. After reload/PWA update with an already-present session, nothing started the queue.
4. **Retry stall.** After a transient failure, rows got `nextAttemptAt` backoff and a 5s wake-up; that wake-up found nothing due, scheduled nothing further, and the queue stalled until the next edit.
5. **Refresh never synced.** Shared Classes “Refresh” only reloaded classes/invitations and recounted problems. It never started queue processing, so pressing it changed nothing — as the owner observed.

Contributing duplicate pressure (fixed in the previous pass): structural imports queued one mark operation per imported mark even though marks travel in the snapshot; already-achieved values conflicted on stale base instead of no-oping.

## 3. Corrections implemented

**Server (`convex/collab.ts`)**

- `classId` is now accepted as the workspace client ID and resolved server-side (`resolveClass`: owned class by `by_ownerUserId_clientId`, else membership classes by client ID; direct document IDs also accepted for internal callers).
- Unresolvable/inaccessible class → that operation is `rejected` per-record with an explanatory message and recorded; batch mates still apply.
- Already-achieved mark values remain applied no-ops; genuine stale-base divergences remain conflicts; finalization and permission checks unchanged (performed at apply time against the resolved class).

**Client engine (`src/offline/collabEngine.ts`, `src/offline/offlineDb.ts`)**

- Starts on `initialize()` when queued work exists; also on `online` events and after sign-in (Settings callback already calls `syncNow`).
- Bounded 100-operation batches, sequential; auth failure stops remaining batches preserving unsent rows; transient batch failure marks only that batch failed with backoff and schedules the next attempt at the earliest due time (no stall).
- Malformed stored payloads no longer make the whole queue unreadable: they parse to an `invalid` marker, are parked as `rejected` for review, and are never sent.
- Batch rebase of later same-cell edits uses one pending scan per batch (was one scan per acknowledged mark).
- Progress state (`syncTotal`, `syncCompleted`, `lastSuccessAt`) exposed in `CollabState`; single in-flight run guard preserved.

**Interface (`src/components/SharedClassesCard.tsx`)**

- “Refresh” renamed **Refresh classes** (memberships only).
- New **Sync queued changes** button (disabled while syncing, signed out, or nothing queued).
- Read-only preview from the local queue: total, by type, duplicate IDs, incomplete rows, needs-attention count.
- Progress (“Uploading class changes: X of Y completed”) and paused (“Upload paused. Your remaining N queued change(s) are still saved on this device.”) states.

## 4. What happens to the owner's 1,327 on the corrected build

Nothing is submitted automatically at publication. After the owner signs in and explicitly chooses **Sync queued changes** (or edits again, reopening processing), operations are sent in 100-operation batches in stored chronological order (oldest first per `listCollabOperations` sort by `createdAt`):

- Values already on the cloud (delivered earlier by snapshot) → applied no-ops, removed from queue.
- Genuine divergences → conflicts preserved for review.
- Operations whose subject is finalized on the cloud and whose value differs → rejected, preserved for review.
- Operations for classes the signed-in account cannot access → rejected per-record, preserved.
- Auth expiry mid-queue → remaining batches untouched and preserved.

Operation IDs are never regenerated. The queue count decreases only as the server acknowledges each operation.

## 5. Verification

- Backend: client-class-ID operations apply; inaccessible class rejects per-record without failing batch mates; existing two-teacher, conflict, replay, revocation, handover and workflow suites green.
- Engine: 250 synthetic operations drain as 100/100/50; auth failure on batch 2 preserves 150 unsent; startup auto-processing; malformed row parked rejected; retry reschedules after backoff and drains.
- Browser (dev build with backend configured, seeded synthetic queue): Refresh classes + Sync queued changes present, sync disabled while signed out, paused state shown, no console/page errors.
- Full regression results are recorded in the final report for this pass.

## 6. Status

- Queue-drain defects: **VERIFIED** causes, fixes implemented and tested locally.
- Owner's exact queue composition: **BLOCKED** on device diagnostic (now available in-app, counts-only).
- Owner queue processing: **OWNER ACTION REQUIRED** after separately approved publication; must never be bulk-submitted automatically by this work.

## Addendum — backlog immediacy safeguard and message fixes (16 December 2026)

- **Paused large backlogs:** a pre-existing queue of more than 20 operations does not auto-submit on load, sign-in, reconnect, refresh, or service-worker update. It stays paused (preview visible in Shared Classes) until the teacher explicitly chooses **Sync queued changes**, which records device approval (`masba.collab.backlogApproved`). Small queues and new edits after approval process normally. Sign-in no longer flushes the collaboration queue.
- **Messages sign-in false alarm:** sending failed with a bare “sign in” error when the one-hour Google ID token had expired, even though classes had loaded earlier in the session. Messages now uses the shared auth state: signed-out/expired shows an inline notice, disables Send, and preserves the draft; retry is available after re-sign-in.
- **Delivery ticks:** optimistic bubbles show clock (sending) → single tick (server acknowledged) → double tick (present in the server conversation on next load); failed sends stay visible with “Try sending again”.
- **Chat layout:** the room grid now reserves rows for messages/error/compose (previously the error line pushed compose out of the box), and the mobile class strip keeps its horizontal scrollbar clear of the conversation card.
