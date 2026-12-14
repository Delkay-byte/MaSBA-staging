# Observability and the managed-Convex exception

**Date:** 14 December 2026
**Status:** Exception prepared for owner review. Not self-approved.

## 1. Tier 2 requirement

`BC-SEC-STD-OBS-001` Tier 2 requires Sentry on frontend and backend, and Prometheus/Grafana reading an authenticated or private `/metrics` endpoint.

## 2. What actually exists

| Control                          | Status                           | Evidence                                                                                                                                                                                                               |
| -------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend Sentry SDK              | **IMPLEMENTED BUT NOT VERIFIED** | `src/lib/sentry.ts`: `sendDefaultPii: false`, release tag from `VITE_APP_RELEASE`, environment from build mode, header and PII scrubbing, CSP `connect-src https://*.ingest.sentry.io`. Off without `VITE_SENTRY_DSN`. |
| Sentry synthetic event received  | **OWNER ACTION REQUIRED**        | No DSN exists in `.env`. `captureSentrySmokeTest()` is ready.                                                                                                                                                          |
| Backend exception reporting      | **OWNER ACTION REQUIRED**        | Convex provides a native Sentry integration in the deployment dashboard (Integrations tab). It is a **Convex Professional plan** feature. No backend SDK is installed into the managed query/mutation runtime.         |
| Convex dashboard logs and health | VERIFIED as available            | `https://dashboard.convex.dev/t/saviour-amegayie/masba/fast-meerkat-264`. Function logs, errors and usage are provider-managed.                                                                                        |
| Log streaming                    | OWNER ACTION REQUIRED            | Convex log streams (for example to a provider) are a Professional-plan feature.                                                                                                                                        |
| Prometheus `/metrics`            | NOT AVAILABLE                    | Managed Convex exposes no endpoint the owner can secure or scrape.                                                                                                                                                     |
| Grafana dashboards               | NOT IMPLEMENTED                  | Depends on Prometheus data.                                                                                                                                                                                            |
| k6                               | PREPARED, NOT RUN                | No approved stable target.                                                                                                                                                                                             |

## 3. Proposed exception

For the managed Convex runtime only, replace Prometheus/Grafana scraping with:

1. Convex dashboard logs, function errors, usage and health.
2. Frontend Sentry with redacted events once the owner supplies a DSN.
3. Native Convex Sentry exception reporting if the owner activates a Professional plan and supplies a Node.js Sentry DSN.
4. Application-level state: in-app save and sync badges, audit records, `syncOperations` and `subjectSubmissions`.
5. k6 smoke results when a safe target and scope are approved.

## 4. Residual limitation

There is no provider-independent metrics store, no Prometheus alerting and no Grafana dashboard. Historical log retention is controlled by Convex and is not owner-configurable in this setup. An incident can be detected late if Sentry is not configured.

## 5. Cost implication

Convex exception reporting and log streams require the Professional plan. The owner must approve any paid plan. No billing was activated. Sentry's own plan also has usage limits; the browser SDK samples traces at 0 by default to limit volume.

## 6. Owner decision

The owner must either approve this exception for the managed runtime, or approve a Convex Professional plan plus a Sentry DSN, or both. This document does not approve itself.
