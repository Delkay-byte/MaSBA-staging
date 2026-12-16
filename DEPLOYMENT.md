# Deployment metadata

| Field | Value |
|---|---|
| Source commit | 719646299c9de3f75a41cab530666a79fa56a717 |
| Source branch | main |
| Build | `vite build --mode staging` from the verified local source |
| Base path | `/MaSBA-staging/` |
| Backend | Development Convex deployment (not production) |
| Data | Compiled static assets only; no learner data |
| Published | GitHub Pages via `.github/workflows/pages.yml` |
| Rollback | Redeploy the previous Pages artefact, or disable Pages for this repository |

No backend deploy key, database credential, Google client secret or learner record is present in this repository. The public Google OAuth client ID and the Convex deployment URL are public configuration embedded in the client, as in any static web app.
