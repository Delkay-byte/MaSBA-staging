# GitHub Pages Deployment

**Current state:** deployment is prepared, **not performed**. Do not run the deploy workflow until the owner explicitly approves it.

## 1. What will be deployed

A static Vite PWA build (`dist/`) served from GitHub Pages. The artifact contains no backend credential or database secret. The public Convex deployment URL and Google OAuth client ID are compiled into the frontend (they are not secrets).

## 2. Prerequisites

- A GitHub repository containing this project (private recommended).
- Repository owner permission.
- Convex backend deployed first: see `CONVEX_SETUP.md`.
- Google OAuth client configured: see `GOOGLE_CLOUD_SETUP.md`.
- The owner's explicit deployment approval.
- GitHub Pages enabled with **Source: GitHub Actions**.

## 3. Repository configuration

### 3.1 Variable

In **Settings → Secrets and variables → Actions → Variables**, add:

| Name                    | Value                                 | Why variable, not secret                              |
| ----------------------- | ------------------------------------- | ----------------------------------------------------- |
| `VITE_GOOGLE_CLIENT_ID` | `xxxxxxxx.apps.googleusercontent.com` | OAuth client IDs are public by design.                |
| `VITE_CONVEX_URL`       | `https://<deployment>.convex.cloud`   | Deployment URLs are public locators, not credentials. |

Do not add an OAuth client secret. MaSBA never uses one.

### 3.2 Environment protection

Create an environment named `github-pages` under **Settings → Environments** and add the owner as a **required reviewer**. The deploy job then waits for approval.

### 3.3 Pages

**Settings → Pages → Build and deployment → Source: GitHub Actions.**

## 4. Workflows

| Workflow                      | Trigger                              | Purpose                                                                            |
| ----------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------- |
| `.github/workflows/ci.yml`    | Pull request, push to `main`, manual | Format, lint, typecheck, unit tests, build, npm audit, pinned gitleaks, Playwright |
| `.github/workflows/pages.yml` | Manual dispatch only                 | Builds with the correct base path and deploys after environment approval           |

Project-site base path is set from the repository name:

```yaml
env:
  VITE_BASE_PATH: /${{ github.event.repository.name }}/
```

If a custom domain or user site serves from the root, set `VITE_BASE_PATH: /` instead.

## 5. Publish steps (owner approval required)

1. Confirm all CI checks pass on the selected commit.
2. Confirm the Google client ID and Convex URL variables exist.
3. Confirm the OAuth client allows the origin `https://<owner>.github.io`.
4. In GitHub: **Actions → Deploy MaSBA to GitHub Pages → Run workflow**, choose the branch and run.
5. Approve the `github-pages` environment deployment.
6. Open `https://<owner>.github.io/<repository>/`.
7. Verify: welcome screen, Google sign-in, cloud sync status, workbook import, mark entry and saved badge, Results, Intelligence, offline reload, and a backup download/restore.
8. Record the deployed commit and verification result.

No command in this document has been executed against a GitHub remote.

## 6. Expected URL and routing

- Project site: `https://<owner>.github.io/<repository>/`.
- Hash routes: `.../<repository>/#/marks`. Refreshing a hash route returns the same `index.html`, so GitHub Pages' lack of SPA rewrites does not break navigation.
- If the page loads blank, the base path is almost certainly wrong. Vite assets will request `/<repository>/assets/...` when correctly built.

## 7. Security headers and CSP

GitHub Pages does not provide custom response headers for this setup. MaSBA therefore:

- injects a restrictive CSP `<meta>` tag at build time;
- forbids inline scripts and inline event handlers;
- runs the clickjacking frame-buster from an external file;
- ships no source maps.

There is no HSTS/header-level CSP control at the origin. The CSP meta tag does not support `frame-ancestors`; the external frame-buster is the clickjacking control.

## 8. Rollback

- Re-run the deploy workflow from the last known-good commit, or revert the bad commit and redeploy.
- GitHub environment deployment history shows what was published.
- Learner data lives in Convex and optional Drive backups, not in the static deployment, so a frontend rollback does not roll back data. Do not restore data unless a data incident is confirmed.

## 9. Troubleshooting

| Symptom                       | Likely cause                             | Fix                                             |
| ----------------------------- | ---------------------------------------- | ----------------------------------------------- |
| Blank page, 404 on assets     | Wrong `VITE_BASE_PATH`                   | Set `/<repo>/`, rebuild                         |
| Google popup: origin mismatch | Missing authorized JavaScript origin     | Add `https://<owner>.github.io` in Google Cloud |
| Google popup: access blocked  | Test user not added / consent screen     | Add the teacher, or publish the app             |
| Cloud sync says `local-only`  | `VITE_CONVEX_URL` missing                | Add the variable and rebuild                    |
| Convex says Unauthenticated   | OIDC audience mismatch                   | Set `GOOGLE_CLIENT_ID` on the deployment        |
| `403` from Drive              | Drive API not enabled or wrong account   | Enable API, check account                       |
| Marks not saving              | Token expired or network                 | Reconnect, retry                                |
| Wrong app appears on the URL  | Another deployment on the same host/path | Check repository Pages settings                 |

## 10. What remains an owner action

- Approve deployment.
- Deploy Convex and configure Google Cloud and both public variables.
- Confirm school approval for real learner data.
- Decide whether the repository and Pages site should be private (GitHub Pages visibility follows plan/permissions; the site itself must not expose learner data because none is served).

## Deployment gate

No frontend deployment has been performed. Before publishing, the owner must approve release, configure repository variables `VITE_GOOGLE_CLIENT_ID` and `VITE_CONVEX_URL`, and decide whether to set `VITE_SENTRY_DSN`. Do not activate billing or change repository permissions as part of deployment.
