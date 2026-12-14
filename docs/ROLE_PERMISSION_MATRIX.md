# Role and Permission Matrix

MaSBA is a single-teacher application. It has **no application-level user accounts, no student accounts and no administrator console**. Authorisation is therefore split between:

1. **Google account and OAuth scope** for the Drive data file.
2. **Device/browser access** for the local IndexedDB cache and in-memory session.
3. **Application business rules** for what the teacher can do to records (for example, locking finalized results).

This is not a multi-tenant system. Do not describe it as one.

## 1. Principals

| Principal            | Description                                                      | Authority                                                                                  |
| -------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Teacher (data owner) | The single human user, signed in with her own Google account.    | Full use of her own data.                                                                  |
| Google account owner | Same person in normal operation. Owns the Drive file.            | Full Drive access outside MaSBA, by virtue of ownership.                                   |
| Device user          | Anyone who can use the unlocked browser profile.                 | Can read cached learner data and an active in-memory session.                              |
| Student              | Learner whose marks are recorded.                                | No account, no access.                                                                     |
| Administrator        | None in the application.                                         | Not applicable.                                                                            |
| Anonymous visitor    | Anyone opening the public URL.                                   | Sees the application shell and welcome screen only. No learner data is served by the host. |
| Attacker             | Malicious site, stolen token, stolen device, malicious workbook. | Depends on compromise. See threat model.                                                   |

## 2. Capability matrix

Legend: **Yes** = implemented; **No** = not available; **Cond.** = conditional.

| Capability                         | Teacher (own account) | Device user without Google session | Student | Anonymous | Notes                                                                  |
| ---------------------------------- | --------------------- | ---------------------------------- | ------- | --------- | ---------------------------------------------------------------------- |
| Open the app                       | Yes                   | Yes                                | Yes     | Yes       | Static page.                                                           |
| See learner data                   | Yes                   | Cond.                              | No      | No        | Only if local cache/session exists on that device.                     |
| Import a workbook                  | Yes                   | Cond.                              | No      | No        | Requires the app session; local mode allowed before Google connection. |
| Edit marks                         | Yes                   | Cond.                              | No      | No        | Blocked while finalized.                                               |
| Finalize subject results           | Yes                   | Cond.                              | No      | No        | Requires complete subject results.                                     |
| Finalize overall results           | Yes                   | Cond.                              | No      | No        | Requires all learners complete.                                        |
| Reopen results                     | Yes                   | Cond.                              | No      | No        | Requires a reason; audited.                                            |
| Configure schemes and weights      | Yes                   | Cond.                              | No      | No        | Changes affect calculations.                                           |
| Choose the subjects she teaches    | Yes                   | Cond.                              | No      | No        | `assignedToMe`; does not change overall inclusion.                     |
| Choose subjects for overall        | Yes                   | Cond.                              | No      | No        | `includeInOverall`.                                                    |
| Add/edit learners                  | Yes                   | Cond.                              | No      | No        | IDs are permanent.                                                     |
| Export CSV                         | Yes                   | Cond.                              | No      | No        | Contains personal data.                                                |
| Download full backup               | Yes                   | Cond.                              | No      | No        | Contains personal data.                                                |
| Restore backup                     | Yes                   | Cond.                              | No      | No        | Recovery snapshot taken first.                                         |
| Connect Google Drive               | Yes                   | No                                 | No      | No        | Requires Google sign-in popup.                                         |
| Read/write the Drive file directly | Yes                   | No                                 | No      | No        | Google account access, outside MaSBA.                                  |
| Delete the Drive file              | Yes                   | No                                 | No      | No        | Done in Google Drive by the owner.                                     |
| Change Drive sharing               | Yes                   | No                                 | No      | No        | Done by the owner. MaSBA never does it.                                |
| Clear local cache                  | Yes                   | Cond.                              | No      | No        | Settings → sign out, or browser settings.                              |

## 3. Application-level restrictions

| Rule                                   | Enforced where                                      | Bypassable by the owner?                                                                  |
| -------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Marks must be within component maxima  | UI, `setMark`, `setMarksBulk`, workspace validation | Yes, by editing browser code or the Drive file. This is the backend-authority limitation. |
| Finalized marks are locked             | `assertEditable` in the data layer                  | Yes, by reopening through the UI (audited) or by altering code/data.                      |
| Finalization requires complete results | Results page                                        | Yes, by altering code.                                                                    |
| Invalid backup is rejected             | Schema/checksum/referential checks                  | A crafted backup that passes checks is still possible.                                    |
| Google scope is `drive.file` only      | OAuth request                                       | The user could grant another app broader access; MaSBA cannot.                            |
| Tokens stay in memory                  | Auth module and repository design                   | A malicious browser extension or compromised device can read memory.                      |

## 4. Explicit non-goals

- No per-tenant or per-branch roles.
- No teacher-to-teacher sharing inside MaSBA.
- No student or parent portal.
- No approval workflow by a second human.
- No server-side policy enforcement point.

### 4.1 Other teachers

There is no "other teacher" role in the application. A subject may carry an optional source label, and the data model keeps results per subject against one master learner ID, so results could be combined later. That is not a sharing feature. Several teachers editing the same records would require an explicit authentication, authorisation, conflict and audit design. It is **not implemented**, and MaSBA assumes one teacher per workspace.

## 5. Owner actions for real deployment

- Secure the Google account with a strong password and MFA.
- Use a device lock and a dedicated browser profile.
- Confirm school approval before storing real learner data.
- Decide whether a backend is required to satisfy BloomCore's server-authority principle.
