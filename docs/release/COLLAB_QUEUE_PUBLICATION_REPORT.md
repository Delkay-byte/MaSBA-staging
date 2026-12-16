# Collaboration queue fix — staging publication report

**Date:** 16 December 2026
**Decision:** **STAGING UPDATE PUBLISHED AND VERIFIED**
**Production:** NO-GO. Not authorised, not changed. Production will start from a clean workspace with its own deployment; no staging/synthetic data migrates there.

## 1. Source

| Item             | Value                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Branch           | `main`                                                                                                                                                       |
| Candidate commit | `719646299c9de3f75a41cab530666a79fa56a717`                                                                                                                   |
| Previous HEAD    | `41352d80`                                                                                                                                                   |
| Files            | 12 uncommitted paths reviewed and committed (queue engine, server class resolution, Shared Classes UI, messages auth/ticks/layout, diagnostics, docs, tests) |

Includes, per owner's additional message: signed-out/expired message notice with draft preservation (the “sign in” failure was the one-hour Google ID token expiring mid-session with no shared-state display on Messages), single/double delivery ticks (sending → sent → delivered on server list, failed with retry), and chat layout fixes (error row no longer pushes compose out; mobile class strip scrollbar clear).

## 2. Backlog safeguard (critical)

A pre-existing queue over 20 operations now stays **paused** on load, sign-in, reconnect, refresh, and service-worker update. `CollabEngine.BACKLOG_PAUSE_THRESHOLD = 20`; approval persists per device only after the teacher explicitly chooses **Sync queued changes**. Sign-in no longer flushes the collaboration queue. The owner's 1,327 operations were not submitted, cleared, regenerated, or modified by this release.

## 3. Development backend deployment

| Item                                                     | Value                                                                                                                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Target (confirmed via CLI banner + config before deploy) | `dev/saviour-amegayie` — `https://fast-meerkat-264.convex.cloud`                                                                                              |
| Command                                                  | `npx convex dev --once --env-file .env` (two transient fetch failures, then success)                                                                          |
| Change                                                   | `convex/collab.ts` client class-ID resolution + per-operation rejection only. No schema/migration/reset. Local `_generated` churn reverted; server unaffected |
| Production                                               | Not selected or touched                                                                                                                                       |

Synthetic live verification (production-shaped operations: workspace client UUIDs):

```json
{
  "clientClassResolved": true,
  "first": "applied",
  "replay": "duplicate",
  "sameValueStaleBase": "applied",
  "inaccessibleRejected": "rejected",
  "batchMateApplied": "applied"
}
```

## 4. Final regression

| Suite                                        | Result                                                      |
| -------------------------------------------- | ----------------------------------------------------------- |
| Unit/backend                                 | **264 passed** (39–40 files across runs)                    |
| Playwright                                   | **81 passed, 9 skipped** (documented environment-dependent) |
| Typecheck / Convex typecheck / lint / format | Passed                                                      |
| Staging build                                | Passed                                                      |
| Audit high                                   | Exit 0                                                      |
| Semgrep                                      | 0 findings                                                  |
| Gitleaks                                     | No leaks                                                    |

Transparency: isolated intermittent failures appeared in two load-heavy full runs (2 failures, then 1) and did not reproduce across subsequent consecutive clean full runs (264/264 twice) or targeted stress runs. No test was suppressed or weakened. Residual flakiness under extreme parallel load remains noted.

## 5. Staging publication

| Item              | Value                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------ |
| Destination       | `Delkay-byte/MaSBA-staging` `main` (compiled `site/` assets only)                          |
| Deployment commit | `ad8bf05c1204484b0d98f2e18e6491b03bd2be79`                                                 |
| Previous          | `b173ea8`                                                                                  |
| Actions run       | `49684030826` — **success**                                                                |
| Environment       | `github-pages-staging` reviewer preserved; approval recorded via pending-deployment review |
| Live bundle       | `index-B9Wwp-6z.js`                                                                        |

Bundle checks: `/MaSBA-staging/` base; dev Convex host only; exact CSP origins; queue preview/pause/sync strings present; no `prod:`, credentials, synthetic records, or learner data.

## 6. Live verification

Browser check: app loads/enters, SW scope `https://delkay-byte.github.io/MaSBA-staging/`, Settings and Messages render, manifest/SW 200, zero page errors, zero failed requests.

Not claimed: owner's session, queue processing, or any operation submission. The owner's backlog remains paused on device until the owner reviews the preview and explicitly chooses Sync queued changes.

## 7. Owner data confirmation

No owner IndexedDB, vault, outbox, workspace, or Convex record was cleared, submitted, rewritten, or deleted. Verification used isolated synthetic records only.

## 8. Remaining owner steps

1. Open staging; sign in if prompted (same Google account).
2. Settings → Shared classes: read the paused-backlog preview (counts only).
3. When ready, choose **Sync queued changes** and watch progress; review any conflicts/rejections listed.
4. Messages: ticks show sending → sent → delivered; failed bubbles offer retry.
5. Download a fresh Recovery Export afterwards.

## 9. Rollback

Redeploy staging commit `b173ea8`, or previous `convex/collab.ts` to the dev deployment only. Never clear owner storage or queue.

## 10. Status

**STAGING UPDATE PUBLISHED AND VERIFIED**

Production remains **NO-GO**.
