# Class Teacher model report

**Date:** 15 December 2026
**Recommendation:** **READY FOR STAGING ACCEPTANCE of the Class Teacher model**, with the limits listed in section 11.

## 1. Repository

| Item          | Value                                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------------------------- |
| Branch        | `main`                                                                                                         |
| Commit        | The latest commit on `main` that contains this report (see `git log -1`); the previous candidate was `1247e39` |
| Working tree  | Clean after the final commit                                                                                   |
| Remote action | None                                                                                                           |

## 2. Old architecture and changes

**Before:** `classMemberships.role` was `owner | teacher | viewer`. `owner` was created at class creation and was permanently privileged. `classes.ownerUserId` selected classes for snapshot pull and push. There was no handover and no role change after acceptance.

**Now:**

- `class_teacher` is the sole class-administration role.
- `subject_teacher` is scoped to subject assignments.
- `viewer` is read-only.
- Authority is read from the current active membership, never from the original creator.
- The creator becomes the first Class Teacher automatically at creation.
- Only an accepted handover changes the Class Teacher.
- Snapshot pull includes every class the teacher is an active member of, so a new Class Teacher receives the same records after a handover.
- Snapshot push is restricted to the current Class Teacher and preserves shared subjects, schemes and marks.

## 3. Final role and permission matrix

| Capability                       | Class Teacher              | Subject Teacher    | Viewer             |
| -------------------------------- | -------------------------- | ------------------ | ------------------ |
| Manage class roster              | Yes                        | No                 | No                 |
| Invite teachers / viewers        | Yes                        | No                 | No                 |
| Assign subjects                  | Yes                        | No                 | No                 |
| Revoke access                    | Yes                        | No                 | No                 |
| Enter marks in assigned subjects | Yes                        | Yes                | No                 |
| Submit subjects                  | Yes                        | Yes (assigned)     | No                 |
| Finalize overall results         | Yes                        | No                 | No                 |
| Initiate handover                | Yes                        | No                 | No                 |
| Accept handover                  | Only when proposed to them | Only when proposed | Only when proposed |
| Manage memberships               | Yes                        | No                 | No                 |

## 4. Schema and migration

- `classTeacherHandovers` table added with class, from/to, status, disposition, retained subjects, note and timestamps.
- Membership roles migrated from `owner`/`teacher` to `class_teacher`/`subject_teacher`, with permissions normalised.
- Invitations migrated to `subject_teacher`/`viewer`.
- Development migration result: **3 memberships, 1 invitation, 0 ambiguous classes, 0 classes missing a Class Teacher**.
- The migration is idempotent and reports ambiguity instead of silently guessing.
- No class, learner, mark or audit record was deleted.
- Production was not touched.

**Remaining metadata:** `academicYears.ownerUserId`, `terms.ownerUserId` and `classes.ownerUserId` still exist as creator metadata fields. They no longer grant class authority. Renaming them is a further schema migration and is recorded as a remaining task, not claimed as done.

## 5. Class creation

**VERIFIED LOCALLY.** `classes:create` inserts the class and a `class_teacher` membership with full permissions. There is no role-selection step. Device-only classes remain local.

## 6. Invitations

**VERIFIED LOCALLY.** Invitations accept only `subject_teacher` or `viewer`. Acceptance never grants class administration. Self-promotion is impossible because no invitation can carry the Class Teacher role. Backend tests cover viewer read-only and subject scoping.

## 7. Handover

**VERIFIED LOCALLY** in `convex/collab.test.ts` (14 tests total):

- Initiating creates a pending record and does not change authority.
- Cancelling works for the initiating teacher.
- Accepting atomically sets the receiver as the only active Class Teacher.
- The previous teacher receives the chosen disposition (`viewer` in the test) and loses mark permissions.
- The previous Class Teacher can no longer initiate.
- Duplicate acceptance is idempotent.
- A subject teacher cannot initiate.
- Two classes never share authority.

**IMPLEMENTED BUT NOT VERIFIED LIVE:** the handover panel in Settings (propose, accept, cancel, history).

## 8. Multi-class scenarios

**VERIFIED LOCALLY.** A teacher who is Subject Teacher in one class and Class Teacher in another can administer only the latter; the reverse teacher cannot administer the first.

## 9. Pending offline work and recovery

- Pending collaboration operations are retained when a teacher is revoked; the server rejects them and the UI shows them for review.
- Handover does not delete local outbox records or drafts.
- After a handover, the previous teacher's queued writes are re-authorised at apply time and rejected unless they retained a matching subject assignment.
- No silent last-write-wins.

**OWNER ACTION REQUIRED:** exercise a handover with a real pending offline edit in the second profile.

## 10. Security and test results

| Check                        | Result                                   |
| ---------------------------- | ---------------------------------------- |
| `npm test`                   | 142 passed, 23 files                     |
| Playwright                   | 43 passed, 9 environment-dependent skips |
| Typecheck / Convex typecheck | Passed                                   |
| Lint / formatting            | 0 problems / clean                       |
| Build                        | Passed, 19 precache entries              |
| Semgrep / Gitleaks / audit   | 0 findings / 0 leaks / exit 0 at high    |
| Authenticated DAST           | BLOCKED until staging is published       |

## 11. Remaining limitations and owner actions

1. Live handover acceptance between two Google profiles is not yet executed.
2. `ownerUserId` creator-metadata fields remain to be renamed in a future migration.
3. No account-loss recovery exists. If a Class Teacher loses their Google account, no ordinary teacher can seize the class. A controlled, auditable recovery process needs an owner decision.
4. Authenticated DAST, phone acceptance and teacher acceptance remain outstanding.

## 12. Recommendation

The Class Teacher model is coherent, server-enforced and ready for staging acceptance. It is not yet live-verified as a two-account handover.
