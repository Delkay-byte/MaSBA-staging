# Conflict inspection and safe resolution report

**Date:** 15 December 2026
**Scope:** the one unresolved snapshot conflict reported on the owner's device after the paginated pull (pending 0, conflicts needing attention 1, resolved records kept 1, cloud revision 3, conflict shown against cloud revision 2). No staging publication, push, deployment, storage clearing, or owner-data change was performed.

## 1. What the owner's device reported (VERIFIED from the owner report)

| Item                           |                  Observed |
| ------------------------------ | ------------------------: |
| Recovery export                |   Downloaded successfully |
| Classes / learners / subjects  |                1 / 50 / 6 |
| Existing marks                 |                   Present |
| Pending changes                |                         0 |
| Conflicts needing attention    |                         1 |
| Resolved conflict records kept |                         1 |
| Last successful pull           | 15 December 2026, 7:38 PM |
| Last successful push           |              Not recorded |
| Last fully successful sync     | 15 December 2026, 7:38 PM |
| Cloud revision                 |                         3 |

The UI showed only: “Local changes conflict with cloud revision 2. Keep my copy / Use cloud copy”, with no record identity, field, or values.

## 2. Investigation findings (VERIFIED from code)

1. **Conflict creation** (`src/offline/syncEngine.ts`): when `sync:pushWorkspace` rejects with `CONFLICT`, the engine saved `{ operationId, localWorkspaceJson, serverRevision, detectedAt }` — the whole rejected local workspace and the cloud revision at detection. It did **not** save the cloud copy, the base revision/workspace, or the operation's change list. Identification from the record alone was impossible.
2. **Storage** (`src/offline/offlineDb.ts`): conflicts live in IndexedDB `masba-offline`/`conflicts`, sealed with the vault key when enabled. `listConflicts()` returns only unresolved rows; `listAllConflicts()` also returns resolved rows kept for recovery. The two counts on the device (1 unresolved, 1 resolved kept) are therefore separate records, not the same row counted twice.
3. **“Keep my copy” was unsafe** (VERIFIED defect): it marked the conflict record resolved **before** pushing, then rebased and pushed. If the push failed or conflicted again, the conflict disappeared from the unresolved list while the local change was still unconfirmed.
4. **“Use cloud copy”** pulled first and removed the operation only after a successful promotion (correct), but had no check that the cloud version was still the one the teacher had seen.
5. **“Fully synced” was wrong** (VERIFIED defect): pull promotion set `lastFullySyncedAt` when pending operations were zero, ignoring unresolved conflicts (conflict operations are excluded from the pending count). That matches the device report: last fully successful sync equals the pull time, with one conflict still open and no push recorded.
6. **Pending = 0 with one conflict is consistent**: the conflicted operation has status `conflict`, which `countPending()` excludes. A conflict is not a pending outbox operation.
7. **Settings “Unsaved” badge** (`SyncBadge`): driven by the local store's `pending` status — edits not yet flushed to the on-device repository (debounce window). It is not a settings-form dirty flag and not a cloud state. It is now labelled “Unsaved on device”.

### Actual unresolved conflict identity

- **Record type / ID / fields / local and cloud values: BLOCKED — not identifiable from here.** The stored record (before this fix) contained no cloud copy, base, or change list, and the owner's IndexedDB cannot be inspected from the development environment. The conflict's `serverRevision` was 2 while the cloud is now at revision 3, so even the revision alone does not identify the current cloud version.
- **Base version: unavailable** for this legacy record.
- **Previous resolved conflict: intact.** Resolved rows are retained by `resolveConflictRecord` (now additionally refusing to re-resolve) and are included in the Recovery Export; nothing in this work deletes them.
- No value was invented and no version is assumed correct. The new interface loads the current cloud copy on the device and compares it field-by-field with the stored local copy, using the operation's change list when present.

## 3. Implemented changes

### Comparison interface (`src/components/ConflictReview.tsx`, `src/offline/conflictReview.ts`)

- Settings → Cloud Sync lists each unresolved conflict with detected time and a **Review this conflict** button (button-level loading state; no page skeleton).
- Review shows, per affected record: type, human-readable title (learner name; learner + component for marks; subject/scheme/class/term names), class → term → academic year context, and fields compared individually as **Original value / This device / Cloud** (two versions plus an “original not stored” note when no base exists). Blank marks are shown as “Blank (no mark)” distinct from `0`; marks are labelled raw values, not percentages.
- Changed fields are tagged with the text “Changed” and “Versions differ” — never colour alone. Unchanged fields are collapsed under a `details` element; record/operation IDs and last-changed times are in a technical-details expansion.
- Layout is stacked cards that fit 320px upward (verified by Playwright at 320/390/768/1280 in the desktop and mobile projects), keyboard accessible controls, `aria-pressed` choices, 44px targets on small screens, `prefers-reduced-motion` respected.
- **No choice before confirmation:** choosing Keep/Use first shows the exact consequence text, then a Confirm button. “Check again” reloads the comparison.

### Safe, atomic resolution (`SyncEngine.resolveConflict`, `loadConflictReview`)

- `loadConflictReview` downloads the cloud snapshot into staging **without promoting it**, stores it on the conflict (`serverWorkspaceJson`, `serverSnapshotRevision`), and returns the comparison. Legacy conflicts get `baseRevision`/`changes` from their outbox operation when available; new conflicts also store `baseWorkspaceJson` captured at enqueue time.
- Before any decision: conflict must still be unresolved; the local fingerprint must match the reviewed copy; for Use-cloud, a fresh download must still be at the reviewed snapshot revision — otherwise `StaleConflictError`, the stored snapshot is refreshed, and the teacher compares again. Nothing is applied from a stale view.
- **Keep my copy:** rebase + push with the stable `operationId` first; the conflict record is resolved only after the server acknowledges (operation deleted by the successful push) and records `resolvedServerRevision` and `resolvedByClientId` under a deterministic `resolutionId`. A failed or re-conflicted push throws, keeps the conflict unresolved and visible, and preserves the operation.
- **Use cloud copy:** verify fresh download → promote applying cloud values only to the conflict's records → delete that one operation → resolve the record. Unrelated pending operations keep their protected local values; the workspace is never wholesale replaced for one record.
- In-flight guard per conflict plus backend `operationId` duplicate acknowledgement make repeated clicks/replays safe; a repeat decision after resolution is rejected.
- Historical resolved records are never deleted by resolution code. Recovery Export format is unchanged (new conflict fields are optional and additive); exports still contain workspace, outbox, unresolved and resolved conflicts, and sync metadata, with no tokens or vault keys.

### Counts

Pending operations, unresolved conflicts, resolved records kept, last pull, last push, last fully successful sync and cloud revision remain separate rows. `lastFullySyncedAt` is now set only when pending = 0 **and** unresolved = 0, and Settings adds “Not fully synced …” while a conflict is open.

## 4. Tests (synthetic data only)

- `src/offline/conflictReview.test.ts` — mark/learner/settings comparisons, blank-vs-zero, missing base, cloud deletion, unavailable cloud, fingerprint.
- `src/components/ConflictReview.test.tsx` — values shown, confirmation gate for both choices.
- `src/offline/syncEnginePull.test.ts` additions — review fetch without promotion; keep-local resolves only after acknowledgement and preserves an unrelated operation; failed push keeps conflict unresolved; stale local fingerprint rejected; cloud moved after review rejected with snapshot refresh; pull does not claim fully synced with an open conflict.
- `tests/e2e/conflict-review.spec.ts` — seeded synthetic conflict in IndexedDB; comparison visible in desktop and mobile projects; no horizontal clipping at 320/390/768/1280px.
- Existing sync, outbox, recovery, collab and pull suites must remain green (full run recorded below).

**Recorded results (15 December 2026, this machine):** unit/backend 241 passed, 1 timed out at the default 120s limit (`convex/pull.test.ts` large-workspace case; no Convex code changed in this work — the same file passes 6/6 alone in 112s and with an extended test timeout); Playwright 77 passed, 9 skipped (environment-dependent), including the 10 new conflict-review cases in desktop and mobile projects; typecheck, Convex typecheck, lint, format and production build passed; `npm audit --audit-level=high` exit 0 (4 moderate findings in transitive tooling, none high+); Semgrep (CI config) 0 findings in source — all reported findings are in pre-existing ZAP HTML reports under `docs/security/`, including report files the CI exclude list does not name; Gitleaks 8.30.1 (CI-pinned version) found no leaks in git history or the new source files.

## 5. Owner procedure after a separately approved staging update

1. Download a fresh Recovery Export (Archives) and keep it private. Never share or paste it.
2. Settings → Cloud Sync → **Review this conflict**.
3. Read the record and the This device / Cloud values (and Original, when stored).
4. Choose **Keep my copy** or **Use cloud copy**, read the consequence text, then confirm.
5. Confirm the success message, that Conflicts needing attention decreased, and that unrelated classes/learners/subjects/marks are intact.
6. Download a fresh Recovery Export and check pending / unresolved / resolved-kept counts.

Do not choose while the comparison shows no values. No automatic resolution occurs.

## 6. Status

- Actual record identity of the owner's unresolved conflict: **BLOCKED** (device-only data; new on-device comparison resolves this).
- Comparison interface and safe resolution: **IMPLEMENTED**, verified locally (see test results in the final report).
- Live-device verification and staging publication: **OWNER ACTION REQUIRED** / **DEFERRED** pending separate approval.

## Addendum — final acceptance closure (15 December 2026)

The owner's device identified the unresolved record as a subject finalization (base revision 2, original not stored). The cloud copy could not load because the in-memory Google token was absent after reload/PWA update; both resolution buttons are now disabled until a cloud copy loads, with the failure reason shown. Shared auth state, bounded collaboration batching, same-value server no-op, structural-import queue suppression, distinct queue labels, and a redacted on-device sync diagnostic are implemented. See `docs/release/FINAL_SYNC_CLOSURE_REPORT.md`. The owner's 1,327 collaboration operations remain preserved on device; none were submitted or cleared by this work.
