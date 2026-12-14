# Security Profile

**Product:** MaSBA
**Owner:** BloomCore Technologies
**Prepared:** 14 December 2026
**Status:** Phase 2 implemented locally; not deployed; live Convex and Google authentication unverified.

## 1. Adopted standards

| Reference                                                  | Version                                  | Source                                                         |
| ---------------------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------- |
| BloomCore Secure Engineering & Real-World Quality Standard | `BC-SEC-STD-001` v1.0                    | https://github.com/Delkay-byte/BloomCore-Engineering-Standards |
| BloomCore Security & Observability Tiers                   | `BC-SEC-STD-OBS-001` v1.0                | Same repository                                                |
| Standards repository state                                 | Toolkit v1.2.1                           | Commit `59628098dc76b1c3922b607c9024aad3391beb0b`, 2026-12-13  |
| OWASP ASVS                                                 | 5.0.0, target L2 for applicable controls | https://asvs.owasp.org/                                        |
| OWASP Top 10                                               | 2025                                     | Awareness checklist                                            |
| NIST SSDF                                                  | SP 800-218 v1.1                          | Process reference                                              |

No compliance or certification is claimed. These are frameworks.

## 2. Owners and contacts

| Role                    | Owner                                              |
| ----------------------- | -------------------------------------------------- |
| Product owner           | BloomCore Technologies                             |
| Technical owner         | BloomCore engineering                              |
| Deployment owner        | Repository owner (`Delkay-byte`)                   |
| Data owner / operator   | The teacher's Google account and Convex deployment |
| Emergency contact route | The repository owner's private contact channel     |

No personal contact details are committed.

## 3. Purpose and users

MaSBA records continuous assessment and examination marks, calculates subject and overall positions, analyses performance and manages support interventions. The human roles modelled are:

- **Owner/teacher:** full access to their classes.
- **Teacher member:** access only after an accepted invitation, limited by class permissions and subject teaching assignments.
- **Viewer member:** read-only if invited.
- **Learner:** no account and no access.

Simultaneous multi-teacher editing is **not implemented**. The schema models membership and assignments for future work, but shared editing needs an explicit concurrency and authorisation design.

## 4. System components and deployment

| Layer         | Actual implementation                                        |
| ------------- | ------------------------------------------------------------ |
| Frontend      | React 19 + TypeScript + Vite 6 static PWA                    |
| Hosting       | GitHub Pages (prepared, **not deployed**)                    |
| Backend       | **Convex** (managed serverless backend)                      |
| Database      | **Convex database**                                          |
| Identity      | Google OpenID Connect ID token verified by Convex            |
| Drive backup  | Google Identity Services access token, `drive.file` scope    |
| Local storage | IndexedDB workspace, outbox, conflicts, device-lock verifier |
| Offline       | Workbox service worker, static assets only                   |
| Observability | In-app status, audit records, Convex dashboard. No Sentry.   |

## 5. Security tier and exceptions

**Runtime tier: Tier 2.** A backend runtime exists, authenticated traffic is accepted, and confidential learner data is processed.

| Tier 2 control                    | Status                                                                                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gitleaks pinned binary            | CI workflow prepared; **not run locally** (binary unavailable)                                                                                                      |
| Semgrep SAST                      | **Completed locally:** 263 rules, 126 files, 0 findings after remediation                                                                                           |
| Dependency audit                  | **Completed:** `npm audit` 0 vulnerabilities                                                                                                                        |
| Sentry frontend and backend       | **NOT CONFIGURED.** No DSN and no owner approval. Recorded gap.                                                                                                     |
| k6 threshold and rate-limit tests | Script prepared; **BLOCKED** with no deployed target                                                                                                                |
| Prometheus + Grafana `/metrics`   | **Not applicable to our code:** Convex is managed and does not expose a `/metrics` endpoint we control. Use the Convex dashboard and logs. Owner decision recorded. |
| Server-side authorisation         | **Implemented** in Convex functions and tested across users                                                                                                         |
| Audit records                     | **Implemented** in Convex                                                                                                                                           |

The tier follows the runtime, not the release. These exceptions are documented rather than hidden.

## 6. Data classification

| Data                               | Classification                     | Stored where                     | Who can read                                       | Retention                                     |
| ---------------------------------- | ---------------------------------- | -------------------------------- | -------------------------------------------------- | --------------------------------------------- |
| Learner full name                  | Personal, confidential             | Convex; IndexedDB cache; exports | Authorised teacher; anyone with the device profile | Until owner deletes; school policy            |
| Marks, positions, analytics        | Personal educational, confidential | Same                             | Same                                               | Same                                          |
| Gender (optional)                  | Personal, confidential             | Convex; IndexedDB; exports       | Same                                               | Same                                          |
| Intervention and observation notes | Personal, confidential             | Convex; IndexedDB; exports       | Same                                               | Same                                          |
| Academic structure                 | Internal                           | Convex; IndexedDB                | Same                                               | Same                                          |
| Audit records                      | Internal, confidential             | Convex                           | Same                                               | Deployment policy, capped in workspace export |
| Google ID token                    | Secret                             | **Memory only**                  | Running browser process                            | About 1 hour                                  |
| Google Drive access token          | Secret                             | **Memory only**                  | Running browser process                            | About 1 hour                                  |
| Google OAuth client ID             | Public                             | Build configuration              | Anyone                                             | Not sensitive                                 |
| Convex deployment URL              | Public locator                     | Build configuration              | Anyone                                             | Not sensitive                                 |
| Convex deploy key                  | Secret                             | Owner/CI secret store only       | CI deployment job                                  | Rotated by owner                              |
| Backup JSON / CSV                  | Confidential personal              | Teacher-chosen storage           | Whoever has the files                              | Teacher-controlled                            |
| Device-lock verifier               | Sensitive local verifier           | IndexedDB                        | Device profile                                     | Until removed                                 |

There is no automatic retention or deletion engine. Deletion is an owner action. School policy and applicable law must define retention. No legal conclusion is made.

## 7. Authentication and session

- Google ID tokens for Convex; verified issuer, audience, signature and expiry.
- A Google access token is used only for Drive backup and never as identity.
- Tokens are held in module memory with expiry. No refresh token, cookie session or password is stored.
- Reconnect requires a user gesture.
- The device lock uses a salted PBKDF2-SHA-256 verifier (210,000 iterations). The PIN itself is never stored. It protects against casual access, not a determined attacker with the device.
- Sign-out clears local workspace, outbox and conflict records after confirmation.

## 8. Authorisation

- Convex functions derive the caller from `ctx.auth`, never from arguments.
- Class access requires an active `classMemberships` row.
- Subject access additionally requires a `teachingAssignments` row unless the caller is the owner.
- View, marks entry, edit and finalize permissions are separate.
- Invitations require owner action and recipient acceptance.
- Missing membership and missing class return the same error to prevent ID probing.
- Cross-user tests cover class, learner and subject access.

## 9. Trust boundaries

1. Browser ↔ Convex (authenticated functions, TLS).
2. Browser ↔ Google Identity and Drive (bearer tokens, TLS).
3. Browser ↔ imported workbook (untrusted bytes).
4. Browser ↔ IndexedDB/localStorage (device-local, not a boundary against the device user).
5. Service worker ↔ page (static assets only).
6. Teacher Google account ↔ Drive backups (Google account security).

## 10. Implemented controls

- Backend authorisation and resource ownership checks.
- Server-authoritative mark validation, calculations, rankings and finalization.
- Idempotent sync by operation ID and optimistic revision checks.
- Audit records for sensitive mutations.
- Restrictive CSP in the production HTML; external scripts only; frame-buster.
- Least-privilege Google scopes; private Drive backups; no sharing changes by the app.
- In-memory tokens; no credentials in local storage.
- Validated workspace payloads, referential integrity and size limits.
- Blank-versus-zero handling.
- Backup checksum, review and recovery snapshot.
- CSV formula-injection protection.
- Service-worker caches exclude learner data.
- Device PIN lock and inactivity timeout.
- No tracking, analytics or advertising SDK.
- Source maps disabled.
- Dependency audit clean; Semgrep clean; GitHub Actions pinned by commit SHA; Dependabot cooldown.
- Synthetic test data only.

## 11. Known limitations and residual risk

| Risk                                                                           | Status                                                           |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| Live Convex deployment, Google OIDC and sync not verified                      | **Owner action required**                                        |
| Sentry absent                                                                  | **Open Tier 2 gap**, owner decision                              |
| No Prometheus/Grafana for managed Convex                                       | **Documented exception**                                         |
| No DAST or independent penetration test                                        | **Open**                                                         |
| No physical-device matrix (Windows Chrome/Firefox, Android, iPhone, iPad)      | **Blocked**                                                      |
| IndexedDB is plaintext                                                         | Residual; mitigate with device lock, disk encryption and app PIN |
| Snapshot sync supports the class owner, not simultaneous multi-teacher editing | Documented limitation                                            |
| Background Sync only nudges open clients                                       | By design: no tokens in service worker                           |
| Malicious workbook can consume CPU in the tab                                  | Mitigated by size caps; no worker isolation                      |
| Browser extension or malware can read memory/storage                           | Outside app control                                              |

## 12. Owner actions before real learner data

1. Deploy Convex and configure Google OIDC (`docs/setup/CONVEX_SETUP.md`).
2. Configure the Google OAuth client for sign-in and Drive backup (`docs/setup/GOOGLE_CLOUD_SETUP.md`).
3. Enable MFA on the Google account.
4. Obtain school approval and confirm retention.
5. Decide on Sentry and on a paid Convex plan.
6. Approve deployment.
7. Commission DAST/penetration testing against an isolated staging deployment.
8. Test on real devices.

## 13. Verification statement

Verified locally: backend typecheck, 84 unit/backend tests, 24 browser checks, axe scan, offline PWA reload, device lock, workbook parity, dependency audit and Semgrep.
Not verified: live Convex, live Google OAuth/Drive, deployed site, DAST, penetration test, physical devices, k6 load test.
