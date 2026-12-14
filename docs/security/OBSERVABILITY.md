# Observability and the approved managed-Convex exception

**Date:** 14 December 2026
**Owner approval:** 14 December 2026
**Status:** **ACCEPTED OBSERVABILITY EXCEPTION** (owner-approved). Not a claim of Sentry or Prometheus/Grafana integration.

## 1. Standard requirement

`BC-SEC-STD-OBS-001` Tier 2 requires Sentry on the frontend and backend, and Prometheus/Grafana reading a private or authenticated `/metrics` endpoint.

## 2. Owner-approved alternative

The owner approved, for this release approach:

- Built-in Convex dashboard and CLI logs.
- Durable MaSBA application audit records.
- No Sentry project or DSN.
- No external Prometheus/Grafana.
- No paid Convex plan or billing activation.

## 3. Reason

Convex is a managed runtime. It exposes no `/metrics` endpoint that MaSBA can secure or scrape, and its native Sentry exception reporting and log streaming are Professional-plan features. The owner chose not to activate paid billing for this release. MaSBA must keep working with no DSN, so Sentry is optional code, never a dependency of core behaviour.

## 4. What exists

| Control                                      | Status                 | Evidence                                                                                                                                                                                                                                                         |
| -------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Convex dashboard logs, errors, usage, health | Available (provider)   | `https://dashboard.convex.dev/t/saviour-amegayie/masba/fast-meerkat-264`                                                                                                                                                                                         |
| `npx convex logs`                            | Available              | Run from the repository with the development deployment selected in `.env.local`/`.env`. Production access would use the owner's deployment selection after production approval.                                                                                 |
| Durable audit records                        | **Implemented**        | `auditRecords` rows from `writeAudit` for invitations, assignments, mark changes, submissions, finalization, reopen, revocation, snapshot push and collaboration operations. Each records actor, action, entity, summary, operation ID where relevant, and time. |
| Durable operation history                    | **Implemented**        | `syncOperations` keeps per-operation status, revision and error code. Rejected offline work stays in the local encrypted outbox for review.                                                                                                                      |
| Frontend error boundary                      | **Implemented**        | `src/app/ErrorBoundary.tsx` keeps the workspace intact and offers reload plus diagnostics.                                                                                                                                                                       |
| Support diagnostics bundle                   | **Implemented**        | `src/lib/diagnostics.ts`; Settings → About → Download support diagnostics. Counts, status and redacted messages only. No names, marks or tokens.                                                                                                                 |
| Browser Sentry SDK                           | **Optional, disabled** | `src/lib/sentry.ts`; off unless `VITE_SENTRY_DSN` is set. PII scrubbing and `sendDefaultPii: false` when enabled.                                                                                                                                                |
| Backend Sentry                               | **Not installed**      | Convex's native dashboard integration is the only supported path and needs a Professional plan.                                                                                                                                                                  |

## 5. Redaction rule for logs

Application logs and diagnostics must never contain learner marks, full learner names, Google access or ID tokens, Convex deploy keys, passwords, encryption keys or the recovery passphrase. Use IDs, counts, error codes and the existing `ConvexError` codes.

## 6. Residual risk

- Convex log retention is provider-controlled and temporary; it is not business history. Audit rows in the database are the durable record.
- There is no external aggregation, paging or alerting. An incident may be noticed late by the teacher or owner.
- No independent metrics history exists for capacity planning.

## 7. Compensating controls

- In-app save, sync, conflict and rejection states with no false cloud-success message.
- Encrypted local storage plus durable outbox so pending work survives failures.
- Server-side audit trail and operation records.
- Backups in Google Drive with a verified restore path.
- Manual review of the Convex dashboard during operation.
- Optional Sentry if the owner later supplies a DSN.

## 8. Review

The exception is reviewed if MaSBA's scale, risk profile, deployment model or operational requirements materially change, or when the owner reconsiders a paid Convex plan. Independent security assessment is separately deferred to **12 June 2027**.
