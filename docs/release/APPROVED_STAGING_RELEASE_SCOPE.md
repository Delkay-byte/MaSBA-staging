# Approved staging release — scope isolation report

Date: 16 December 2026. Prepared without committing, pushing, deploying or publishing
anything. The release candidate lives in an isolated worktree so the main working copy
keeps every uncommitted change, including the excluded session work.

- Candidate worktree: `%USERPROFILE%\.deepai-code\worktrees\MaSBA\t3-ce1a9133`
- Candidate branch: `deepai-code/isolate-approved-staging-release` (no commits)
- Base commit: `85bf7fbb` (`85bf7fbb docs(release): record collaboration queue publication`)
- Preserved session work: `%USERPROFILE%\Documents\DScience\MaSBA-preserved\session-feature-2026-12-16\`

## 1. What this release contains

Approved scope only:

- Cloud Sync (bounded workspace pull, staged pull pages, sync diagnostics).
- Teacher assignment and access (class memberships, handovers, role matrix).
- Mobile marks entry (student entry, drafts, Save All, blank versus zero).
- Notification feed (bell, teacher messages, notification kinds).
- Associated validation fixes (marks, imports, student entry, drafts).

## 2. What is excluded

The persistent Google-session feature is not part of this release. It is absent from the
candidate in source, generated API, tests, documentation and environment-variable
contracts:

| Excluded item                                           | State in candidate                                          |
| ------------------------------------------------------- | ----------------------------------------------------------- |
| `convex/session.ts` and `convex/session.test.ts`        | not present                                                 |
| `sessions` table in `convex/schema.ts`                  | **retained as a dormant declaration only** — see section 2a |
| `session` entry in `convex/_generated/api.d.ts`         | byte-identical to the base commit                           |
| `src/cloud/SessionProvider.tsx`, `sessionClient.ts`     | not present                                                 |
| `src/cloud/sessionState.ts`, `sessionLifecycle.test.ts` | not present                                                 |
| `tests/e2e/session.spec.ts`                             | not present                                                 |
| `docs/security/SESSION_SECURITY.md`                     | not present                                                 |
| `docs/architecture/AUTHENTICATION_AND_SESSIONS.md`      | not present                                                 |
| `docs/release/PERSISTENT_SESSION_REPORT.md`             | not present                                                 |
| `GOOGLE_CLIENT_SECRET`, `SESSION_ENCRYPTION_KEY`        | not referenced anywhere                                     |
| Session lifecycle guard in `NotificationBell`           | replaced by account-scoped state                            |

### 2a. Dormant `sessions` table declaration

The development Convex deployment (`dev:fast-meerkat-264`) already contains an empty
`sessions` table. An earlier `npx convex codegen` had pushed that table definition to the
development deployment together with its schema, although no session function, client
code, configuration or environment variable is deployed. To keep the candidate schema
consistent with the deployed development schema, and to avoid any question of the table
being treated as removed by a schema push, `convex/schema.ts` keeps **only the table
declaration** — same fields and indexes as deployed — under a comment that marks it
dormant.

What is deliberately NOT in the candidate:

- no `convex/session*.ts` module, function or test;
- no session entry in `convex/_generated/api.d.ts` (it is byte-identical to base);
- no frontend session provider, client, state or lifecycle code;
- no `GOOGLE_CLIENT_SECRET` or `SESSION_ENCRYPTION_KEY` environment variables, and no
  authentication-settings change;
- no session records created, no table removed and no record deleted.

The table stays empty and is not read or written by any candidate code. The table's
existence in the development deployment predates this release and is preserved, not
introduced.

Files that carried both approved and session changes were restored to their approved
behaviour, not reverted wholesale:

- `src/main.tsx`, `src/cloud/googleIdentity.ts`, `src/cloud/convexGateway.ts` and the
  authentication function in `src/cloud/collabGateway.ts` match the base commit exactly.
- `src/components/SharedClassesCard.tsx` keeps every membership and assignment change and
  returns to `useGoogleAuthStatus` / `googleAuthLabel`.
- `src/pages/SettingsPage.tsx` keeps the snapshot summary, the collaboration summary, the
  role explanation and the pending-count diagnostic, and returns to the approved Google
  sign-in, sign-out and status-label behaviour.
- `src/pages/MessagesPage.tsx`, `src/pages/ClassesPage.tsx` and `src/app/access.ts` use the
  shared `useGoogleAuthStatus` instead of a session status.

Behaviour that is not part of the release is not silently altered: where a screen needs to
know whether a Google account is signed in, it uses the approved in-memory status hook.

## 3. Notification unread-state correction

Unread state was global per browser profile, so a second Google account in the same profile
inherited the first account's seen notices. It is now scoped per account (see
`src/components/notificationSeen.ts`):

- One key per account: `masba.notifications.v2.seen.<convexUserId>`, derived from the
  verified identity returned by `users:me`. No email, name or token is used or stored.
- The identity is unknown until the backend answers. Nothing is written while it is unknown,
  so a signed-out open can never claim or overwrite an account's state.
- The previous selection is never carried into a different account.
- The legacy global key `masba.notifications.seen` is read as an inheritance source for the
  first account that opens the bell, and is never written or deleted, so an older value is
  still available to any other account.
- Blocked or full storage does not throw and does not lose the feed.
- Notification authorisation and visibility rules are unchanged: the same notices are
  fetched and shown; only the "seen" bookkeeping changed.

## 4. Evidence

See `docs/release/APPROVED_STAGING_RELEASE_EVIDENCE.md`.

## 5. Release boundary

This scope report was written before publication. The authorised Phase A publication is
recorded separately in the Phase A completion report; nothing was removed, reset or
deleted, production was not accessed, and `.workbuddy-ai/` was left untouched and is not
part of the candidate.
