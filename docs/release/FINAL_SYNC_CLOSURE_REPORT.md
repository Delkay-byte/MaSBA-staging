# Final staging acceptance closure — authentication, queue integrity, finalization conflict

**Date:** 15 December 2026
**Status:** candidate prepared locally; **not published**. Separate owner approval required. Production remains NO-GO.
**Owner data:** untouched. No storage cleared, no records deleted or modified, no conflict resolved, no queue flushed or cleared.

## 1. Owner's reported state (from owner screen)

Cloud Sync: Online · Not signed in · Pull Failed · Pending snapshot changes 0 · 1 unresolved conflict · 1 resolved kept · Cloud revision 3 · Last pull 15 Dec 2026 19:38 · Last push not recorded.
Shared classes: “1,327 queued · 0 conflict”.
Conflict: subject finalization `final_subject_subject_52f1…`, local finalizedAt `2026-12-15T12:37:41.370Z`, finalizedBy `teacher`, base revision 2, original not stored, cloud copy could not be loaded.

## 2. Authentication inconsistency — exact cause (VERIFIED from code)

1. The Google ID token lives **in memory only** (`src/cloud/googleIdentity.ts`), by design. Reload, PWA update, or app restart discards it.
2. Three separate states tracked it: Settings local `cloudSignedIn` boolean (initialised once from token presence), snapshot engine `cloudSignedIn`, and collaboration engine status.
3. On the owner's device the token was absent/expired at review time (screen: Not signed in, Pull Failed). Both gateways throw `CloudAuthError` before any Convex query, so no pull and no cloud copy could load. Shared classes still displayed local queue counts (read from IndexedDB) alongside an auth error, which read as inconsistency.

Fix: one shared auth state (`getGoogleAuthStatus`/`subscribeGoogleAuth` + `useGoogleAuthStatus`) used by Cloud Sync and Shared Classes, with an expiry notification. Sign-in now also flushes the collaboration queue (bounded batches). Expiry preserves all local data and stops protected mutations via the existing `CloudAuthError` paths. Tokens are never persisted.

## 3. The 1,327 figure — meaning (VERIFIED from code)

Genuine **collaboration outbox operations** (`masba-offline/collabOutbox`), not records and not the snapshot outbox (which correctly reports 0). They were created one-per-mark by `planCollabOperations` for edits/imports while signed out, and could never drain because:

1. `CollabEngine` sent the whole queue in **one** `applyOperations` call, but the server accepts at most **500** operations — oversized batches always failed.
2. Server `applyMark` checked base-value conflict **before** the already-achieved-value check, so marks already delivered by snapshot push would have conflicted on replay instead of no-oping.
3. New-mark operations were queued even for structural imports whose marks travel with the snapshot.

Fixes: client sends bounded 100-operation batches and stops cleanly on auth failure preserving unsent rows; server treats already-achieved values as applied no-ops (including after finalization); structural imports no longer queue per-mark duplicates. **The owner's existing 1,327 operations have not been cleared, regenerated, or submitted by this work.** After sign-in on the corrected build they drain in batches; same-value rows no-op, genuine divergences surface as visible conflicts/rejections for review — never silently.

Counts are now labelled distinctly: “Pending snapshot changes” (Cloud Sync) vs “queued collaboration changes” (Shared Classes).

## 4. Finalization cloud retrieval — why it failed, and the fix

The cloud copy could not load because authentication was missing at review time: the gateway throws before issuing `sync:pullWorkspacePage`. The paginated pull itself includes finalizations per accessible class (verified in `convex/lib/pull.ts` and existing pull tests); there is no evidence of a finalization-specific query defect. A failed load was then displayed with Keep enabled — unsafe.

Fixes:

- `loadConflictReview` records why the cloud copy failed (`auth-required` vs `unavailable`) with a plain explanation.
- **Both** resolution buttons are disabled until a cloud copy actually loads; “Check again” remains available. A failed load is never presented as “record absent from cloud” (absence is only claimed after a successful load).
- Finalization records now display subject/class/term/year context and a finalization-specific consequence (finalized subjects reject mark changes until reopened by an authorized teacher).
- Finalization semantics (verified): subject/overall finalization freezes marks via `assertNotFinalized` in mark writes; reopening is an explicit authorized action; collaboration submission requires `finalize` permission for submit. The snapshot push path revalidates on the server.

Actual cloud state of the owner's finalization record: **BLOCKED until the owner signs in on the corrected build and chooses “Check again”** — it cannot be read from the development environment, and no synthetic test can substitute for the owner's authenticated device state.

## 5. Owner-device diagnostic

Settings → Cloud Sync → **Download sync diagnostic** produces a redacted JSON: shared auth status, cloud revision, snapshot and collaboration queue counts by status/type, duplicate/invalid operation-ID counts, oldest/newest timestamps, conflict counts and unresolved record IDs/types, last pull/push/full-sync timestamps. It contains no learner names, marks, payloads, tokens, passphrases, or vault material. This replaces any need to share the Recovery Export.

## 6. Sync timestamps

`lastFullySyncedAt` is set only when pending = 0 **and** unresolved conflicts = 0 (previous fix retained). The 19:38 timestamp on the owner screen predates that fix's deployment on the device/pull path and is historical; current state is shown separately (“Not fully synced” while a conflict is open).

## 7. Tests

- Backend: same-value stale-base no-op; same-value after finalization applied, real change rejected. Existing collaboration/handover/pull suites green.
- Client: bounded batching (250 ops → 100/100/50); auth failure mid-queue preserves unsent rows; structural imports queue no per-mark duplicates; shared auth status transitions + expiry; diagnostics redaction and dual-queue counting; conflict review auth-reason, finalization context, both-buttons-disabled.
- Browser: conflict review at 320/390/768/1280 (desktop+mobile), disabled-resolution state, signed-out consistency, diagnostic download.

Full-suite results are recorded in the final report for this pass.

## 8. Publication boundary

This candidate needs one backend change (`convex/collab.ts` same-value ordering) deployed to the **development** Convex deployment together with the frontend staging update. That deployment is additive and needs no migration or data change, but it is **not performed by this pass** and needs the owner's separate staging approval, which should explicitly include the dev backend deploy.

Owner next steps after approval/publication: sign in with Google → Download sync diagnostic (optional, private) → open the conflict review → “Check again” → read the real cloud finalization → choose and confirm.
