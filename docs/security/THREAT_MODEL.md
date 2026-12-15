# Threat Model

**Method:** STRIDE plus product-specific abuse cases.
**Scope:** MaSBA static SPA, its Google Drive data file, device cache, imported workbooks and exports.
**Date:** 14 December 2026.

## 1. Assets

| Asset                               | Why it matters                                                                    |
| ----------------------------------- | --------------------------------------------------------------------------------- |
| Learner names and marks             | Confidential personal/educational data. Harm from disclosure, alteration or loss. |
| Subject and overall positions       | Derived decisions that affect report cards.                                       |
| Google access token                 | Bearer credential for the MaSBA Drive file while valid.                           |
| Drive data file                     | Authoritative persisted copy for the teacher.                                     |
| Backups and CSV exports             | Copies of personal data outside the Drive controls.                               |
| Device cache and recovery copy      | Personal data at rest in the browser profile.                                     |
| Audit trail                         | Accountability and recovery evidence.                                             |
| Application source and dependencies | Supply-chain integrity.                                                           |

## 2. Actors

- Teacher/data Class Teacher (legitimate).
- Google account Class Teacher (same person normally).
- Anonymous internet visitor.
- Malicious or careless insider with the unlocked device.
- Attacker with a stolen Google token or account.
- Malicious workbook author.
- Compromised or malicious dependency/extension.
- School administrator or third party who might receive exports.

## 3. Trust boundaries and entry points

1. **Network → browser:** static assets from GitHub Pages.
2. **Browser → Google APIs:** TLS plus bearer token.
3. **Imported workbook → application:** untrusted bytes and strings.
4. **Application → IndexedDB/localStorage:** device-local storage, readable by the device profile.
5. **Application → exported files/backup:** leave the controlled browser environment.
6. **Google account → Drive file:** Google's own account security.
7. **Clipboard → marks grid:** untrusted pasted text.

## 4. STRIDE analysis

### Spoofing

| ID  | Threat                                                              | Mitigation                                                                                 | Residual                                                                                       |
| --- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| S1  | Attacker obtains a Google access token and impersonates the teacher | Short-lived token, memory only, `drive.file` scope, reconnect gesture. Revoke on sign-out. | Token theft via malware/extension is possible. Google account MFA is an Class Teacher control. |
| S2  | A similar learner name is treated as another learner                | Never auto-merge; explicit decision; permanent IDs.                                        | Human error remains.                                                                           |
| S3  | Phishing page imitates MaSBA                                        | No credentials are collected by MaSBA; the Google consent screen is the only auth surface. | User may still be phished outside the app.                                                     |

### Tampering

| ID  | Threat                                                | Mitigation                                                                                                  | Residual                                                                                                  |
| --- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| T1  | Malicious workbook manipulates parser or app state    | SheetJS 0.20.3, no dynamic evaluation of workbook content, 20 MB and 5,000-row caps, preview before commit. | Parser vulnerability or CPU exhaustion is still possible.                                                 |
| T2  | Teacher or attacker edits the Drive workbook directly | Revision marker and independent recalculation detect mismatch in some flows.                                | The file Class Teacher can always alter data. No server authority.                                        |
| T3  | Concurrent tabs overwrite each other                  | Revision check in `_meta`; local repository checks stored revision; conflict UI.                            | Check-then-write is not atomic across the network; a narrow race remains.                                 |
| T4  | Backup file is modified                               | SHA-256 checksum plus schema/referential validation.                                                        | A crafted backup can recompute its own checksum. Restore is reviewed and snapshots the current workspace. |
| T5  | CSV formula injection alters a spreadsheet            | Risky prefixes are escaped; unit tested.                                                                    | Some spreadsheet-specific formulas may evade a prefix allow-list.                                         |
| T6  | Malicious pasted clipboard content                    | Parsed as numbers; invalid values rejected; no code execution.                                              | Large paste can create many marks in one action; undo is available.                                       |

### Repudiation

| ID  | Threat                          | Mitigation                                    | Residual                                                                                                                      |
| --- | ------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| R1  | Dispute over who changed a mark | Audit entries with timestamp and actor label. | The actor is a fixed label, not a cryptographically authenticated identity. The Google account is the only external identity. |

### Information disclosure

| ID  | Threat                                          | Mitigation                                                                            | Residual                                                                                          |
| --- | ----------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| I1  | Drive file accidentally made public             | MaSBA never changes sharing; file is created private.                                 | The Class Teacher can still share it. School policy must cover this.                              |
| I2  | Learner data in logs, screenshots, CI or source | No learner logging; synthetic fixtures; gitignored real workbook; no analytics.       | A developer could still commit data. Gitleaks does not detect names/marks. Human review required. |
| I3  | Stolen or lost device                           | Sign-out clears cache; OS disk encryption and device lock are Class Teacher controls. | IndexedDB is not app-encrypted. Full access is possible on an unlocked profile.                   |
| I4  | Shoulder surfing                                | Not a technical control.                                                              | Physical privacy required.                                                                        |
| I5  | Browser extension reads memory/IndexedDB        | No technical control from the page.                                                   | Use a clean browser profile.                                                                      |
| I6  | Tokens in storage or logs                       | Memory only; no token logging.                                                        | A compromised browser can still read memory.                                                      |
| I7  | Exports left on a shared computer               | Teacher guidance; no automatic export.                                                | Owner must delete files.                                                                          |

### Denial of service

| ID  | Threat                                     | Mitigation                                                     | Residual                                                             |
| --- | ------------------------------------------ | -------------------------------------------------------------- | -------------------------------------------------------------------- |
| D1  | Huge or malformed workbook freezes the tab | Size and row caps; client-side only.                           | No worker isolation. A crafted file under the cap can still be slow. |
| D2  | Google API outage or quota                 | Clear offline state, pending cache, bounded retry.             | Teacher cannot sync until Google recovers.                           |
| D3  | Accidental deletion of the Drive file      | Google Drive trash/version history; JSON backups; CSV exports. | No automatic backup by MaSBA. Owner must keep backups.               |

### Elevation of privilege

| ID  | Threat                                         | Mitigation                                                                                                    | Residual                                                                                  |
| --- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| E1  | Anonymous visitor accesses learner data        | Host serves only static assets; data lives in the teacher's Drive/device. There is no shared server database. | None identified at the host layer.                                                        |
| E2  | Malicious backup escalates to data replacement | Restore is reviewed, validated, confirmed and snapshotted.                                                    | The teacher can still approve a bad but valid backup.                                     |
| E3  | Tampered frontend code grants authority        | GitHub repository controls, pinned CI actions, gitleaks, review.                                              | An Class Teacher with repository access can change code. No backend to enforce otherwise. |

## 5. Product abuse cases

| ID  | Scenario                                      | Expected behaviour                                                          | Status                                                                                                               |
| --- | --------------------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| A1  | User double-clicks Save or Finalize           | One state transition; updated UI                                            | Finalize is a single store update. Buttons are not disabled during async save; the store serializes in-flight saves. |
| A2  | Refresh during a save                         | Pending snapshot is recovered or conflict is shown                          | Implemented, not exercised against live Google                                                                       |
| A3  | Two tabs edit the same class                  | Second save gets a conflict                                                 | Implemented; narrow race remains                                                                                     |
| A4  | Blank exam mark treated as zero               | Result is incomplete; no final position                                     | Verified by unit tests                                                                                               |
| A5  | Zero entered deliberately                     | Counts as entered and ranks as zero                                         | Verified by unit tests                                                                                               |
| A6  | Exam mark above 100                           | Rejected                                                                    | Verified by unit tests and E2E                                                                                       |
| A7  | Paste marks from another subject's layout     | Values are validated against the target subject's maxima                    | Implemented                                                                                                          |
| A8  | Import duplicate worksheet silently           | Blocked until an explicit decision                                          | Verified in import tests                                                                                             |
| A9  | Restore a backup over newer data              | Review plus recovery snapshot                                               | Verified by E2E                                                                                                      |
| A10 | Token expires mid-entry                       | Marks stay pending; reconnect prompt; cache retained                        | Implemented, not exercised live                                                                                      |
| A11 | Drive file shared or deleted by Class Teacher | MaSBA reports a clear error; does not recreate over a deleted file silently | Partly implemented; file search may create a new file if the old one is missing                                      |
| A12 | School changes a learner's name mid-term      | Name edit keeps the same ID and marks                                       | Implemented                                                                                                          |
| A13 | Learner transfers                             | Status set to transferred; excluded from active ranking; history kept       | Implemented                                                                                                          |

## 6. Assumptions

- One teacher uses one Google account.
- The device and browser profile are trusted and protected by a device lock.
- MFA protects the Google account.
- The school authorises processing of learner data.
- No hostile browser extension is installed.
- The GitHub repository is private and access-controlled.
- The teacher keeps independent backups.
- Combining results from several teachers is not assumed. MaSBA stores per-subject results against one learner ID and can carry a source label, but it has **no sharing, authorisation or concurrent-editing design** for multiple teachers.

If any assumption is false, the residual risk increases.

## 7. Risks requiring Class Teacher decision

1. **No backend authority.** Accept for a single-teacher tool, or approve a backend (which changes the hosting constraint).
2. **Live Google integration.** Must be configured and verified.
3. **Device-cache exposure.** Accept OS-level protection, or require app-level encryption (not implemented).
4. **Retention.** School policy must define how long marks and backups are kept.

## 9. Phase 2 additions: Convex backend, offline outbox and PWA

### Assets added

- Convex identity mapping (`tokenIdentifier`) and deployment records.
- Class memberships, invitations and teaching assignments.
- IndexedDB workspace, outbox snapshots and conflict records.
- Service-worker asset cache.
- Device-lock verifier.
- Convex deploy key (CI/Class Teacher only, never frontend).

### Threats and controls

| ID  | Threat                                                | Control                                                                                     | Residual                                                                |
| --- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| C1  | Attacker guesses a class or learner ID                | Server derives the caller from auth and checks membership; missing and forbidden look alike | None identified if functions are used                                   |
| C2  | Invited user self-accepts without invitation          | Invitation is addressed to one user ID and the invited user must match                      | Low                                                                     |
| C3  | Teacher member enters marks for an unassigned subject | `assertSubjectPermission` requires a teaching assignment                                    | Low                                                                     |
| C4  | Stolen Google ID token                                | Short-lived, audience-bound token; Convex verifies it                                       | Token theft via malware remains possible                                |
| C5  | Replayed sync operation duplicates records            | `operationId` stored per user; replay returns the original acknowledgement                  | Low                                                                     |
| C6  | Stale device overwrites newer marks                   | Base-revision check; conflict stored; no last-write-wins                                    | Narrow check-then-write race in remote revision read                    |
| C7  | Malicious workspace payload                           | Field-by-field parser, referential checks, mark range checks, size limits                   | Parser bugs possible; tested with malformed payloads                    |
| C8  | Outbox contains learner data on stolen device         | IndexedDB plaintext; device lock and app PIN; sign-out clears                               | Device compromise remains                                               |
| C9  | Service worker caches student data                    | Only static assets are precached; no API responses cached                                   | Browser cache of page HTML contains no data                             |
| C10 | Stale service worker serves mixed code versions       | Prompt update, `SKIP_WAITING` only on user action, outdated-cache cleanup                   | iOS cache eviction                                                      |
| C11 | Background Sync performs unauthorised writes          | SW only posts a message; tokens stay in the page                                            | None                                                                    |
| C12 | Backup file tampered with                             | Checksum, schema and referential validation, review, recovery snapshot                      | Checksum is not a signature                                             |
| C13 | Convex deploy key leaks                               | Kept in Class Teacher/CI secret store; frontend has only the public URL                     | Owner must rotate if exposed                                            |
| C14 | Managed backend lacks our metrics endpoint            | Documented exception; Convex dashboard and logs                                             | Alerting gap                                                            |
| C15 | Device PIN brute force                                | PBKDF2 verifier, local-only, no lockout yet                                                 | Short PIN can be brute-forced offline; device lock is the real boundary |
| C16 | App update during marks entry                         | Update prompt defers activation                                                             | User could reload mid-draft                                             |

### Trust boundaries added

- Page ↔ Convex functions (authenticated, server-authoritative).
- Page ↔ service worker (static assets and a sync nudge only).
- Outbox ↔ cloud revision (revision check).

### Out of scope

- Convex's internal infrastructure and account security.
- Malware or a compromised operating system.
- Physical coercion.
- Simultaneous multi-teacher editing, which is not implemented.
- Payment or financial flows, because there are none.

## 10. Out of scope

- Google's and Convex's internal infrastructure and account security.
- Malware or a compromised operating system.
- Physical coercion.
- Multi-tenant isolation beyond the implemented class memberships, because MaSBA is not a multi-tenant SaaS platform.
- Payment or financial flows, because there are none.

## Phase 3 threat updates

- Untrusted sync payloads are parsed and size-limited; snapshot replacement is restricted to the owning teacher. Shared edits use per-record operations with fresh authorisation, so a revoked or downgraded teacher cannot replay old permissions.
- Concurrent edits to the same mark are detected by comparing the caller's base value. Different marks do not block each other.
- Offline drafts and outbox records are encrypted at rest when a recovery vault is unlocked. A locked device without the passphrase exposes ciphertext only.
- Telemetry scrubs learner names, marks, emails, tokens and headers before leaving the browser. No DSN is configured, so no events are currently transmitted.
- Managed Convex has no Class Teacher-controlled metrics endpoint. The residual observability gap and its alternatives are recorded in the security profile.
