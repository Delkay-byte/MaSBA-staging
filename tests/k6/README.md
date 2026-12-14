# k6 performance and collaboration tests

Version used: **k6 v2.4.0** (official Windows binary, SHA-256 checked against the release checksums file).

## What ran

| Script                                        | Status      | Evidence                                                                                                                                                                                                                                 |
| --------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `smoke.js` against the local production build | **PASSED**  | 1 VU, 5 seconds, 5 requests, 0% failures, p95 8.21 ms                                                                                                                                                                                    |
| `collab.js`                                   | **NOT RUN** | Needs a deployment that exposes Convex's JSON function API and a short-lived Google ID token for synthetic teachers. The development deployment returned HTTP 404 for `/api/query`, `/api/mutation` and `/api/action` during this phase. |

No load was sent to Convex, Google or any production system.

## Why the collaboration scenarios need a target

Convex's browser client talks over an authenticated WebSocket. k6 can drive HTTP and WebSockets, but it cannot complete Google sign-in, and MaSBA exposes no test-only HTTP endpoint on purpose (that would add attack surface). The collaboration scripts are therefore ready to run only against a deployment where the owner supplies a valid short-lived token and the JSON function endpoint is reachable. Do not add a test-only endpoint to production code to make this easier.

## Safe execution

```bash
# 1. Static smoke (safe anywhere, read-only)
k6 run tests/k6/smoke.js -e BASE_URL=http://127.0.0.1:4173

# 2. Collaboration, development deployment only, lowest load first
k6 run tests/k6/collab.js \
  -e API_URL=https://<development-deployment>.convex.cloud \
  -e AUTH_TOKEN=<short-lived synthetic Google ID token> \
  -e CLASS_ID=<dev class id> \
  -e SUBJECT_A=<subject client id> \
  -e SUBJECT_B=<second subject client id> \
  -e LEARNER_A=<learner client id> \
  -e COMPONENT_A=<component client id> \
  -e VUS=1 -e DURATION=10s
```

Then repeat with `VUS=5` and `VUS=10` only if errors stay below 1% and p95 stays below 500 ms. Stop at 20 or 30 VUs unless every earlier stage is clean. These numbers are test profiles, not school capacity.

Never put real credentials in a script or commit them. Tokens come from the environment and expire quickly.

## Correctness after a run

A fast run is not a pass. Reconcile the development data:

1. Pull the class and compare each mark with the values the run wrote.
2. Confirm no duplicate mark rows for one learner, subject and component.
3. Confirm the audit trail has one row per applied operation.
4. Confirm the replayed operation IDs appear once as applied and later as duplicates.
5. Confirm a revoked identity's operations are `rejected`, never `applied`.

## Backend concurrency baseline

`convex/collab.test.ts` also runs parallel operations in-process through `convex-test`: different marks are all retained, and two writers starting from the same base value produce exactly one applied result and one conflict, with no silent overwrite. This is a correctness baseline, not a network load test.
