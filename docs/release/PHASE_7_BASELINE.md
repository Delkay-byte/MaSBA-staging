# Phase 7 baseline

**Date:** 14 December 2026
**Purpose:** Record the verified starting state before any Phase 7 change.

## 1. Repository

| Item                 | Verified value                             |
| -------------------- | ------------------------------------------ |
| Branch               | `main`                                     |
| HEAD                 | `41eebf44d1ec146e494a8a978a5b61e0f17eff0b` |
| Working tree         | Clean (`git status --short` empty)         |
| Remotes              | None configured                            |
| Latest local commits | `41eebf4`, `7d6aac1`, `a19660c`, `d203043` |

The Phase 6 report matches the actual repository. No discrepancy.

## 2. Deployment state

- Development Convex deployment configured (`dev/saviour-amegayie`, host `fast-meerkat-264.convex.cloud`).
- No production Convex deployment.
- No staging publication.
- No GitHub push, merge or permission change.
- No paid billing.

## 3. Environment files (names only)

- `.env`: `VITE_GOOGLE_CLIENT_ID`, `CONVEX_DEPLOYMENT`, `VITE_CONVEX_URL`, `CONVEX_DEPLOY_KEY`, `NEON_API_KEY`.
- `.env.local`: `CONVEX_DEPLOYMENT`, `VITE_CONVEX_URL`, `VITE_CONVEX_SITE_URL`.
- `.env.example` and `.env.staging.example`: public placeholders only.
- All are Git-ignored except the two examples. Neon is not used by MaSBA.

## 4. Verified capabilities carried into Phase 7

- 137 unit/backend tests and 40 browser tests passed at Phase 6 close.
- Lint, typecheck, Convex typecheck, formatting and build passed.
- Semgrep 0 findings; Gitleaks 0 leaks; dependency audit exit 0 at high severity.
- ZAP production-build baseline: 0 FAIL, 7 WARN, 61 PASS. In Phase 5 triage every warning was header-only, informational, or COEP deliberately omitted for Google Identity.
- Google Drive real-account backup, upload, listing, download and restore were verified in Phase 4.
- Tutorials, design-system refinements, staging workflow and k6 suite exist.
- Observability exception approved by the owner on 14 December 2026.
- Independent penetration test deferred by the owner to 12 June 2027.

## 5. Open items at baseline

| Item                           | Status                    | Notes                                                                      |
| ------------------------------ | ------------------------- | -------------------------------------------------------------------------- |
| k6 collaboration load test     | **BLOCKED**               | No authenticated JSON function endpoint and no short-lived synthetic token |
| Authenticated DAST             | **BLOCKED**               | Staging not published; no second authenticated account                     |
| Live two-account collaboration | **OWNER ACTION REQUIRED** | Second Google test identity                                                |
| Drive token expiry/revocation  | **OWNER ACTION REQUIRED** | Needs real consent/revocation gesture                                      |
| Staging publication            | **OWNER ACTION REQUIRED** | Explicit approval required                                                 |
| Phone acceptance               | **OWNER ACTION REQUIRED** | Physical device after staging                                              |
| Teacher acceptance             | **OWNER ACTION REQUIRED** | Wife and selected teachers                                                 |
| Independent penetration test   | **DEFERRED**              | 12 June 2027, owner decision                                               |
| Production deployment          | **BLOCKED**               | Not requested or approved                                                  |

## 6. Scope rule

Phase 7 is closure work. No new product features. No owner-controlled action is performed in this phase without separate approval.
