# Role and Permission Matrix

MaSBA has **Convex-authenticated users and class memberships** for a class Class Teacher plus explicitly invited teachers or viewers. There are **no student accounts and no administrator console**. Authorisation is split between:

1. **Google identity** (an ID token verified by Convex) for cloud identity.
2. **Google OAuth scope** (`drive.file`) for optional Drive backups.
3. **Convex class memberships and teaching assignments** for record access.
4. **Device/browser access** for the local IndexedDB cache and in-memory session.

It is not a multi-tenant SaaS platform. Do not describe it as one.

## 1. Principals

| Principal                    | Description                                                      | Authority                                                                                                 |
| ---------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Teacher (data Class Teacher) | The single human user, signed in with her own Google account.    | Full use of her own data.                                                                                 |
| Teacher member               | A teacher invited by the class Class Teacher and accepted.       | View, and optionally enter marks, edit or finalize, limited by class permissions and subject assignments. |
| Viewer member                | An invited read-only member.                                     | View only, if the invitation is accepted.                                                                 |
| Google account Class Teacher | Same person in normal operation. Owns the Drive file.            | Full Drive access outside MaSBA, by virtue of Class Teachership.                                          |
| Device user                  | Anyone who can use the unlocked browser profile.                 | Can read cached learner data and an active in-memory session.                                             |
| Student                      | Learner whose marks are recorded.                                | No account, no access.                                                                                    |
| Administrator                | None in the application.                                         | Not applicable.                                                                                           |
| Anonymous visitor            | Anyone opening the public URL.                                   | Sees the application shell and welcome screen only. No learner data is served by the host.                |
| Attacker                     | Malicious site, stolen token, stolen device, malicious workbook. | Depends on compromise. See threat model.                                                                  |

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
| Delete the Drive file              | Yes                   | No                                 | No      | No        | Done in Google Drive by the Class Teacher.                             |
| Change Drive sharing               | Yes                   | No                                 | No      | No        | Done by the Class Teacher. MaSBA never does it.                        |
| Clear local cache                  | Yes                   | Cond.                              | No      | No        | Settings → sign out, or browser settings.                              |

## 3. Application-level restrictions

| Rule                                   | Enforced where                                      | Bypassable by the Class Teacher?                                                          |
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

There is no automatic "other teacher" access. A subject may carry an optional source label, and the data model keeps results per subject against one master learner ID, so results could be combined later. That is not a sharing feature. Several teachers editing the same records would require an explicit authentication, authorisation, conflict and audit design. It is **not implemented**, and MaSBA assumes one active editor per workspace.

## 5. Phase 2 membership and assignment rules

| Action                              | Class Class Teacher | Teacher member                                                  | Viewer member           |
| ----------------------------------- | ------------------- | --------------------------------------------------------------- | ----------------------- |
| View class, learners and results    | Yes                 | With `view`                                                     | With `view`             |
| Enter marks in a subject            | Yes                 | `enterMarks` **and** a teaching assignment with `canEnterMarks` | No                      |
| Edit learners or subjects           | Yes                 | With `edit`                                                     | No                      |
| Finalize subject or overall results | Yes                 | With `finalize`, and `canFinalize` for the subject              | No                      |
| Invite another teacher              | Yes                 | No                                                              | No                      |
| Revoke an invitation                | Yes                 | No                                                              | No                      |
| Accept an invitation                | n/a                 | Only the addressed user                                         | Only the addressed user |
| Share a class by knowing its ID     | No                  | No                                                              | No                      |

- Invitations must be accepted before access is active.
- A teaching assignment never grants class-level access by itself.
- Class-level permission never grants an unassigned subject's marks.
- Simultaneous multi-teacher editing is not implemented.

## 6. Class Teacher actions for real deployment

- Secure the Google account with a strong password and MFA.
- Use a device lock and a dedicated browser profile.
- Confirm school approval before storing real learner data.
- Deploy Convex and configure Google OIDC before claiming cloud access.

## Phase 3 server enforcement

| Capability                               | Workspace administrator | Class teacher                  | Subject teacher |
| ---------------------------------------- | ----------------------- | ------------------------------ | --------------- |
| Enter marks in assigned subject          | Yes                     | Only if assigned               | Yes             |
| Enter marks in another teacher's subject | No                      | No                             | No              |
| View shared roster                       | Yes                     | Yes                            | Yes             |
| Add / remove / transfer learners         | Yes                     | No                             | No              |
| Submit assigned subject                  | Yes                     | If assigned                    | Yes             |
| Finalize overall class results           | Yes                     | If granted finalize permission | No              |
| Revoke membership and assignments        | Yes                     | No                             | No              |

All rows are enforced in Convex functions. `convex/collab.ts` re-checks membership and teaching assignments when each deferred operation is applied, not only when it was created.

## 6. 2026 enforcement notes

- **Class Teacher identity** is read from active `classMemberships` rows (`role = class_teacher`) only. The Shared Classes card loads members with the class list so the name never falls back to “Not recorded” while loading. Zero active Class Teachers or more than one are reported as a legacy inconsistency; no role is changed automatically. Handover acceptance remains the only path that changes Class Teacher authority.
- **Subject Teacher visibility** is refreshed by a preserve-local pull after invitation acceptance, verified assignment change, revocation, handover acceptance and Shared Classes refresh. Unassigned subjects remain visible read-only in All subjects scope but cannot be edited; a Subject Teacher with no assigned subjects sees an explicit “No subjects assigned to you yet” state in Marks Entry.
- **Verified assignment** in Classes uses active, accepted `subject_teacher` members and `subjects:assignTeacher`. A written teacher name (`teacherLabel`) is labelled “display only — does not grant access” and triggers a legacy warning when no verified teacher is assigned. No automatic name-to-account mapping is performed.
- **Client-side edit gating** (`useClassAccess`) caches only role and permission flags locally (no learner data) so offline entry for a previously downloaded shared class keeps working. The server remains authoritative for every operation.
