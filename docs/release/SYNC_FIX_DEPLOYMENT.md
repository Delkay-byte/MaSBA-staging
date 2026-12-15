# Sync fix deployment record and sequence

**Date:** 15 December 2026
**Scope:** Development Convex backend deployed. Staging frontend **not** published; it waits for owner approval.
**Production:** untouched. **NO-GO.**

## 1. Identifiers

| Item                   | Value                                                                           |
| ---------------------- | ------------------------------------------------------------------------------- |
| Convex project         | `saviour-amegayie:masba`                                                        |
| Deployment             | `dev/saviour-amegayie` (development only)                                       |
| Convex host            | `https://fast-meerkat-264.convex.cloud`                                         |
| New function           | `sync:pullWorkspacePage` (query)                                                |
| Backend deploy command | `npx convex dev --once --env-file .env`                                         |
| Backend deploy result  | **Functions ready** at 15:56:34. No schema change, no reset, no data migration. |
| Staging URL            | https://delkay-byte.github.io/MaSBA-staging/                                    |
| Staging repository     | `Delkay-byte/MaSBA-staging`                                                     |

`.env.local` contains `CONVEX_DEPLOYMENT=dev:<name>`. No command in this phase used `--prod`.

## 2. Preconditions checked

- Source branch `main`, working tree reviewed.
- `SCHEMA_VERSION` unchanged (1). Local IndexedDB version unchanged (1). Offline IndexedDB version unchanged (3).
- No schema file change in this phase. No database reset or migration was run.
- The deployment is the development one, confirmed by the CLI banner.
- Owner data on the device was not accessed or modified.

## 3. Development backend sequence (completed)

1. Confirm the target is `dev/` and not `prod`.
2. `npx convex dev --once --env-file .env`.
3. Confirm the CLI reports "Convex functions ready".
4. Verify with a clearly synthetic identity, never the owner's account:
   - `npx convex run users:bootstrap '{}' --identity '<synthetic identity>'`
   - `npx convex run sync:pullWorkspacePage '{"clientId":"synthetic-client"}' --identity '<synthetic identity>'`
5. Push a small synthetic workspace through `sync:pushWorkspace`.
6. Walk every page until `done` and compare counts.
7. Do not delete or reset anything afterwards.

## 4. Live development verification

Synthetic identity: subject `synthetic-sync-verification`, email `synthetic-sync-verification@example.invalid`. It is separate from the owner's account and cannot appear in the owner's memberships.

| Check                                     | Result                                                                                                   |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| First page after bootstrap                | **VERIFIED**: `meta`, `pageIndex 0`, `done false`, a next token and a snapshot                           |
| Bounded page walk                         | **VERIFIED**: 13 pages until `done true`                                                                 |
| Pushed data                               | 2 learners, 1 subject, 10 marks                                                                          |
| Pulled data                               | 2 learners, 1 scheme, 1 subject, 10 marks, 1 audit; 0 finalizations/interventions/observations/risk rows |
| Duplicates or missing records             | None: counts match the push exactly                                                                      |
| Function registered on the dev deployment | **VERIFIED**                                                                                             |

**Limitation:** the CLI passes arguments through the Windows command line (about 8 KB), so a 1025-mark synthetic payload could not be pushed live from this shell. The >1024-field boundary is proven locally with `convex-test` (`convex/pull.test.ts`). A larger live dataset needs an authenticated app session, which is an owner action.

## 5. Staging frontend sequence (NOT run; needs approval)

1. Owner approves the staging update.
2. Build from the approved source commit:
   `MSYS_NO_PATHCONV=1 VITE_BASE_PATH=/MaSBA-staging/ VITE_GOOGLE_CLIENT_ID=<public client ID> VITE_CONVEX_URL=<development Convex URL> VITE_APP_RELEASE=staging-<commit> npx vite build --mode staging`
3. Verify: base path, manifest scope, service-worker scope, CSP with the exact Convex HTTPS and WSS origins (no wildcard), only the development host in the bundle, no production reference, no secrets, no learner data or test datasets.
4. Copy only the compiled `dist/` output to the staging repository's `site/` on the deployment branch. No source, docs or `.env`.
5. Record the source commit in the staging repository's `DEPLOYMENT.md`.
6. Push the deployment branch to the staging remote `main`.
7. Dispatch `pages.yml` in the staging repository.
8. The `github-pages-staging` environment approval must be completed by the owner's authenticated session. Do not remove the reviewer requirement.
9. Live verify: HTTPS, assets, manifest, worker scope, CSP, development host, release label, no 404s, update prompt.
10. Owner retests sign-in and the download.

## 6. Backend/frontend compatibility

The candidate staging frontend calls `sync:pullWorkspacePage` (confirmed in the compiled bundle) and the development backend now exposes it. The legacy `sync:pullWorkspace` remains available for older installed clients but still cannot return very large workspaces.

## 7. Rollback

- Frontend: redeploy the previous Pages artefact, or disable Pages for the staging repository.
- Backend functions are additive. Leaving `pullWorkspacePage` deployed is harmless for older clients. Do not delete data to roll back.
- Never roll back by clearing browser storage or removing pending operations.

## 8. Remaining risks

- The owner's actual outbox and conflict records have not been inspected; that needs their device.
- Google OAuth authorised origins are an external setting and were not changed.
- Single-record collaboration writes that do not bump a class revision may evade the snapshot fingerprint; per-record merge protection is the mitigation.
- A real browser kill mid-pull is covered by design and simulated tests, not a live test.
