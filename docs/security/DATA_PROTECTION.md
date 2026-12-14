# Data Protection and Retention

**Technical facts only.** This document does not claim that any legal basis is established or that MaSBA is compliant with the Ghana Data Protection Act or any other law. Those are conclusions for the school and qualified counsel.

## 1. Data inventory (from the actual schema)

| Field / asset                                   | Class                              | Stored where                           | Protection                                          | Who can read                                | Retention                                         |
| ----------------------------------------------- | ---------------------------------- | -------------------------------------- | --------------------------------------------------- | ------------------------------------------- | ------------------------------------------------- |
| `Learner.fullName`                              | Personal, confidential             | Drive Sheets; IndexedDB cache; exports | TLS to Google; Drive access control; device profile | Teacher, Google account holder, device user | Until deleted by owner                            |
| `MarkEntry.value`                               | Personal educational, confidential | Same                                   | Same                                                | Same                                        | Same                                              |
| Derived totals and positions                    | Personal educational               | Recomputed; snapshots in exports       | Same                                                | Same                                        | Same                                              |
| `ClassGroup`, `Term`, `AcademicYear`, `Subject` | Internal                           | Same                                   | Same                                                | Same                                        | Same                                              |
| `AuditEntry`                                    | Internal / confidential            | Same                                   | Same                                                | Same                                        | Capped at 500 in workspace                        |
| Google access token                             | Secret                             | **RAM only**                           | Short-lived bearer token                            | Running browser process                     | About 1 hour                                      |
| OAuth client ID                                 | Public                             | Build config                           | None needed                                         | Anyone                                      | Repository life                                   |
| Drive file ID                                   | Internal locator                   | `localStorage`                         | None needed without a token                         | Device user                                 | Until cleared                                     |
| Backup JSON                                     | Confidential personal              | Teacher-chosen location                | Whatever storage the teacher uses                   | Whoever has the file                        | Teacher-controlled                                |
| CSV exports                                     | Confidential personal              | Teacher-chosen location                | Same                                                | Same                                        | Teacher-controlled                                |
| IndexedDB workspace / pending / recovery        | Confidential personal              | Browser profile                        | OS account and disk encryption only                 | Device user                                 | Until save confirmed, sign-out or browser cleanup |

Collected data is limited to learner names, class/term/subject structure and assessment marks. MaSBA does not collect date of birth, address, phone, email, photograph, health data or guardian details for learners.

## 2. Why the data is processed

The declared purpose is recording and reporting teacher assessment marks for a class. Any additional use is outside MaSBA.

## 3. Third parties and transfers

- **Google LLC** provides identity, Drive and Sheets. Data may be processed on Google infrastructure outside Ghana. This is a technical fact about the integration, not a legal assessment of transfer requirements.
- No analytics, advertising, tracking, crash-reporting or other third-party SDK is included.
- No data is sold.

## 4. Encryption

| Layer                 | Fact                                                                                                                       |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| In transit            | HTTPS/TLS to GitHub Pages and Google APIs.                                                                                 |
| Drive at rest         | Google encrypts customer content at rest under its own platform controls. MaSBA relies on that, not on its own encryption. |
| Device cache          | **Not application-encrypted.** Protected only by the OS account, device lock and any full-disk encryption.                 |
| Backups / CSV exports | **Not encrypted by MaSBA.** Depends on where the teacher stores them.                                                      |

Owner action: store exports in an access-controlled location and consider encrypting them.

## 5. Access control

- One teacher account. No sharing inside MaSBA.
- The Drive file is created private. MaSBA never changes sharing.
- The device cache is accessible to anyone using the browser profile.

## 6. Retention and deletion

No automatic retention or deletion is implemented.

| Data                  | Deletion route                                                       | Notes                                                      |
| --------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------- |
| Drive data file       | Delete or trash in Google Drive by the owner                         | Google version history/trash may retain copies temporarily |
| Local workspace/cache | Settings → sign out and clear device cache, or clear browser storage | Sign-out does not delete the Drive file                    |
| Pending/recovery copy | Cleared after confirmed save, or manually in Settings                |                                                            |
| Backup JSON / CSV     | Delete the files where saved                                         | MaSBA has no copy                                          |
| Browser downloads     | Delete from the device                                               |                                                            |

**Retention period: OWNER DECISION REQUIRED.** The school's policy and applicable law must define how long marks and backups are kept. MaSBA makes no assumption. A reasonable starting point, for the owner to approve, is to keep the current academic year plus the period the school requires for report disputes, and then delete. Do not treat this sentence as a legal requirement.

## 7. Data subject requests

There is no automated data-subject request workflow. A parent or learner request should go through the school and the teacher. MaSBA can provide the learner's record view, a learner CSV and correction through the Learners page. Deletion would be an owner action in Drive and on saved exports.

## 8. Logging and error leakage

- No learner name or mark is written to application logs by MaSBA.
- Google error bodies are not echoed to the UI.
- Browser developer tools and Google API request logs may still contain file IDs and metadata. Access tokens are not logged by MaSBA.
- The audit trail stores summaries that may include a learner name and mark, because that is its purpose. It is stored in the same private Drive file.

## 9. Security incidents

Follow `docs/operations/INCIDENT_RESPONSE.md`. Whether notification is required is a decision for the school and its counsel, not something MaSBA can determine.

## 10. Questions the school must answer before real use

1. Is the school the data controller, the teacher, or both?
2. What lawful basis applies?
3. What retention period and deletion process are required?
4. May learner data be stored in a teacher's personal Google Drive, or must a school-controlled account be used?
5. Are cross-border storage and Google terms acceptable?
6. Who handles parent requests and breach notification?
7. Is a data protection impact assessment required?

Until these are answered, real learner information should not be entered.
