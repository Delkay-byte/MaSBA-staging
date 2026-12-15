# Phase 10 report: staging repository, publication and live verification

**Date:** 15 December 2026
**Decision:** **STAGING PUBLISHED AND LIVE**
**Production deployment:** not authorised, not performed.

## 1. Repository and source

| Item                    | Value                                                          |
| ----------------------- | -------------------------------------------------------------- |
| Local branch            | `main`                                                         |
| Source commit published | `f0386fc4f8fe547e1483f30ba6d43e010cc0dfed`                     |
| Reported candidate      | `1247e39` (stale; the actual HEAD was `f0386fc`)               |
| Working tree            | Clean                                                          |
| GitHub identity         | `Delkay-byte`, authenticated with `repo` and `workflow` scopes |

The actual repository was authoritative, as instructed.

## 2. Staging repository

| Item              | Value                                                                                                                                                       |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository        | `https://github.com/Delkay-byte/MaSBA-staging`                                                                                                              |
| Visibility        | **Public** (deployment-only)                                                                                                                                |
| Reason            | The GitHub plan does not support Pages for private repositories (API returned HTTP 422). The owner approved the public deployment-only fallback.            |
| Contents          | Compiled static site (`site/`), one Pages workflow, `README.md`, `DEPLOYMENT.md`. **No application source, internal docs, credentials or learner records.** |
| Remote            | `staging` in the local repository                                                                                                                           |
| Branch pushed     | Local `staging-deploy` → remote `main`                                                                                                                      |
| Deployment commit | `dad47d3` (rebuilt after the base-path defect)                                                                                                              |

Source-to-build traceability is recorded in the staging repository's `DEPLOYMENT.md` (`f0386fc`).

## 3. Security audit before push

- Gitleaks on full local history and tracked files: **0 leaks**.
- `.env` was never committed (`git log -- .env` is empty).
- Only `.env.example` and `.env.staging.example` are tracked.
- The published `site/` contains no `CONVEX_DEPLOY_KEY`, `NEON_API_KEY`, Google client secret or real learner names.
- The public Google OAuth client ID and the development Convex URL are present as public client configuration, which is expected.

## 4. GitHub Pages and deployment

- Pages source: **GitHub Actions**, HTTPS enforced.
- Environment: `github-pages-staging` with `Delkay-byte` as required reviewer.
- Workflow: `.github/workflows/pages.yml` in the staging repository (manual dispatch).
- Run 1: `49467359351` (failed live verification because of the base-path defect).
- Run 2: `49467815355` (success).
- Deployment approved through the owner's authenticated GitHub session, after the owner's explicit publication authorisation.
- URL: **https://delkay-byte.github.io/MaSBA-staging/**

## 5. Defect found and fixed during live verification

The first publication loaded with 404s. Git Bash converted the environment value `/MaSBA-staging/` into a Windows path (`.../Program Files/Git/MaSBA-staging/`), so the manifest and asset URLs were wrong. The build was repeated with `MSYS_NO_PATHCONV=1` and republished. Verified afterwards:

- Manifest: `https://delkay-byte.github.io/MaSBA-staging/manifest.webmanifest`.
- Assets load from `/MaSBA-staging/assets/`.
- Service worker registered with scope `https://delkay-byte.github.io/MaSBA-staging/`.
- No JavaScript runtime errors (only the expected `frame-ancestors` meta warning).

## 6. Live application verification

| Check                                             | Status                                                                                         |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| HTTPS site loads with MaSBA branding              | **VERIFIED LIVE**                                                                              |
| Device-only mode ("Continue on this device")      | **VERIFIED LIVE**                                                                              |
| Offline-ready notice and service worker scope     | **VERIFIED LIVE**                                                                              |
| Onboarding welcome and skip                       | **VERIFIED LIVE**                                                                              |
| Help, Messages and Settings pages load            | **VERIFIED LIVE**                                                                              |
| No horizontal overflow at the agent browser width | **VERIFIED LIVE**                                                                              |
| Google sign-in button rendered (correct origin)   | **VERIFIED LIVE**                                                                              |
| Google sign-in completed on staging               | **OWNER ACTION REQUIRED**                                                                      |
| First-login provisioning on staging               | **OWNER ACTION REQUIRED**                                                                      |
| Marks entry and autosave on staging               | **OWNER ACTION REQUIRED**                                                                      |
| Offline restart on the live staging site          | **VERIFIED LOCALLY** (Playwright); network emulation is not available in the live browser tool |
| PWA installation on a phone                       | **OWNER ACTION REQUIRED**                                                                      |
| Authenticated DAST                                | **BLOCKED** until an authenticated staging session is captured                                 |
| Two-account collaboration on staging              | **OWNER ACTION REQUIRED**                                                                      |

## 7. Security scan of the live staging site

OWASP ZAP passive baseline against `https://delkay-byte.github.io/MaSBA-staging/`:

- **0 FAIL, 11 WARN, 57 PASS.**
- Warnings: header-only controls unavailable on GitHub Pages (anti-clickjacking, `X-Content-Type-Options`, HSTS, Permissions-Policy), caching notices for static assets, meta-delivered CSP, CORS `*` on public static files, informational SPA detection, and COEP omitted for Google Identity.
- No warning was suppressed. Full triage: `docs/security/DAST_SCOPE.md`.
- Authenticated active testing remains blocked without a captured authenticated session.

## 8. Local verification of the published build

The published build comes from `f0386fc`, which passed 143 unit/backend tests, 43 browser tests (9 environment-dependent skips), typecheck, Convex typecheck, lint, formatting and build in this session.

## 9. Remaining owner actions

1. Open the staging URL on the phone, install the PWA and complete phone acceptance (`docs/DEVICE_QA.md`).
2. Sign in on staging with both Google accounts in separate profiles and run the two-account collaboration sequence.
3. Capture an authenticated session for ZAP active testing if desired.
4. Teacher acceptance (`docs/release/TEACHER_ACCEPTANCE.md`).
5. Independent penetration test remains **DEFERRED** to 12 June 2027.
6. Production deployment remains unapproved.

## 10. Rollback

Redeploy the previous Pages artefact from the staging repository's deployment history, or disable Pages for `Delkay-byte/MaSBA-staging`. No production data is involved.
