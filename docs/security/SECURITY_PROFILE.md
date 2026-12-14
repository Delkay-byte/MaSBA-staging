# Security Profile

**Product:** MaSBA
**Owner:** BloomCore Technologies
**Prepared:** 14 December 2026
**Status:** implemented locally; not deployed; Google integration unverified.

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

| Role                    | Owner                                          |
| ----------------------- | ---------------------------------------------- |
| Product owner           | BloomCore Technologies                         |
| Technical owner         | BloomCore engineering                          |
| Deployment owner        | Repository owner (`Delkay-byte`)               |
| Data owner / operator   | The teacher's Google account                   |
| Emergency contact route | The repository owner's private contact channel |

No phone numbers or personal contact details are committed.

## 3. Purpose and users

MaSBA records continuous assessment and examination marks, calculates subject and overall positions, and prepares results for report cards. The only user role is **teacher**. There are no student or administrator accounts, and no multi-tenant sharing.

## 4. System components and deployment

| Layer         | Actual implementation                                  |
| ------------- | ------------------------------------------------------ |
| Frontend      | React 19 + TypeScript + Vite 6 static SPA              |
| Hosting       | GitHub Pages (prepared, **not deployed**)              |
| Backend       | **None.** No custom server, no serverless functions.   |
| Database      | None. Google Sheets workbook in the teacher's Drive.   |
| Identity      | Google Identity Services, `drive.file` scope           |
| File import   | SheetJS in the browser                                 |
| Device cache  | IndexedDB                                              |
| Observability | In-app status and audit only. No Sentry, no analytics. |

No Render, Firebase, Supabase, Netlify, Cloudflare Workers or external database is used.

## 5. Security tier and rationale

**Runtime tier: Tier 1.** There is no backend process that can serve `/metrics`; Prometheus/Grafana are explicitly out of scope. Sentry is optional and is not enabled.

**Elevated data-protection profile.** The app handles confidential educational records, holds a short-lived OAuth bearer token in memory, and writes personal data to a Drive file. The following Tier 2-style controls are applied where they make sense without a backend: dependency audit, secret scanning, least-privilege OAuth, threat modelling, explicit trust boundaries, backup/restore testing, access-control documentation and a server-authority conflict record.

**Not applicable:** backend Sentry, `/metrics`, Prometheus/Grafana, server-side tenant isolation, server rate limits.

## 6. Data classification

| Data                           | Classification                       | Stored where                                | Who can read                                              | Retention                                                      |
| ------------------------------ | ------------------------------------ | ------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------- |
| Learner full name              | Personal, confidential               | Google Drive file; IndexedDB cache; exports | Teacher; anyone with the device profile or Google account | Until the teacher deletes it; school policy may require longer |
| Marks and positions            | Personal educational, confidential   | Same                                        | Same                                                      | Same                                                           |
| Class, term, subject structure | Internal                             | Same                                        | Same                                                      | Same                                                           |
| Subject scope / source label   | Internal; may contain a teacher name | Same                                        | Same                                                      | Same                                                           |
| Audit trail                    | Internal, confidential               | Same                                        | Same                                                      | Kept in workspace, capped at 500 entries                       |
| Google access token            | Secret                               | **Memory only**                             | The running browser process                               | About 1 hour, then discarded                                   |
| Google OAuth client ID         | Public                               | Build configuration                         | Anyone                                                    | Not sensitive                                                  |
| Drive file ID                  | Internal locator                     | `localStorage`                              | Device user                                               | Until sign-out/browser clear                                   |
| OAuth client secret            | **Never used**                       | Nowhere                                     | Nobody                                                    | Not applicable                                                 |
| Backup JSON / CSV exports      | Confidential personal                | Wherever the teacher saves them             | Whoever has the files                                     | Teacher-controlled                                             |
| Source code                    | Proprietary                          | Repository                                  | Authorised collaborators                                  | Repository policy                                              |
| Test fixtures                  | Synthetic, non-personal              | Repository                                  | Anyone with repository access                             | Repository policy                                              |

There is no automatic retention or deletion engine. Deletion is an owner action in Google Drive and on the device. Retention must follow school policy and applicable law; no legal conclusion is made here.

## 7. Authentication and session

- Google Identity Services browser token model.
- Scope: `https://www.googleapis.com/auth/drive.file` only.
- Access token kept in module memory with an expiry timestamp.
- No refresh token, no cookie session, no password handled by MaSBA.
- Reconnect requires a user gesture.
- Sign-out revokes the token where Google supports it, clears the token and clears the local workspace cache.
- There are no MaSBA user accounts or passwords to hash.

## 8. Authorisation and trust boundaries

Trust boundaries:

1. Browser application ↔ Google APIs (bearer token, TLS).
2. Browser ↔ imported workbook (untrusted bytes).
3. Browser ↔ IndexedDB/localStorage (device-local, not a security boundary against the device user).
4. Teacher's Google account ↔ Drive file (Google's account security).

The browser is not trusted for authoritative decisions. See `docs/ARCHITECTURE.md` §5 for the recorded backend-authority conflict and residual risk.

## 9. Implemented controls

- Restrictive CSP in the production HTML; no inline scripts or event handlers; external frame-buster.
- Least-privilege Google scope; private Drive file; no sharing changes by the app.
- In-memory tokens; no credentials in local storage or logs.
- Optimistic revision check to prevent stale overwrites.
- Pending-edit cache and recovery; explicit conflict resolution.
- Validated marks, scheme structure and workspace referential integrity.
- Blank-versus-zero handling.
- Backup checksum and review-before-restore, with a recovery snapshot.
- CSV formula-injection protection.
- File size (20 MB) and sheet row (5,000) caps.
- No third-party tracking, no advertising pixels, no analytics.
- Source maps disabled in production.
- Dependency audit clean at the time of writing.
- Secret scanning configuration and CI workflow.
- Synthetic test data only.

## 10. Known limitations and residual risks

| Risk                                                                      | Status                                                                                                                       |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| No trusted server authority for calculations or authorisation             | **Open architectural conflict.** Owner decision required. Browser code and the owned Drive file can be altered by the owner. |
| Google integration not verified against a live OAuth client               | **Owner action required.**                                                                                                   |
| Device cache holds learner data until sign-out or browser cleanup         | Residual risk on a shared/unlocked device. Mitigate with device lock and sign-out.                                           |
| Malicious workbook can consume CPU/memory in the tab                      | Mitigated partially by size caps. No worker isolation.                                                                       |
| Browser extensions or malware can read memory and IndexedDB               | Out of MaSBA's control.                                                                                                      |
| `style-src 'unsafe-inline'` is required for React inline style attributes | Accepted low risk; no inline scripts are allowed.                                                                            |
| GitHub Pages cannot set security headers                                  | CSP meta plus frame-buster; no HSTS/CSP header control at origin.                                                            |
| No remote monitoring or alerting                                          | Accepted for Tier 1; in-app status and audit only.                                                                           |
| No MFA enforcement inside MaSBA                                           | Google account responsibility. Owner should enable MFA.                                                                      |
| Retention and deletion are manual                                         | Owner/school policy required.                                                                                                |

## 11. Owner actions before real learner data

1. Create the Google Cloud project, consent screen and Web OAuth client (`docs/setup/GOOGLE_CLOUD_SETUP.md`).
2. Enable MFA on the teacher's Google account.
3. Obtain school approval for processing learner data and confirm retention expectations.
4. Decide whether the no-backend residual risk is acceptable.
5. Approve deployment explicitly.
6. Use a device lock and a dedicated browser profile.

## 12. Verification statement

Verified in this workspace: production build, unit and browser tests, accessibility scan, responsive overflow checks, dependency audit, calculation parity against the supplied workbook. Not verified: live Google OAuth/Drive/Sheets, deployed GitHub Pages site, real-device browser matrix, DAST, penetration testing.
