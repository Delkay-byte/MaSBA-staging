# Release Readiness — Phase 3

**Date:** 14 December 2026
**Repository:** local `main`, no remote configured. Nothing pushed, merged or deployed publicly.
**Decision:** **Not production-ready.** Development backend is live. Several release gates are open.

Statuses used: VERIFIED, IMPLEMENTED BUT NOT VERIFIED, BLOCKED, OWNER ACTION REQUIRED, NOT IMPLEMENTED.

## 1. Repository state

- Branch: `main`; HEAD before Phase 3: `4e52c7807675af3da27f47d467f2fed838c4e8c8`.
- Phase 3 changes are uncommitted until the final local commit recorded in the final report.
- No push, merge, billing activation, permission change or frontend deployment.

## 2. Development Convex and Google

| Item                                 | Status                    | Evidence / blocker                                                                                                                                            |
| ------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Development deployment               | **VERIFIED**              | `npx convex dev --once --env-file .env` succeeded against `dev/saviour-amegayie`, host `fast-meerkat-264.convex.cloud`. Schema, indexes and functions pushed. |
| Deployment-key scope                 | **VERIFIED**              | `CONVEX_DEPLOYMENT` prefix `dev`; deploy key starts `dev:`. No production command used.                                                                       |
| Backend env                          | **VERIFIED**              | `GOOGLE_CLIENT_ID` set on the development deployment only; value never printed.                                                                               |
| Live authentication enforcement      | **VERIFIED**              | Unauthenticated `users:bootstrap` and `collab:classesForMe` both returned `UNAUTHENTICATED`.                                                                  |
| Google identity / Drive live flow    | **OWNER ACTION REQUIRED** | Credential names confirmed; one owner consent gesture needed. Not claimed verified.                                                                           |
| Production Convex, billing, frontend | **BLOCKED**               | Explicit owner approval required.                                                                                                                             |

## 3. Collaboration and synchronisation

| Item                                   | Status                                | Evidence / blocker                                                                                                                                               |
| -------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Roles and invitations                  | **VERIFIED locally**                  | Backend tests cover owner, invited teacher, viewer and assignment enforcement.                                                                                   |
| Incremental per-record operations      | **VERIFIED locally**                  | `convex/collab.ts` with 7 `convex-test` cases: different subjects, same-mark conflict, replay, revocation, unauthenticated access, progress view, review/submit. |
| Optimistic concurrency and idempotency | **VERIFIED locally**                  | Base-value conflict check plus stable operation IDs.                                                                                                             |
| Revocation of stale offline writes     | **VERIFIED locally**                  | Revoked teacher operations rejected at apply time.                                                                                                               |
| Class-teacher consolidation view       | **VERIFIED locally**                  | `collab:classProgress` returns required subjects, teachers, completion and submission state.                                                                     |
| Shared editing through the frontend UI | **NOT IMPLEMENTED**                   | Backend API exists; the browser still pushes owner workspace snapshots. Live two-account trial not run.                                                          |
| Snapshot sync                          | **IMPLEMENTED BUT NOT VERIFIED live** | Owner-only by design; cannot erase another teacher's subject records.                                                                                            |

## 4. Data protection and zero-loss

| Item                            | Status                                | Evidence / blocker                                                                                                                                      |
| ------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Encryption at rest              | **VERIFIED locally**                  | AES-GCM-256; random master key wrapped by PBKDF2-SHA-256 key, 310,000 iterations, random salt and per-record nonce. `crypto.test.ts`, `drafts.test.ts`. |
| Versioned migration             | **VERIFIED locally**                  | Plaintext records re-encrypted on unlock; pending edits retained.                                                                                       |
| Passphrase recovery design      | **IMPLEMENTED BUT NOT VERIFIED live** | High-entropy passphrase UI at startup and in Settings; forgotten passphrase requires authorised backup restore.                                         |
| Raw mark drafts                 | **VERIFIED**                          | Exact raw value restored after refresh, subject switch and offline restart; invalid text retained with its error.                                       |
| Failure paths                   | **VERIFIED locally**                  | IndexedDB failure, quota failure, expired auth and conflict store tests.                                                                                |
| Offline operations              | **VERIFIED for exercised set**        | Add learner, analytics, gender analysis, roster CSV and full backup while offline.                                                                      |
| PWA install on physical devices | **BLOCKED**                           | Emulation only. See `docs/DEVICE_QA.md`.                                                                                                                |

## 5. Security and observability

| Item                         | Status                                   | Evidence / blocker                                                                                                                              |
| ---------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| SAST                         | **VERIFIED locally**                     | Semgrep 4 BloomCore rules, 104 files, 0 findings.                                                                                               |
| Dependency audit             | **VERIFIED**                             | `npm audit --audit-level=high` exit 0; 4 moderate dev-tooling advisories remain.                                                                |
| Secret scan                  | **IMPLEMENTED BUT NOT VERIFIED locally** | Custom tracked-file check found 0 credential values; local gitleaks binary unavailable. CI workflow pins the official binary.                   |
| ZAP passive baseline         | **VERIFIED**                             | 0 FAIL, 10 WARN, 58 PASS against the local dev frontend; report `docs/security/masba-zap-report.html`, scope `docs/security/DAST_SCOPE.md`.     |
| Authenticated active DAST    | **BLOCKED**                              | No approved staging target.                                                                                                                     |
| Independent penetration test | **BLOCKED**                              | Package prepared at `docs/security/PENETRATION_TEST_PACKAGE.md`; no independent tester.                                                         |
| Sentry                       | **IMPLEMENTED BUT NOT VERIFIED**         | Browser SDK ready with `sendDefaultPii: false`, release tag, PII scrubbing; no DSN, so no live event. Backend SDK impossible on managed Convex. |
| Prometheus/Grafana           | **OWNER ACTION REQUIRED**                | Managed Convex has no owner-controlled `/metrics`; exception and alternatives documented.                                                       |
| Printable PDF                | **IMPLEMENTED BUT NOT VERIFIED**         | Chromium A4 PDF generated from synthetic results; page layout and physical printer not inspected.                                               |

## 6. Automated results

| Command                        | Result                                                                |
| ------------------------------ | --------------------------------------------------------------------- |
| `npm run format:check`         | Passed                                                                |
| `npm run lint`                 | 0 errors, 9 warnings (4 generated files, 5 context-hook fast-refresh) |
| `npm run typecheck`            | Passed                                                                |
| `npm run typecheck:convex`     | Passed                                                                |
| `npm test`                     | 109 passed, 17 files                                                  |
| `npm run build`                | Passed; PWA service worker generated                                  |
| `npx playwright test`          | 35 passed, 5 skipped (desktop + mobile)                               |
| `npm audit --audit-level=high` | exit 0                                                                |
| Semgrep                        | 4 rules, 104 files, 0 findings                                        |
| ZAP passive baseline           | 0 FAIL, 10 WARN, 58 PASS                                              |

## 7. Release blockers

1. Google consent and live Drive backup verification (**OWNER ACTION REQUIRED**).
2. Live Sentry DSN and synthetic event verification (**OWNER ACTION REQUIRED**).
3. Authenticated DAST on an approved staging deployment (**BLOCKED**).
4. Independent penetration test (**BLOCKED**).
5. Physical device and browser matrix (**BLOCKED**).
6. Frontend wiring of incremental collaboration and a two-account live trial (**NOT IMPLEMENTED**).
7. Print layout inspection and physical printer check (**IMPLEMENTED BUT NOT VERIFIED**).
8. Owner decision on the managed-Convex observability exception (**OWNER ACTION REQUIRED**).
9. Production deployment approval (**BLOCKED**).

## 8. Residual risks

- Encryption does not protect data while MaSBA is unlocked, or from malware and browser extensions.
- A forgotten recovery passphrase makes local records unreadable.
- Snapshot sync remains owner-oriented; shared edits use a separate backend API that has not been driven by the browser.
- Provider-managed Convex has no owner-controlled metrics endpoint; no independently verifiable production monitoring exists.
- No legal certification is claimed. School usage approval was confirmed by the owner and is recorded as owner-confirmed, not a general compliance finding.

## 9. Publish steps — do not run without approval

1. Owner approves release and the observability exception.
2. Configure repository variables `VITE_GOOGLE_CLIENT_ID`, `VITE_CONVEX_URL` and, if approved, `VITE_SENTRY_DSN`.
3. Confirm CI passes with the pinned security gates.
4. Run the GitHub Pages workflow manually and approve the environment deployment.
5. Verify sign-in, sync, marks, results, offline reload and backup on the published URL with synthetic data.
