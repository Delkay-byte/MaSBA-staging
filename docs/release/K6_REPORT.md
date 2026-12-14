# k6 execution report

**Tool:** k6 v2.4.0, official Windows binary, SHA-256 checked against the release checksums.
**Date:** 14 December 2026

## 1. Executed

### Static production build (frontend only)

Target: local `vite preview` of the production build, `http://127.0.0.1:4173`.

| Profile | VUs | Duration | Requests | Failed | p50     | p90      | p95      | Throughput |
| ------- | --- | -------- | -------- | ------ | ------- | -------- | -------- | ---------- |
| Smoke   | 1   | 5 s      | 5        | 0%     | 4.41 ms | 7.46 ms  | 8.21 ms  | 0.99 req/s |
| Small   | 5   | 10 s     | 50       | 0%     | 6.33 ms | 19.46 ms | 20.76 ms | 4.95 req/s |
| Normal  | 10  | 10 s     | 100      | 0%     | 3.82 ms | 10.19 ms | 15.24 ms | 9.92 req/s |

Thresholds: `http_req_failed < 1%`, `http_req_duration p(95) < 500 ms`. These are static-asset thresholds, justified because a teacher must be able to load the app shell quickly; they say nothing about backend capacity.

This is **not** collaboration load testing.

## 2. Prepared but NOT RUN

`tests/k6/collab.js` covers progress reads, marks on different learners and subjects, same-mark conflicts, submissions, replay and revoked teachers.

**Blocker:** the Convex deployment exposes no JSON function endpoint (`/api/query`, `/api/mutation` and `/api/action` returned HTTP 404), and no short-lived synthetic Google ID token is available. k6 cannot perform Google sign-in.

**What would unblock it:** a supported authenticated interface plus a short-lived token for a synthetic test identity supplied at run time through the environment. Adding a test-only HTTP endpoint to production code is not acceptable.

## 3. Correctness after load

The static test writes no data. Collaboration correctness under concurrency is covered separately by `convex/collab.test.ts` (8 cases), which checks parallel marks, same-mark races, replay and revocation in-process. That is a correctness baseline, not network load evidence.

## 4. Recommendation

- Frontend static loading: **VERIFIED** at up to 10 VUs.
- Collaboration performance: **BLOCKED**.
- Do not cite the static numbers as proof that multi-teacher collaboration performs acceptably.
