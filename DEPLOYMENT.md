# Deployment metadata

| Field | Value |
|---|---|
| Source commit | d902db4c9a3fa59e97db722e968d13ec8c9f1f76 |
| Source branch | feature/phase-a-fixes |
| Build | `MSYS_NO_PATHCONV=1 VITE_BASE_PATH=/MaSBA-staging/ VITE_APP_RELEASE=staging-d902db4c npm run build -- --mode staging` from the isolated Phase A fixes worktree |
| Base path | `/MaSBA-staging/` |
| Backend | Development Convex deployment (dev:fast-meerkat-264, not production) |
| Data | Compiled static assets only; no learner data |
| Published | GitHub Pages via `.github/workflows/pages.yml` |
| Rollback | Redeploy the previous Pages artefact 3f541874, or disable Pages for this repository |

No backend deploy key, database credential, Google client secret or learner record is present in this repository. The public Google OAuth client ID and the Convex deployment URL are public configuration embedded in the client, as in any static web app.
