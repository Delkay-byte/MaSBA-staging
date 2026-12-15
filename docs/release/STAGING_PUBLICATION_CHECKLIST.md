# Staging publication checklist

**Status:** Candidate verified locally. **NOT PUBLISHED.** Owner approval required.

## 1. What would be published

| Item            | Value                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------- |
| Source          | `main` at the latest Phase 9 commit (see `git log -1`; the baseline before Phase 9 was `6b7c9d9`) |
| Workflow        | `.github/workflows/pages-staging.yml` (manual dispatch only)                                      |
| Environment     | `github-pages-staging`, owner as required reviewer                                                |
| Hosting         | GitHub Pages, HTTPS → `https://delkay-byte.github.io/MaSBA-staging/`                              |
| Repository      | **`Delkay-byte/MaSBA-staging`** (does not exist yet; owner must create it or confirm access)      |
| Backend         | Development Convex deployment only (`fast-meerkat-264.convex.cloud`)                              |
| Data            | Synthetic only                                                                                    |
| Google OAuth    | Existing public client; origin `https://delkay-byte.github.io` already authorised                 |
| Frontend config | `STAGING_BASE_PATH`, `VITE_GOOGLE_CLIENT_ID`, `VITE_CONVEX_URL` repository variables              |

## 2. What would NOT change

- Production Convex deployment (does not exist).
- Paid billing.
- Repository permissions or connected accounts.
- The production Pages site.
- Any real learner data.

## 3. Pre-publication checks (completed locally)

- [x] Staging build succeeds with the current commit.
- [x] Asset paths use `/MaSBA-staging/`.
- [x] Manifest `start_url` and `scope` are relative (`./`).
- [x] Service worker precaches 19 static assets only; no learner data or API responses.
- [x] Development Convex host present in the bundle.
- [x] `CONVEX_DEPLOY_KEY` absent by name and value.
- [x] `NEON_API_KEY` absent by name and value.
- [x] Public Google client ID present, as expected.

## 4. Required GitHub configuration

1. Create the `github-pages-staging` environment with the owner as required reviewer.
2. Enable Pages with **Source: GitHub Actions**.
3. Set repository variables `STAGING_BASE_PATH`, `VITE_GOOGLE_CLIENT_ID` and `VITE_CONVEX_URL`.
4. Ensure no backend secret is added as a frontend variable.

## 5. Publication commands (do not run yet)

```bash
git push -u origin main
gh workflow run pages-staging.yml --ref main
gh run watch
```

Then approve the `github-pages-staging` environment deployment in the GitHub UI.

## 6. Post-publication smoke test

1. Open the staging URL over HTTPS.
2. Confirm the app shell and manifest load and install is offered.
3. Sign in with the synthetic teacher account.
4. Create a synthetic class, learner and subject.
5. Enter marks, reload, and confirm they persist.
6. Connect Drive and create one backup with synthetic data.
7. Run an authenticated ZAP baseline against the staging URL.
8. Confirm no production host appears in the network log.

## 7. Rollback

Redeploy the previous Pages artefact from deployment history, or disable the staging Pages site. No production data is involved.

## 8. Approval request

> Please approve publishing the prepared MaSBA staging build to the `github-pages-staging` environment. It will be served over HTTPS from GitHub Pages, use the development Convex backend, contain synthetic data only, and will not touch production, billing or repository permissions. Reply with explicit approval and I will run the workflow.

## Publication result - 15 December 2026

**PUBLISHED.** The owner approved staging publication in Phase 10.

- Repository: `https://github.com/Delkay-byte/MaSBA-staging` (public, deployment-only).
- URL: **https://delkay-byte.github.io/MaSBA-staging/**
- Environment: `github-pages-staging` with the owner as reviewer.
- Workflow run: `49467815355` (success).
- Published source commit: `f0386fc` (recorded in `DEPLOYMENT.md`).
- Visibility: public because the GitHub plan does not allow Pages for private repositories.
- Rollback: redeploy the previous artefact or disable Pages.
