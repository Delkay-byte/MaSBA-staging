# Deployment metadata

| Field | Value |
|---|---|
| Source commit | f8d4f80dc1c95f0655a89e8017f52903cfb9a819 |
| Source branch | main |
| Build | `vite build --mode staging` from the verified local source |
| Base path | `/MaSBA-staging/` |
| Backend | Development Convex deployment (not production) |
| Data | Compiled static assets only; no learner data |
| Published | GitHub Pages via `.github/workflows/pages.yml` |
| Rollback | Redeploy the previous Pages artefact, or disable Pages for this repository |

No backend deploy key, database credential, Google client secret or learner record is present in this repository. The public Google OAuth client ID and the Convex deployment URL are public configuration embedded in the client, as in any static web app.
