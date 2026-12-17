# Deployment metadata

| Field | Value |
|---|---|
| Source commit | 23b7c9fa928ec8e8f8750001f2daa592f389021c |
| Source branch | feature/phase-a-usability |
| Build | MSYS_NO_PATHCONV=1 VITE_BASE_PATH=/MaSBA-staging/ VITE_APP_RELEASE=staging-23b7c9fa npm run build from the isolated Phase A worktree |
| Base path | /MaSBA-staging/ |
| Backend | Development Convex deployment (dev:fast-meerkat-264, not production) |
| Data | Compiled static assets only; no learner data |
| Published | GitHub Pages via .github/workflows/pages.yml |
| Rollback | Redeploy the previous Pages artefact c65b4a6, or disable Pages for this repository |

No backend deploy key, database credential, Google client secret or learner record is present in this repository. The public Google OAuth client ID and the Convex deployment URL are public configuration embedded in the client, as in any static web app.
