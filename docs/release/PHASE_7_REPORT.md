# Phase 7 report

**Date:** 14 December 2026
**Decision:** **NO-GO** for production learner records.

## 1. Repository

| Item                  | Value                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------- |
| Branch                | `main`                                                                                      |
| HEAD at start         | `41eebf44d1ec146e494a8a978a5b61e0f17eff0b`                                                  |
| Working tree at start | Clean                                                                                       |
| Remotes               | None                                                                                        |
| Phase 7 changes       | Documentation and k6 script parameterisation only; see the commit that contains this report |
| Remote action         | **None.** No push, merge, publication, deployment or permission change                      |

The Phase 6 report matched the actual repository.

## 2. Changes made

- Added `docs/release/`: baseline, release register, owner actions, staging checklist, authenticated DAST plan, production deployment plan, teacher acceptance, k6 report and this report.
- Updated `docs/RELEASE_READINESS.md`, `docs/DEVICE_QA.md`, `docs/testing/TEST_ACCOUNTS.md` and `docs/security/SECURITY_FINDINGS.md`.
- Added `VUS`/`DURATION` overrides to `tests/k6/smoke.js` so the static baseline can be staged.
- No application code change was needed. Earlier phases had already fixed the defects found in collaboration, offline storage, backup restore and print.

## 3. Tests and results

| Check                                    | Result                                               |
| ---------------------------------------- | ---------------------------------------------------- |
| `npm test`                               | 137 passed, 23 files                                 |
| `npx playwright test`                    | 40 passed, 8 skipped (environment-dependent)         |
| `npm run typecheck` / `typecheck:convex` | Passed                                               |
| `npm run lint`                           | 0 problems                                           |
| `npm run format:check`                   | Passed                                               |
| `npm run build`                          | Passed, PWA precache 19 static entries               |
| `npm audit --audit-level=high`           | exit 0; 3 moderate build-tool advisories accepted    |
| Semgrep                                  | 0 findings, 129 files                                |
| Gitleaks 8.30.1                          | 0 leaks in history and tracked files                 |
| ZAP passive baseline                     | 0 FAIL, 7 WARN, 61 PASS, all triaged                 |
| k6 static smoke                          | 1 VU: p95 8.21 ms, 0% failed                         |
| k6 static small/normal                   | 5 VUs: p95 20.76 ms; 10 VUs: p95 15.24 ms; 0% failed |
| k6 collaboration                         | **NOT RUN**                                          |

## 4. Security findings and dispositions

- No new critical or high-severity code finding.
- ZAP warnings: header-only controls unavailable on GitHub Pages, informational caching/SPA notices, and COEP deliberately omitted for Google Identity. Documented, not suppressed.
- Authenticated DAST: **BLOCKED** (no staging target, no second authenticated identity).
- Independent penetration test: **DEFERRED** by owner to 12 June 2027.

## 5. k6 scenarios actually executed

Only the static frontend smoke test at 1, 5 and 10 virtual users. The collaboration scripts are written and syntax-checked but were not executed. See `docs/release/K6_REPORT.md`.

## 6. Verified locally

- Marks autosave, raw-draft recovery, offline restart, conflict and rejection handling.
- Backend authorisation, incremental collaboration, idempotency, revocation and snapshot protection.
- Backup validation and restore compatibility.
- Staging candidate base path, manifest scope, service-worker contents and secret absence.
- Lint, types, tests, build, SAST, secret scan and passive ZAP.

## 7. Verified against live services

- Development Convex deployment: functions deployed, unauthenticated calls rejected.
- Google Drive in Phase 4: consent, upload, listing, download and restore with the owner's real account.

Not verified live in Phase 7: Drive token expiry, revocation, reconnect and retry; two-account collaboration.

## 8. Owner-dependent items

1. Explicit approval to publish staging.
2. Second Google test identity.
3. Drive expiry/revocation retest.
4. Physical phone acceptance.
5. Teacher acceptance.
6. Independent penetration test (deferred to 12 June 2027).
7. Production deployment approval.

Exact steps: `docs/release/OWNER_ACTIONS.md`.

## 9. Independent penetration-test deferral and policy

The BloomCore security standard treats independent assessment as a production assurance requirement. The owner has formally deferred it to **12 June 2027** with a documented risk acceptance. The deferral is compatible with the owner's governance only because the owner accepted the residual risk in writing; it remains an outstanding independent validation and is not evidence of security. Production learner data should not be used without the owner acknowledging that residual risk.

## 10. Remaining actions before real learner records

1. Publish staging with explicit approval.
2. Complete authenticated DAST against staging.
3. Complete live two-account collaboration and Drive expiry/revocation.
4. Pass physical-phone acceptance.
5. Pass teacher acceptance and fix critical/high usability defects.
6. Create and verify the production Convex deployment and configuration.
7. Record the owner's residual-risk acceptance for the deferred independent assessment.

## Decision

**NO-GO.** Gates 4, 6, 7, 8, 9 and 11 in `docs/release/RELEASE_REGISTER.md` are not yet satisfied. Local engineering evidence is strong, but production use with real learner records is not justified until the owner-dependent acceptance and security gates pass.
