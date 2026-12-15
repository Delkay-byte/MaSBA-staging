# Sync fix staging publication

**Date:** 15 December 2026
**Decision:** **STAGING UPDATE PUBLISHED AND VERIFIED** for the deployment and static configuration.
**Owner workspace sync:** **not claimed**. The owner will export their recovery file and inspect their records first.
**Production:** **NO-GO**. Not deployed, not changed.

## 1. Candidate

| Item                            | Value                                                            |
| ------------------------------- | ---------------------------------------------------------------- |
| Source branch                   | `main`                                                           |
| Source commit                   | `f8d4f80dc1c95f0655a89e8017f52903cfb9a819`                       |
| Previous sync fix               | `82ded3b`                                                        |
| Working tree before publication | Clean                                                            |
| Development Convex deployment   | `dev/saviour-amegayie` (`https://fast-meerkat-264.convex.cloud`) |

The owner's approval message spelled the deployment `dev/saviour-ameygayie`. The actual CLI-reported deployment is `dev/saviour-amegayie`; it is the same development deployment, confirmed by the CLI banner.

## 2. Pre-publication checks

| Check                                             | Result                                                                                                      |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| HEAD is `f8d4f80`                                 | **VERIFIED**                                                                                                |
| `sync:pullWorkspacePage` available on development | **VERIFIED**: returned the `meta` page with snapshot and next token                                         |
| Frontend calls the matching function              | **VERIFIED** in the compiled bundle (`sync:pullWorkspacePage`, not the legacy query)                        |
| CSP Convex origins                                | Exact `https://fast-meerkat-264.convex.cloud` and `wss://fast-meerkat-264.convex.cloud`; no Convex wildcard |
| Base path                                         | `/MaSBA-staging/`                                                                                           |
| Service-worker scope                              | `/MaSBA-staging/`                                                                                           |
| Production backend or credentials                 | None. No `prod:` reference                                                                                  |
| Secrets in the bundle                             | None                                                                                                        |
| Synthetic test records in the bundle              | None                                                                                                        |
| Destructive local-data migration                  | None. `SCHEMA_VERSION` 1, local DB 1, offline DB 3 unchanged                                                |
| Recovery Export and Restore Recovery included     | **VERIFIED** in the bundle                                                                                  |
| Format, lint, typecheck, Convex typecheck         | Passed                                                                                                      |
| Unit/backend tests                                | **226 passed**, 35 files                                                                                    |
| Dependency audit                                  | exit 0; 4 moderate build-tool advisories                                                                    |

Build command (development backend only):

```
MSYS_NO_PATHCONV=1 VITE_BASE_PATH=/MaSBA-staging/ \
VITE_GOOGLE_CLIENT_ID=<public client ID> \
VITE_CONVEX_URL=<development Convex URL> \
VITE_APP_RELEASE=staging-f8d4f80 \
npx vite build --mode staging
```

## 3. Publication

| Item                       | Value                                                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Destination                | `Delkay-byte/MaSBA-staging`, remote `main`                                                                        |
| Branch pushed              | Local `staging-deploy` → remote `main`                                                                            |
| Staging deployment commit  | `648788f`                                                                                                         |
| Previous deployment commit | `0e9d1c7`                                                                                                         |
| GitHub Actions run         | `49626326862` (https://github.com/Delkay-byte/MaSBA-staging/actions/runs/49626326862)                             |
| Run conclusion             | **success**                                                                                                       |
| Pages environment          | `github-pages-staging`, required reviewer preserved                                                               |
| Environment approval       | Completed through the owner's authenticated session under this approval; the reviewer requirement was not removed |
| Live URL                   | https://delkay-byte.github.io/MaSBA-staging/                                                                      |

The deployed repository contains compiled static assets only. `DEPLOYMENT.md` records source commit `f8d4f80`.

## 4. Live verification

| #   | Check                              | Result                                                                                                                                                                                                                                                         |
| --- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Homepage and assets load           | **VERIFIED**; all assets 200                                                                                                                                                                                                                                   |
| 2   | Manifest and service worker        | **VERIFIED**; manifest 200 with `./` scope, worker scope `/MaSBA-staging/`                                                                                                                                                                                     |
| 3   | Development Convex host            | **VERIFIED**; only `https://fast-meerkat-264.convex.cloud`                                                                                                                                                                                                     |
| 4   | Paginated sync function referenced | **VERIFIED**                                                                                                                                                                                                                                                   |
| 5   | CSP                                | **VERIFIED**; exact HTTPS and WSS origins, no wildcard                                                                                                                                                                                                         |
| 6   | Recovery Export accessible         | **VERIFIED**; both **Recovery export** and **Restore recovery** are present on Archives                                                                                                                                                                        |
| 7   | Recovery export contents           | **VERIFIED** in the agent browser: a valid `MaSBA-recovery` JSON with `workspace`, `operations`, `conflicts` and `syncMetadata`; manifest counts and `credentials: false`; no token-like strings. Counts were zero there because it is not the owner's device. |
| 8   | 404s and console errors            | **NONE**; only the expected `frame-ancestors` meta warning                                                                                                                                                                                                     |

PWA update behaviour was verified through the normal flow: update check, waiting worker, activation and reload. No cache or storage was cleared. The first live read served the previous precached bundle, which is the intended update model.

**Not verified:** an authenticated Google sign-in, the owner's workspace pull, and the owner's pending operations. These need the owner's account and device.

## 5. Owner data

- No owner IndexedDB, vault, outbox or conflict record was accessed, cleared, overwritten or migrated.
- No Convex database was reset or replaced.
- The development deployment received only a synthetic verification account and its synthetic records in the previous preparation step. This publication changed no backend data.
- The new build has no schema change or destructive migration.

## 6. Remaining owner actions

1. Open the updated app and run **Archives → Recovery export**. Keep the file private.
2. Record the counts and the resolved conflict count in Settings → Cloud sync.
3. Confirm the class, learners, subjects and marks.
4. Retry the download. If a conflict appears, compare values before choosing.
5. Confirm the pending operations are reconciled.

## 7. Rollback

Redeploy the previous Pages artefact (`0e9d1c7`) from the staging deployment history, or disable Pages for the staging repository. Never clear the owner's browser storage. The development backend functions are additive and harmless to older clients.

## 8. Status

**STAGING UPDATE PUBLISHED AND VERIFIED** for deployment, assets, manifest, service-worker scope, CSP, backend host, paginated pull reference and recovery export availability.

Production remains **NO-GO**.
