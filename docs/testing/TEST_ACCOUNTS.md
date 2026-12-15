# Synthetic test accounts and regression identities

**Status:** Strategy ready. Live accounts require Class Teacher Google sign-in.

## 1. Why

MaSBA receives new features, so collaboration, permission and offline behaviour must be retestable. Never use real teacher passwords or the Class Teacher's Google password in automation.

## 2. Required roles

| Role                    | Purpose                                       | Access                           |
| ----------------------- | --------------------------------------------- | -------------------------------- |
| Workspace administrator | Invite, assign, revoke, finalize              | Class Class Teacher              |
| Class teacher           | Consolidation, progress, overall finalization | Owner or teacher with `finalize` |
| Single-subject teacher  | Independent marks and submission              | One subject assignment           |
| Multi-subject teacher   | Several subjects, no class-wide rights        | Several assignments              |
| Revoked teacher         | Prove queued writes are rejected              | Membership revoked               |
| Unauthorised user       | Prove isolation                               | No membership                    |

## 3. How identities are created

MaSBA uses Google ID tokens verified by Convex. There is no password login to fabricate. Two supported options:

1. **Development Google test users (recommended).** Add dedicated Google accounts as test users on the OAuth consent screen, sign in once each, then invite them from the Class Teacher account.
2. **Backend fixtures.** `convex-test` creates synthetic identities in-process for automated tests (`convex/masba.test.ts`, `convex/collab.test.ts`). These are not live accounts.

Do not ask a teacher for their personal password.

## 4. Local secrets

If any test-only credential is ever needed, it goes in `.env.test.local`, which is Git-ignored. It must never contain the Class Teacher's Google password, refresh tokens, access tokens, Convex deploy keys or Neon keys. Gitleaks checks that nothing entered history or tracked files.

## 5. Recreating accounts after a development database reset

1. Redeploy the backend: `npx convex dev --once --env-file .env`.
2. Sign in each test Google account once so `users:bootstrap` creates its profile.
3. From the Class Teacher account, create the class, subjects and learners.
4. Invite each teacher (`invitations:invite`) with the intended role and permissions.
5. Accept each invitation while signed in as that teacher.
6. Assign subjects (`subjects:assignTeacher`).
7. For the revoked identity, revoke membership and keep one queued offline operation to prove rejection.
8. Record only account identifiers (email labels), never tokens.

## 6. Automated regression

`convex/collab.test.ts` covers the same role matrix without live Google accounts: different subjects, same-mark conflict, replay, revocation, unauthenticated access, progress view and submission. Keep these tests green whenever permissions change.

## 7. Live collaboration status

**OWNER ACTION REQUIRED.** A second authenticated browser session is needed for the live two-account check described in `docs/ROLE_PERMISSION_MATRIX.md`. Backend tests alone do not prove the live session.

## Exact steps for the second Google identity

1. Sign in to `https://console.cloud.google.com/apis/credentials/consent?project=939269777400` as the project Class Teacher.
2. Open **Audience** (older UI: **OAuth consent screen**).
3. Under **Test users**, choose **Add users**.
4. Enter the second Google account address and save.
5. In MaSBA, sign out of the Google session or use a separate browser profile.
6. Press **Reconnect** or **Connect Google Drive** and choose that account.
7. Accept the invitation sent by the Class Teacher account.
8. Assign the subject from Settings -> Shared classes, or from the class Class Teacher's subject settings.

If the consent screen shows "Access blocked: MaSBA has not completed the Google verification process", the account is not yet a test user. Repeat steps 1-4.

Do not enter a real password in MaSBA, a script or a report.

## Live identities (Phase 8, no credentials recorded)

| Role                  | Account label                   | Status                                                                                                       |
| --------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Class Teacher         | `saviour.amegayie.ds@gmail.com` | **VERIFIED LIVE**: signed in, owns `MaSBA LIVE COLLAB QA`                                                    |
| Class/subject teacher | `amegayiesaviour@gmail.com`     | **VERIFIED LIVE**: signed in on an independent Chrome profile, accepted the invitation, assigned MATHEMATICS |

Both are OAuth test users of the existing Google client. No password, OTP or token was recorded. The remaining mark-level acceptance scenarios are listed in `docs/release/PHASE_8_REPORT.md`.
