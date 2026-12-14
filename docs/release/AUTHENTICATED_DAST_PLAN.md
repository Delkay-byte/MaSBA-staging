# Authenticated DAST plan

**Status:** Prepared. **NOT EXECUTED.** Needs a published staging target and an authenticated synthetic teacher session.

## 1. Scope

In scope: the MaSBA staging frontend and development Convex functions called by it.
Out of scope: Convex platform infrastructure, Google Identity and Google Drive endpoints, GitHub infrastructure, production systems, load or denial-of-service testing.

## 2. Identities

| Identity                  | Role                    | Use                              |
| ------------------------- | ----------------------- | -------------------------------- |
| Synthetic owner           | Workspace administrator | Invite, assign, revoke, finalize |
| Synthetic class teacher   | Class teacher           | Progress and overall review      |
| Synthetic subject teacher | Single subject          | Marks and submission             |
| Second subject teacher    | Multi subject           | Isolation between subjects       |
| Revoked teacher           | None after revocation   | Stale-write rejection            |
| Unauthorised user         | None                    | Cross-workspace attempts         |

Only synthetic records. No real teacher or learner data.

## 3. Authentication method

Use the real Google sign-in in a browser. Do not create a production bypass or a fake identity. ZAP is configured with the session obtained from that sign-in (for example an authenticated context with the request header supplied through an environment variable at run time). Tokens are never written to the repository or to reports.

If a token must be injected for the scan, it is a short-lived Google ID token held only in the local environment for the duration. It is not a refresh token and is not committed.

## 4. Test matrix

| Area                     | Checks                                                              |
| ------------------------ | ------------------------------------------------------------------- |
| Unauthenticated access   | Direct function calls rejected with `UNAUTHENTICATED`               |
| Authenticated teacher    | Own workspace and assigned class accessible                         |
| Cross-workspace          | Another user's class, learner, subject and mark IDs denied          |
| Unassigned class/subject | Denied even with a valid session                                    |
| Viewer role              | Cannot enter marks or finalize                                      |
| Revoked assignment       | Subsequent and queued operations rejected                           |
| Collaboration            | Apply, conflict, replay, duplicate, class progress                  |
| Backup/restore           | Authorised user only; malformed and oversized payloads rejected     |
| Session                  | Expiry, sign-out, stale token                                       |
| Input manipulation       | Negative/oversized marks, blank vs zero, invalid IDs, Unicode names |
| Error leakage            | No stack traces, provider bodies or internal IDs in UI responses    |
| Rate limiting            | Safe burst against application-owned endpoints only                 |

## 5. Tooling

- OWASP ZAP baseline (passive) against staging, authenticated where a session is available.
- ZAP active scan limited to safe, non-destructive rules on the MaSBA origin.
- `convex-test` for backend authorisation abuse cases.
- Manual browser checks for role flows.

## 6. Stop conditions

Stop on unexpected writes outside the staging deployment, traffic to a third-party host, error rate above 1%, or any owner instruction.

## 7. Blocker

No staging URL is published and no second authenticated session exists. Exact owner actions are in `docs/release/OWNER_ACTIONS.md`.

## 8. Evidence template

For each finding: ID, severity, identity used, request with secrets redacted, impact, recommendation, retest date. Automated scans are not an independent penetration test.
