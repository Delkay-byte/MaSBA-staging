# Data Protection and Retention

**Technical facts only.** This document does not claim that any legal basis is established or that MaSBA is compliant with the Ghana Data Protection Act or any other law. Those are conclusions for the school and qualified counsel.

## 1. Data inventory (from the actual schema)

| Field / asset                          | Class                                  | Stored where                              | Protection                                           | Who can read                           | Retention                          |
| -------------------------------------- | -------------------------------------- | ----------------------------------------- | ---------------------------------------------------- | -------------------------------------- | ---------------------------------- |
| Learner full name                      | Personal, confidential                 | Convex database; IndexedDB cache; exports | TLS to Convex; Convex access control; device profile | Authorised teacher/member, device user | Until deleted by owner             |
| Gender (optional)                      | Personal, confidential                 | Same                                      | Same                                                 | Same                                   | Same                               |
| Marks, totals, positions               | Personal educational, confidential     | Same                                      | Same                                                 | Same                                   | Same                               |
| Subject scope and source label         | Internal; may contain a teacher's name | Same                                      | Same                                                 | Same                                   | Same                               |
| Intervention and observation notes     | Personal, confidential                 | Same                                      | Same                                                 | Same                                   | Same                               |
| Class/term/subject structure           | Internal                               | Same                                      | Same                                                 | Same                                   | Same                               |
| Audit records                          | Internal, confidential                 | Convex                                    | Same                                                 | Authorised teacher/member              | Deployment policy                  |
| Google ID token                        | Secret                                 | **RAM only**                              | Short-lived bearer token                             | Running browser process                | About 1 hour                       |
| Google Drive access token              | Secret                                 | **RAM only**                              | Short-lived bearer token, `drive.file` scope         | Running browser process                | About 1 hour                       |
| OAuth client ID                        | Public                                 | Build config                              | None needed                                          | Anyone                                 | Repository life                    |
| Convex deployment URL                  | Public locator                         | Build config                              | None needed                                          | Anyone                                 | Deployment life                    |
| Convex deploy key                      | Secret                                 | Owner/CI secret store                     | Protected environment                                | Deployment job only                    | Rotated by owner                   |
| Backup JSON / CSV exports              | Confidential personal                  | Teacher-chosen storage (Drive or device)  | Depends on storage and sharing                       | Whoever has the files                  | Teacher/school policy              |
| IndexedDB workspace, outbox, conflicts | Confidential personal                  | Browser profile                           | OS account, disk encryption, app PIN verifier        | Device user                            | Until saved, cleared or signed out |
| Device-lock verifier                   | Sensitive local verifier               | IndexedDB                                 | PBKDF2-SHA-256, 210k iterations                      | Device profile                         | Until removed                      |

MaSBA collects learner names, optional gender, class structure, marks, and teacher observations/interventions. It does not collect learner date of birth, address, phone, email, photograph, health data or guardian details.

## 2. Purpose

Recording and reporting teacher assessment marks and supporting learners. Any other use is outside MaSBA.

## 3. Third parties and transfers

- **Convex** hosts the authoritative database and backend functions.
- **Google** provides identity and optional Drive backup storage.
- Data may be processed outside Ghana by these providers. That is a technical fact, not a legal assessment.
- No analytics, advertising, tracking or crash-reporting SDK is included.
- No learner data is sent to an AI service.

## 4. Encryption

| Layer                 | Fact                                                                                                                                         |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| In transit            | HTTPS/TLS to GitHub Pages, Convex and Google.                                                                                                |
| Convex at rest        | Managed by Convex under its platform controls. MaSBA relies on that, not on its own encryption.                                              |
| Drive backups at rest | Managed by Google.                                                                                                                           |
| Device cache          | **Not application-encrypted.** Protected by OS account, device lock, disk encryption and the in-app PIN lock (which stores only a verifier). |
| Backups / CSV exports | **Not encrypted by MaSBA.** Depends on where the teacher stores them.                                                                        |

## 5. Access control

- Convex class memberships and subject teaching assignments.
- A single owner per class in the initial workflow.
- Invitations require acceptance.
- The device cache is accessible to anyone using the browser profile.
- The device PIN slows casual access; it is not encryption.

## 6. Retention and deletion

No automatic retention or deletion engine exists.

| Data                   | Deletion route                                                          | Notes                          |
| ---------------------- | ----------------------------------------------------------------------- | ------------------------------ |
| Convex records         | Owner action through the app or Convex dashboard                        | Backups may outlive the record |
| Drive backups          | Delete in Google Drive                                                  | MaSBA has no copy              |
| Local workspace/outbox | Settings → sign out and clear device cache, or browser storage settings | Warns about unsynced changes   |
| Backup JSON / CSV      | Delete where saved                                                      | MaSBA has no copy              |
| Performance snapshots  | Deleted with the class or by owner                                      |                                |

**Retention period: OWNER DECISION REQUIRED.** School policy and applicable law must define it. MaSBA assumes nothing.

## 7. Data-subject requests

There is no automated workflow. Requests should go through the school and teacher. MaSBA can show a learner's record, export a learner CSV and correct details in Learners. Deletion is an owner action across Convex, Drive and saved exports.

## 8. Logging and error leakage

- MaSBA does not log learner names or marks.
- Convex audit records intentionally store summaries that may include a learner name and a mark.
- Google and Convex provider logs may contain metadata. Access tokens are not logged by MaSBA.
- Browser developer tools remain a local exposure path.

## 9. Security incidents

Follow `docs/operations/INCIDENT_RESPONSE.md`. Notification decisions belong to the school and its counsel.

## 10. Questions the school must answer before real use

1. Is the school the data controller, the teacher, or both?
2. What lawful basis applies?
3. What retention and deletion process is required?
4. May learner data be stored in a teacher's Google Drive and a Convex deployment, or must the school control both accounts?
5. Are cross-border storage and the Convex and Google terms acceptable?
6. Who handles parent requests and breach notification?
7. Is a data protection impact assessment required?

Until these are answered, real learner information should not be entered.
