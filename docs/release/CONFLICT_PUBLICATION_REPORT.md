# Conflict-resolution staging publication

**Date:** 15 December 2026
**Decision:** **STAGING UPDATE PUBLISHED AND VERIFIED** (deployment and static configuration).
**Owner conflict:** not inspected or resolved by this publication. The owner opens the comparison on their device and chooses.
**Production:** NO-GO. Not authorised, not changed.

## 1. Candidate

| Item               | Value                                                                                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Source branch      | `main`                                                                                                                                                                         |
| Source commit      | `06f8566b9a13daaefc7f020b20b3a0778497523d`                                                                                                                                     |
| Previous HEAD      | `d64f534`                                                                                                                                                                      |
| Files              | 10 modified + 6 new (conflict work) + `convex/pull.test.ts` timeout fix + Settings “All sections” card removal                                                                 |
| Backend deployment | **None required.** Only backend change is a test timeout; frontend uses already-deployed `sync:pullWorkspacePage` / `sync:pushWorkspace` on development `dev/saviour-amegayie` |

Files: `src/offline/conflictReview.ts` (new), `src/components/ConflictReview.tsx` (new), `src/offline/conflictReview.test.ts` (new), `src/components/ConflictReview.test.tsx` (new), `tests/e2e/conflict-review.spec.ts` (new), `docs/release/CONFLICT_RESOLUTION_REPORT.md` (new), `src/offline/syncEngine.ts`, `src/offline/syncEnginePull.test.ts`, `src/offline/offlineDb.ts`, `src/offline/types.ts`, `src/pages/SettingsPage.tsx`, `src/components/SyncBadge.tsx`, `src/styles/index.css`, `docs/architecture/SYNC_PROTOCOL.md`, `docs/RELEASE_READINESS.md`, `docs/release/OWNER_ACTIONS.md`, `convex/pull.test.ts`.

## 2. Test timeout resolution

Root cause: `convex/pull.test.ts` seeds 205 learners × 5 marks through 1,025 individual mutations, each recomputing class results. ~112s alone; full-suite parallel contention pushed it past its 120s limit. Not a product performance defect. Fix: per-test timeout 120s → 300s with justification comment. No assertions removed or weakened.

## 3. Pre-publication gates (all green)

| Check                                        | Result                                                                                                                                                                                                                  |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit/backend full suite                      | **242 passed, 0 failed, 0 timed out** (37 files)                                                                                                                                                                        |
| Playwright (desktop+mobile)                  | **77 passed, 9 skipped** (environment-dependent desktop/screenshot skips; conflict journeys passed in both projects)                                                                                                    |
| Format / lint / typecheck / Convex typecheck | Passed                                                                                                                                                                                                                  |
| Production build (staging mode)              | Passed                                                                                                                                                                                                                  |
| `npm audit --audit-level=high`               | Exit 0 (4 moderate transitive advisories, none high+)                                                                                                                                                                   |
| Semgrep (CI config)                          | 0 findings in source                                                                                                                                                                                                    |
| Gitleaks 8.30.1                              | No leaks (history + new files)                                                                                                                                                                                          |
| Bundle checks                                | Base `/MaSBA-staging/`; dev Convex host only; CSP exact `https://fast-meerkat-264.convex.cloud` + `wss://…`, no wildcard; `prod:` absent; no synthetic fixtures; `Review this conflict` and `pullWorkspacePage` present |

## 4. Publication

| Item                       | Value                                                                                                          |
| -------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Destination                | `Delkay-byte/MaSBA-staging` `main` (deployment-only compiled assets in `site/`)                                |
| Staging deployment commit  | `1f18d0e19385edd314af844dc5c422cbc553cc23`                                                                     |
| Previous deployment commit | `648788f`                                                                                                      |
| GitHub Actions run         | `49647891894` — **success**                                                                                    |
| Environment                | `github-pages-staging`; required reviewer preserved and approval recorded via GitHub pending-deployment review |
| Live URL                   | https://delkay-byte.github.io/MaSBA-staging/                                                                   |
| Backend deployment         | None required or performed                                                                                     |

Transparency note: an initial local `git add -A` on the deployment branch staged unintended paths (`.env`, `dist/`, `node_modules/`) into a local-only commit. It was **reset before any push** (`648788f` restored, then only `site/` + `DEPLOYMENT.md` staged). The staging remote history goes directly `648788f → 1f18d0e`; no secret or unintended file was pushed. Gitleaks was re-run clean afterwards.

## 5. Live verification

| Check                         | Result                                                                                                          |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Homepage/assets               | 200; live bundle `index-C6zocNEN.js` matches candidate build                                                    |
| Manifest / service worker     | 200; `./` scope in manifest; registered scope `https://delkay-byte.github.io/MaSBA-staging/` after entering app |
| Convex host / CSP             | Dev host only, exact origins, no wildcard                                                                       |
| Conflict-review interface     | Present in live bundle (`Review this conflict`)                                                                 |
| Settings page                 | Cloud Sync present; **no “All sections” heading** (duplicate card removed)                                      |
| 404s / console errors         | None; only expected `frame-ancestors` meta warning                                                              |
| Automatic conflict resolution | None — no conflict is chosen or resolved by loading the app                                                     |

Not verified (needs owner device/account): Google sign-in, owner's pull, actual conflict record identity/values, owner's counts.

## 6. Owner data protection

No owner IndexedDB, vault, outbox, conflict record, or Convex data was accessed, cleared, reset, or modified. No schema or storage-version change. The outstanding unresolved conflict and retained resolved conflict are untouched.

## 7. Remaining owner actions

1. Open staging, download a fresh Recovery Export, keep it private.
2. Settings → Cloud Sync → **Review this conflict**; read record/fields/values.
3. Choose Keep my copy or Use cloud copy, confirm, and verify counts (pending / unresolved / resolved kept) and that unrelated records are intact.
4. Download a fresh Recovery Export after resolution.

## 8. Rollback

Redeploy previous staging deployment commit `648788f` (push it back to `main` / re-run the Pages workflow), or disable Pages for the staging repository. Never clear owner browser storage. Backend functions are unchanged.

## 9. Status

**STAGING UPDATE PUBLISHED AND VERIFIED**

Production remains **NO-GO**.
