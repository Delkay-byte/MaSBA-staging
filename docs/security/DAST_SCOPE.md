# Authorised DAST and API security scope

**Document ID:** MaSBA-DAST-SCOPE
**Version:** 1.0
**Date:** 14 December 2026
**Owner:** BloomCore Technologies
**Status:** Internal passive baseline prepared and executed locally. Authenticated active testing and an independent assessment remain release gates.

## 1. Authorised targets

| Target                                           | Type                                                                                                     | Authorisation                                 |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `http://127.0.0.1:5173`                          | Local Vite development frontend                                                                          | Owner authorised local development testing.   |
| Development Convex deployment `fast-meerkat-264` | Backend used only with synthetic identities created in `convex-test` and the owner's development account | Owner authorised development deployment only. |
| Local JSON/CSV exports                           | Generated from synthetic records                                                                         | Authorised.                                   |

## 2. Explicit exclusions

- Convex provider infrastructure, management plane and any host other than the named development deployment.
- Google Identity, Google Drive and Google APIs.
- GitHub infrastructure and the deployed GitHub Pages site (not deployed).
- Denial-of-service, volumetric load, credential stuffing against real accounts, and destructive writes.
- Real learner data. Only synthetic records are used.

## 3. Stop conditions

Stop immediately on: unexpected writes to a non-development deployment, a request to a third-party host, a 5xx rate above 1% during passive checks, owner instruction, or any sign that a target is outside this scope.

## 4. Test catalogue

| Area                                                       | Method                                                                                              | Status                                                  |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Missing security headers, cookie flags, passive disclosure | OWASP ZAP baseline, passive rules                                                                   | Executed against local frontend; see findings register. |
| Authentication enforced on every backend function          | `convex-test` unauthenticated and cross-user tests                                                  | Passed.                                                 |
| Class/subject IDOR and BOLA                                | `convex-test` cross-user tests                                                                      | Passed.                                                 |
| Invitation acceptance and revocation                       | `convex-test` and `collab.test.ts`                                                                  | Passed.                                                 |
| Stale revision, replay and duplicate operation IDs         | `convex-test` sync and collab tests                                                                 | Passed.                                                 |
| Input validation and size limits                           | Workspace parser and mark validation tests                                                          | Passed.                                                 |
| Error leakage                                              | Error message assertions in store and backend tests                                                 | Passed.                                                 |
| Export and backup permissions                              | Backend authorisation and local backup tests                                                        | Passed.                                                 |
| Concurrency on the same and different records              | `collab.test.ts`                                                                                    | Passed.                                                 |
| Active authenticated ZAP scan                              | Requires a stable staging deployment and test accounts                                              | **BLOCKED** — owner must authorise staging.             |
| Rate limiting abuse test                                   | Convex platform controls are provider-managed; no product endpoint exposes an unauthenticated write | Partially addressed; documented.                        |

## 5. Evidence rule

A scan result is evidence only for the target and time recorded. Automated scans are not an independent penetration test. Findings, retests and residual risks are recorded in `docs/security/SECURITY_FINDINGS.md`.

## Phase 4 executed evidence

- Target: local production build served by `vite preview` at `http://host.docker.internal:4173`, plus the Vite dev server at `:5173`.
- Tool: OWASP ZAP baseline (passive rules plus spider) in the pinned local container image.
- Result, production build: **0 FAIL, 1 WARN (Non-Storable Content), 67 PASS**.
- Result, dev server: 0 FAIL, 10 WARN, 58 PASS (development headers and unminified modules).
- Report: `docs/security/masba-zap-preview-report.html`, `docs/security/masba-zap-report.html`.
- Authenticated active testing: **NOT RUN**. It needs an approved staging deployment and test accounts with Google sign-in.
