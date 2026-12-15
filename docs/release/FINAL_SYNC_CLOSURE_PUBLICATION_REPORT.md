# Final sync closure — staging publication report

**Date:** 15 December 2026
**Decision:** **STAGING UPDATE PUBLISHED AND VERIFIED**
**Production:** NO-GO. Not authorised, not changed.

## 1. Source

| Item             | Value                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------- |
| Branch           | `main`                                                                                            |
| Candidate commit | `1d2c4e573e65e80f8b58a59e490b7de4ea15e22b` (26 paths reviewed and committed; tree clean at build) |
| Previous HEAD    | `846b8c20`                                                                                        |

## 2. Development backend deployment

| Item                           | Value                                                                                                                         |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Target confirmed before deploy | `dev/saviour-amegayie` (`https://fast-meerkat-264.convex.cloud`), per CLI banner and `CONVEX_DEPLOYMENT=dev:fast-meerkat-264` |
| Command                        | `npx convex dev --once --env-file .env`                                                                                       |
| Result                         | “Convex functions ready” — applied only the `convex/collab.ts` same-value ordering correction                                 |
| Schema/migration/data          | None. No reset, no deletion, no owner record modified                                                                         |
| Local generated files          | CLI-regenerated `convex/_generated/*` churn reverted locally; server deployment unaffected                                    |

Live synthetic verification (isolated identity `synthetic-final-verify`, synthetic class/subject/learner created by the check):

```json
{
  "first": "applied",
  "replay": "duplicate",
  "sameValueStaleBase": { "status": "applied", "changed": false },
  "realChange": "applied",
  "staleConflict": { "status": "conflict", "currentValue": 11 }
}
```

Unauthenticated `collab:classesForMe` and `collab:applyOperations` correctly return `UNAUTHENTICATED` on the deployed functions.

## 3. Final test results

| Suite                                        | Result                                                                                          |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Unit/backend                                 | **256 passed, 0 failed** (39 files)                                                             |
| Playwright                                   | **81 passed, 9 skipped** (environment-dependent desktop/screenshot skips documented previously) |
| Typecheck / Convex typecheck / lint / format | Passed                                                                                          |
| Production (staging) build                   | Passed                                                                                          |
| `npm audit --audit-level=high`               | Exit 0                                                                                          |
| Semgrep (CI config)                          | 0 findings in source                                                                            |
| Gitleaks 8.30.1                              | No leaks (history and `src/`)                                                                   |

Transparency note: two full-suite runs under heavy parallel load (immediately after a Convex deploy and typecheck runs) each showed 2 failures that did not reproduce: four subsequent consecutive full runs passed 256/256, targeted sync suites passed 3/3 stress runs, and a JSON-reporter run passed 256/256. No test was skipped, removed, or weakened for this publication; the intermittent failures remain unattributed to a specific test and are recorded here rather than hidden. The likely class is load-sensitive timing in parallel workers; this remains a residual flakiness risk to watch.

## 4. Staging publication

| Item                       | Value                                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Destination                | `Delkay-byte/MaSBA-staging` `main`, compiled `site/` assets only                                                         |
| Staging deployment commit  | `b173ea835ddd1916e32ddc11423ca42233f19d37`                                                                               |
| Previous deployment commit | `1f18d0e`                                                                                                                |
| GitHub Actions run         | `49663932029` — **success**                                                                                              |
| Environment approval       | `github-pages-staging` required reviewer preserved; approval recorded via pending-deployment review under owner approval |
| Live URL                   | https://delkay-byte.github.io/MaSBA-staging/                                                                             |
| Live bundle                | `index-CZTBIlI5.js` (matches candidate build)                                                                            |

Bundle checks: base `/MaSBA-staging/`; dev Convex host only; CSP exact `https://fast-meerkat-264.convex.cloud` + `wss://…`; no `prod:` reference; shared-auth, bounded-batch, diagnostic and conflict strings present; no synthetic fixtures or secrets.

## 5. Live verification

Browser check on the live URL: app loads and enters correctly; service-worker scope `https://delkay-byte.github.io/MaSBA-staging/`; Settings shows “Not signed in” (shared state), “Pending snapshot changes”, and “Download sync diagnostic”; manifest and `sw.js` 200; **zero** page errors and **zero** failed requests.

Not verified by this publication (owner device/account required): owner's Google session restoration, the exact composition of the owner's collaboration queue, the cloud state of the owner's finalization record, and any conflict resolution. Nothing about the owner's session, queue, or conflict is claimed verified from static loading alone.

## 6. Owner data protection

No owner IndexedDB, vault, outbox, conflict record, or workspace was accessed, cleared, reset, submitted, or modified. The owner's queued collaboration operations were not submitted by verification (synthetic identity/data only). The unresolved finalization conflict and retained resolved conflict are untouched; no choice was made on the owner's behalf.

## 7. Remaining owner steps

1. Open staging and sign in with Google (same account).
2. Optional: download the sync diagnostic from Settings → Cloud Sync (counts only; keep private).
3. Open the finalization conflict → **Check again** → read the actual cloud version.
4. Choose Keep my copy or Use cloud copy, confirm, and verify counts and unrelated records.
5. Download a fresh Recovery Export.

## 8. Rollback

Redeploy staging deployment commit `1f18d0e` (push back to `main` / re-run Pages workflow), or disable Pages for the staging repository. Backend: redeploy previous `convex/collab.ts` from source history to the dev deployment only. Never clear owner browser storage.

## 9. Status

**STAGING UPDATE PUBLISHED AND VERIFIED**

Production remains **NO-GO**.
