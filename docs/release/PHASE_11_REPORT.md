# Phase 11 report: corrected staging publication and live verification

**Date:** 15 December 2026
**Decision:** **STAGING UPDATE PUBLISHED AND VERIFIED** for the deployment and static configuration.
**Google sign-in:** not claimed fixed. An authenticated sign-in on staging is still **OWNER ACTION REQUIRED**.
**Production:** **NO-GO**. Not deployed, not changed.

## 1. Approval and candidate

The owner explicitly approved pushing and publishing the corrected staging build, and explicitly included `858504b`.

| Item                                                    | Value                                                                                        |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Source repository                                       | Local `C:\Users\SAVIOUR\Documents\DScience\MaSBA`                                            |
| Source branch                                           | `main`                                                                                       |
| Source commit                                           | `858504bcdddbbc1ab8ae93c8f4cfe701580792d2`                                                   |
| Earlier expected commit                                 | `2819a67`; it is an ancestor of `858504b` (`git merge-base --is-ancestor` succeeded)         |
| Difference                                              | `858504b` adds the dialog focus fix and its tests                                            |
| Working tree before publication                         | Clean                                                                                        |
| Changes since the previously published source `f0386fc` | 68 files, +9850 / −296 lines, recorded in `docs/release/STAGING_DEFECT_RESOLUTION_REPORT.md` |

The candidate differs from the first expected hash only by the owner-requested focus fix. No unexpected change was found, so publication proceeded.

## 2. Pre-publication checks

| Check                                                             | Result                                                                                                          |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Actual HEAD and clean tree                                        | **VERIFIED**: `858504b`, clean                                                                                  |
| Complete candidate review                                         | **VERIFIED**: commits `7afaab0`, `2819a67`, `858504b`                                                           |
| Storage, vault, IndexedDB or Convex schema change since `f0386fc` | **NONE**. `SCHEMA_VERSION` is 1, local DB version 1, offline DB version 3. No destructive client migration.     |
| Production build                                                  | Passed                                                                                                          |
| Unit/backend tests                                                | **198 passed**, 31 files                                                                                        |
| Browser tests                                                     | **63 passed, 9 skipped, 0 failed**                                                                              |
| Typecheck / Convex typecheck                                      | Passed / Passed                                                                                                 |
| Lint / format                                                     | 0 problems / Passed                                                                                             |
| Dependency audit                                                  | exit 0; 4 moderate build-tool advisories                                                                        |
| Base path                                                         | `/MaSBA-staging/` in asset and manifest URLs                                                                    |
| Manifest                                                          | 200; `start_url` and `scope` `./`; standalone; four icons                                                       |
| Service-worker scope                                              | `https://delkay-byte.github.io/MaSBA-staging/`                                                                  |
| CSP Convex origins                                                | Exact `https://fast-meerkat-264.convex.cloud` and `wss://fast-meerkat-264.convex.cloud`; no wildcard for Convex |
| Backend                                                           | Development Convex deployment only; no `prod:` reference in the bundle                                          |
| Credentials and secrets                                           | None found in the compiled output                                                                               |
| Learner information or test datasets                              | None found in the compiled output                                                                               |
| Deployment contents                                               | Compiled static assets only; no source, internal docs, `.env` files or test data                                |
| Source-to-build traceability                                      | Recorded in the staging repository's `DEPLOYMENT.md`                                                            |

Google OAuth authorised origins are a Google account setting. They were not read or changed. The app is served from `https://delkay-byte.github.io`, and that origin must be authorised for the client ID. **OWNER ACTION REQUIRED** to confirm it if sign-in still fails.

## 3. Publication

| Item                       | Value                                                                                                                                         |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Destination                | `https://github.com/Delkay-byte/MaSBA-staging` (public, deployment-only)                                                                      |
| Remote                     | `staging`                                                                                                                                     |
| Branch pushed              | Local `staging-deploy` → remote `main`                                                                                                        |
| Staging deployment commit  | `0e9d1c76e381d03c540369e5effc228d7a52e5f6`                                                                                                    |
| Previous deployment commit | `dad47d3`                                                                                                                                     |
| GitHub Actions run         | `49562211731` (https://github.com/Delkay-byte/MaSBA-staging/actions/runs/49562211731)                                                         |
| Run conclusion             | **success**                                                                                                                                   |
| Pages environment          | `github-pages-staging`, required reviewer preserved                                                                                           |
| Environment approval       | Completed through the owner's authenticated GitHub session under this explicit approval; the reviewer requirement was not removed or weakened |
| Live URL                   | https://delkay-byte.github.io/MaSBA-staging/                                                                                                  |

Release label in the build: `staging-858504b`, visible in Settings → About.

## 4. Live verification

| #   | Check                                                           | Result                                                                                                                                                            |
| --- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Homepage loads over HTTPS                                       | **VERIFIED**                                                                                                                                                      |
| 2   | Branding and assets load                                        | **VERIFIED**; every asset returned 200                                                                                                                            |
| 3   | Manifest returns successfully                                   | **VERIFIED**; 200, standalone, icons present                                                                                                                      |
| 4   | Service worker registers with the correct scope                 | **VERIFIED**; scope `/MaSBA-staging/`                                                                                                                             |
| 5   | Correct CSP in the live response                                | **VERIFIED**; includes the exact Convex HTTPS and WSS origins, no Convex wildcard                                                                                 |
| 6   | Live bundle contains the corrected authentication configuration | **VERIFIED** for the CSP and the classified sign-in error messages. Sign-in itself is not verified.                                                               |
| 7   | Intended development Convex host                                | **VERIFIED**; only `https://fast-meerkat-264.convex.cloud`, no production reference                                                                               |
| 8   | PWA update behaviour                                            | **VERIFIED**; the previous service worker was active and the new one was waiting, so the in-app prompt decides when to activate. No cache or storage was cleared. |
| 9   | Unexpected 404s                                                 | **NONE**; no failed requests                                                                                                                                      |
| —   | Console                                                         | Only the expected `frame-ancestors` meta warning                                                                                                                  |
| —   | Horizontal overflow                                             | 0                                                                                                                                                                 |

The first live read served the previous cached bundle. A cache-bypassing reload showed the new deployment, and a cache-busted fetch confirmed the new HTML on the server. The deployment was already correct; the browser's old service worker was serving its precache. This is the intended update model, not a defect.

**Not verified:** an authenticated Google sign-in, account bootstrap, cloud sync, and any owner data on the staging origin. These require the owner's Google profile.

## 5. Existing owner data

- No browser data was accessed, cleared, overwritten, migrated or deleted.
- No PWA was uninstalled.
- No Convex data was reset or migrated.
- The new build has no IndexedDB schema change or destructive migration.
- The owner should keep their private backup and confirm the existing class and workbook after opening the update.

Recovery procedure: `docs/release/OWNER_DATA_PROTECTION.md`.

## 6. Remaining owner acceptance checks

1. Open the updated staging app and confirm the existing class and imported workbook are still present.
2. Sign in with Google and confirm the sign-in error is gone.
3. Retest on the phone: tutorial Next, notification panel, install prompt, learner sorting and gender filter, All Sections, Add Subject.
4. Correct any learner marked **Needs correction**.
5. Run the two-account collaboration acceptance.
6. Capture an authenticated session for DAST.
7. Complete teacher acceptance.
8. Independent penetration test remains **DEFERRED** to 12 June 2027.

## 7. Rollback

The owner's local records are not affected by a frontend rollback.

1. In the local repository, check out `staging-deploy` at `dad47d3` (the previous deployment) or revert `0e9d1c7`.
2. Push that commit to the staging remote `main`.
3. Dispatch `pages.yml` in `Delkay-byte/MaSBA-staging` and approve the `github-pages-staging` environment.
4. Alternatively, disable GitHub Pages for the staging repository.
5. Do **not** roll back by clearing the owner's browser storage. The installed service worker keeps working offline, and the update prompt activates whichever build is deployed.

## 8. Unambiguous status

**STAGING UPDATE PUBLISHED AND VERIFIED** for deployment, assets, manifest, service-worker scope, CSP, backend host and absence of secrets/test data.

**Google sign-in remains OWNER ACTION REQUIRED** and is not claimed fixed. Production remains **NO-GO**.
