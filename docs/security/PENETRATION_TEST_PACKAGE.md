# Independent penetration test package

**Status:** Prepared. **Not performed by an independent tester.** Independent assessment remains a release gate.

## 1. Engagement scope

- In scope: the isolated staging frontend, the development/held staging Convex deployment with synthetic accounts, and the documented API surface listed below.
- Out of scope: Convex provider infrastructure, Google Identity/Drive, GitHub, production systems, any real learner data, volumetric load and destructive actions.
- Authorisation: written owner approval of target URLs, dates and tester identities before testing starts.

## 2. Test accounts (to be created by the owner on staging)

| Account                         | Role                    | Purpose                            |
| ------------------------------- | ----------------------- | ---------------------------------- |
| `synthetic-owner@example.com`   | Workspace administrator | Invite, assign, finalize, revoke.  |
| `synthetic-class@example.com`   | Class teacher           | Consolidation and progress view.   |
| `synthetic-subject@example.com` | Subject teacher         | Independent marks and submission.  |
| `synthetic-viewer@example.com`  | Viewer                  | Read-only isolation checks.        |
| `synthetic-revoked@example.com` | Former member           | Revocation and stale-write checks. |

All records must be synthetic. No workbook names, real marks or real school data may be seeded.

## 3. In-scope surface

- Convex functions: `users`, `classes`, `learners`, `subjects`, `marks`, `results`, `invitations`, `interventions`, `analytics`, `sync`, `collab`, `backups`.
- Frontend routes: `/`, `/classes`, `/learners`, `/marks`, `/results`, `/analytics`, `/intelligence`, `/interventions`, `/archives`, `/settings`, `/import`.
- Browser storage: IndexedDB `masba`, `masba-offline`, `masba-drafts`; service worker caches.

## 4. Attack scenario catalogue

1. Direct mutation calls without an identity; forged or expired Google ID tokens.
2. Cross-user and cross-class IDOR/BOLA on class, learner, subject, mark, invitation and finalization IDs.
3. Role escalation: viewer enters marks; subject teacher finalizes overall results; revoked teacher submits stale operations.
4. Invitation lifecycle: acceptance by wrong account, expired invitation, duplicate acceptance, revoked invitation.
5. Concurrency: two accounts edit different marks, the same mark, and submit while another session is open.
6. Replay and idempotency: duplicate operation IDs, stale base values, out-of-order offline operations.
7. Input validation: oversized workspace payloads, malformed JSON, invalid IDs, negative or out-of-range marks, blank versus zero, Unicode and control characters in names.
8. Finalization bypass: writes after subject or overall finalization; reopen without an authorized action or audit record.
9. Export and backup permission bypass; formula injection in CSV; crafted restore files.
10. Error leakage: stack traces, internal IDs, provider errors and raw HTTP bodies in UI messages or Sentry events.
11. Client storage: plaintext recovery of learner names or marks from IndexedDB, service worker caches or logs while locked.
12. Browser PWA: cache poisoning, stale update prompt, service-worker scope abuse.

## 5. Test method and stop conditions

Follow `docs/security/DAST_SCOPE.md`. Passive first, then active non-destructive tests only in the written scope. Stop on out-of-scope traffic, provider-host targeting, unexpected production writes, or owner instruction.

## 6. Evidence template for the tester

For each finding record: ID, severity, target, step-by-step reproduction, request/response with secrets redacted, realistic impact, recommendation, retest result and date. Attach screenshots without real learner names. State explicitly which checks were not performed.

## 7. Internal work already completed

- Authorised ZAP passive baseline: 0 FAIL, 10 WARN, 58 PASS (`docs/security/masba-zap-report.html`).
- Backend abuse/authorisation tests in `convex/masba.test.ts` and `convex/collab.test.ts`.
- Store failure-path tests in `src/data/store.test.ts`.

These are internal checks. They do not satisfy the independent penetration-test release gate.
