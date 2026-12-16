# Staging collaboration acceptance — completion results

**Date:** 16 December 2026
**Scope:** development/staging only. No production, deployment, push, merge, publication, permission change, workspace clearing, bulk queue deletion, or replay of rejected owner operations.

## Phase 1 — Import validation correction

- `src/import/excelImport.ts:parseNumber` now returns `Use at most 2 decimal places.` for both numeric and string cell values with more than two decimals. The Import page blocks commit while the issue is unresolved.
- `src/offline/collabOps.ts:planCollabOperations` revalidates every changed mark against the component maximum and the server's `validateMarkValue` (2 decimals) before queuing; invalid values are withheld and reported in `invalidMarks`. `SyncContext` toasts the withheld count.
- Manual entry already validated in `MarksEntryPage.parseMarkInput`, including paste paths. Server validation in `convex/lib/assessment.ts` is unchanged.
- Tests: `excelImport.test.ts` flags `12.345`, allows correction to `12.34`, then commits it successfully; existing commit tests still pass; `collabOps.test.ts` proves an invalid mark is not queued.
- Result: **VERIFIED**. Valid marks still import and queue normally.

## Phase 2 — Rejected-operation cleanup

- Existing Discard action (`SharedClassesCard` → `collab.resolve(id,'use-server')`) deletes only that one `collabOutbox` row. For a `rejected` row the engine does not call `onServerValue`; no local learner/mark record is touched by that path.
- New synthetic test proves two rejected rows exist, discarding one leaves the other untouched, no server-value callback occurs, and no extra apply request is made.
- The ten rejected operation IDs are recorded in `docs/release/STAGING_COLLAB_ACCEPTANCE_REPORT.md`: `073ba4fe…`, `3d3895a5…`, `3d480cfb…`, `8c585ebd…`, `94c81755…`, `b8751423…`, `b9c02780…`, `d1bb35ad…`, `f984800a…` (nine decimal rejections) and `cb02d37f…` (finalized MAT).
- No discard executed. **OWNER ACTION REQUIRED**: fresh Recovery Export, explicit approval, then a guarded per-ID action (proposal only).

## Phase 3 — QA class membership (read-only live backend)

Live development query for `MaSBA LIVE COLLAB QA` returned:

| Item                                 | Actual                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| Active `class_teacher` memberships   | **1**                                                                           |
| Active `subject_teacher` memberships | **1**                                                                           |
| Teaching assignments                 | **3** (two with `canEnterMarks` + `canFinalize`, one with `canEnterMarks` only) |
| Pending/accepted handovers           | 0                                                                               |

Expected arrangement matches the backend. The recent UI screenshot showing two active Class Teachers does **not** match current live data; it was stale or captured before a later role change. No membership or permission was changed during this work.

## Phase 4 — Two-account collaboration test

Synthetic backend evidence passes: two teachers editing different subjects; same-mark conflict; replay idempotency; stale-value no-op; revoked writer rejected; client class-ID resolution; unauthenticated rejection; handover authority; finalized-subject real change rejected; reopen requires authority and a note and writes an audit record.

New synthetic test: unauthorized reopen rejected, blank note rejected, authorized reopen succeeds with one `results.reopen` audit entry.

**Policy note:** subject finalization/reopen authority is `finalize` permission on the class; an assigned Subject Teacher with `finalize` may reopen a subject finalization. Strict Class-Teacher-only reopening is not implemented. If that is the intended class-control policy, it is a gap requiring an owner decision; nothing was changed.

Live two-account UI test with the two real Google accounts **BLOCKED** — no owner credentials/device available here. No test-only auth bypass was introduced. Owner must run: A changes assigned mark → explicit Sync queued changes → B pulls and sees it; B changes assigned subject → A pulls and sees it; unassigned edit rejected and retained; finalized subject refuses edits; authorized reopen with note audited; both refresh/restart and compare counts.

## Quality checks

| Check                                        | Result                            |
| -------------------------------------------- | --------------------------------- |
| Format / lint / typecheck / Convex typecheck | Passed                            |
| Unit/backend                                 | **277 passed** (42 files)         |
| Playwright                                   | **93 passed, 9 documented skips** |
| Production build                             | Passed                            |
| `npm audit --audit-level=high`               | Exit 0                            |
| Semgrep                                      | 0 findings                        |
| Gitleaks                                     | No leaks                          |

## Status

Phases 1–3: **VERIFIED** locally and, for QA membership, against the live development backend. Phase 4 synthetic backend: **VERIFIED**. Phase 4 live two-account UI: **BLOCKED / OWNER ACTION REQUIRED**. Staging collaboration acceptance criteria are **not fully passed** until the owner completes the two-account device test and approves cleanup of the ten rejected operations. Production remains **NO-GO**.
