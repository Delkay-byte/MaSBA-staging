# Controlled staging deployment

**Status:** Prepared and built locally. **Not published.** Owner approval of this specific staging publication is required first.

## 1. Purpose

Provide an HTTPS staging PWA for the owner's physical-phone acceptance test and for authenticated security testing, using the existing **development** Convex deployment and synthetic records only.

## 2. Configuration separation

| Setting         | Production                             | Staging                                                      |
| --------------- | -------------------------------------- | ------------------------------------------------------------ |
| Frontend origin | `https://delkay-byte.github.io`        | Same GitHub Pages origin, staging path or staging repository |
| Backend         | Production Convex (does not exist yet) | Development Convex deployment                                |
| Base path       | `/MaSBA/` (repo name)                  | `/MaSBA-staging/` (proposed)                                 |
| Data            | Real learner records                   | **Synthetic only**                                           |
| Google client   | Same public OAuth client               | Same public OAuth client                                     |
| Sentry          | Optional, off without DSN              | Optional, off without DSN                                    |
| Deploy key      | Never in the bundle                    | Never in the bundle                                          |

The authorised OAuth origin is the origin (`https://delkay-byte.github.io`), not the path, so a staging subpath needs no new Google client.

## 3. Recommended staging topology

GitHub Pages serves one site per repository. Two supported options:

1. **Recommended: a separate staging repository** (for example `MaSBA-staging`) with its own Pages site and the `github-pages-staging` environment. It keeps staging artefacts and history apart from production.
2. Same repository with a staging sub-path. This requires the Pages artefact to contain the `MaSBA-staging/` directory and is easier to misconfigure.

The prepared workflow `/.github/workflows/pages-staging.yml` works with either, because the base path comes from the `STAGING_BASE_PATH` repository variable.

## 4. Required repository variables

| Variable                | Purpose                                                          |
| ----------------------- | ---------------------------------------------------------------- |
| `STAGING_BASE_PATH`     | For example `/MaSBA-staging/`                                    |
| `VITE_GOOGLE_CLIENT_ID` | Public OAuth client ID                                           |
| `VITE_CONVEX_URL`       | Development Convex URL (`https://fast-meerkat-264.convex.cloud`) |

Required environment: `github-pages-staging` with the owner as required reviewer.
Required Pages setting: **Source: GitHub Actions**.

Never add `CONVEX_DEPLOY_KEY`, `NEON_API_KEY` or any backend secret as a frontend variable.

## 5. Local staging build (completed)

```bash
GOOGLE=$(awk -F= '/^VITE_GOOGLE_CLIENT_ID=/{print $2}' .env)
CONVEX=$(awk -F= '/^VITE_CONVEX_URL=/{print $2}' .env.local)
VITE_BASE_PATH=/MaSBA-staging/ VITE_GOOGLE_CLIENT_ID="$GOOGLE" \
VITE_CONVEX_URL="$CONVEX" VITE_APP_RELEASE=staging-local \
npx vite build --mode staging
```

Verified in the local artefact:

- Asset URLs use `/MaSBA-staging/`.
- Manifest `start_url` and `scope` are relative (`./`), so they resolve under the staging path.
- The service worker precached 19 entries.
- The development Convex host is present.
- `CONVEX_DEPLOY_KEY` and `NEON_API_KEY` are absent by name and value.
- The public Google client ID and Convex URL are present, which is expected.

## 6. Proposed publication commands (do not run yet)

After the owner approves staging publication and the staging repository/environment exists:

```bash
git push -u staging main          # only with explicit owner approval
gh workflow run pages-staging.yml --repo <owner>/<staging-repo> --ref main
gh run watch --repo <owner>/<staging-repo>
```

Then approve the `github-pages-staging` environment deployment in the GitHub UI.

## 7. Pre-publication checklist

- [ ] Owner approves this staging publication specifically.
- [ ] Staging repository or sub-path decided.
- [ ] Repository variables set.
- [ ] `github-pages-staging` environment created with the owner as reviewer.
- [ ] Pages enabled with GitHub Actions as the source.
- [ ] Development Convex deployment healthy (`npx convex dev --once`).
- [ ] Synthetic teacher account available.
- [ ] No production data or production Convex reference in the bundle.
- [ ] Gitleaks, Semgrep, typecheck, tests and build pass.

## 8. Rollback

Redeploy the previous staging artefact, or disable the staging Pages site. No production data is involved.

## Phase 6 readiness

| Item                  | Value                                                                                                                             |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Branch                | `main`                                                                                                                            |
| Commit                | The commit that contains this document (see `git log -1`).                                                                        |
| Workflow              | `.github/workflows/pages-staging.yml` (manual dispatch only)                                                                      |
| Environment           | `github-pages-staging` with the owner as required reviewer                                                                        |
| Proposed URL          | `https://delkay-byte.github.io/MaSBA-staging/` if a sub-path artefact is used, or the Pages URL of a dedicated staging repository |
| Backend               | Development Convex deployment only                                                                                                |
| Data                  | Synthetic only                                                                                                                    |
| Required variables    | `STAGING_BASE_PATH`, `VITE_GOOGLE_CLIENT_ID`, `VITE_CONVEX_URL`                                                                   |
| Required Google setup | The origin `https://delkay-byte.github.io` is already authorised. No new client.                                                  |

### Local staging build verification (Phase 6)

The staging build was produced with `VITE_BASE_PATH=/MaSBA-staging/`, the development Convex URL and the public Google client ID. It verified:

- Asset URLs under `/MaSBA-staging/`.
- Relative manifest `start_url` and `scope`.
- Service-worker precache of 19 entries.
- The development Convex host present.
- `CONVEX_DEPLOY_KEY` and `NEON_API_KEY` absent by name and value.

### Rollback

Redeploy the previous staging artefact from the Pages deployment history, or disable the staging Pages site. No production data is involved.

### Staging publication request (not yet approved)

> Please approve publishing the prepared staging build to the `github-pages-staging` environment. This publishes synthetic data only, uses the development Convex backend, and does not touch production. Reply with explicit approval and I will run the workflow.

Staging approval is separate from production deployment approval.
