# Production deployment plan

**Status:** Prepared only. Nothing is deployed. Production Convex, billing and frontend publication are not approved.

## 1. Environment separation

| Item              | Development (exists)         | Production (does not exist)                   |
| ----------------- | ---------------------------- | --------------------------------------------- |
| Convex deployment | `dev/saviour-amegayie`       | Separate production deployment, owner-created |
| Convex URL        | Development host             | Production host, never reused                 |
| Deploy key        | Development-scoped in `.env` | Production key in owner/CI secret store only  |
| Frontend          | Local / staging              | `https://delkay-byte.github.io/MaSBA/`        |
| Data              | Synthetic                    | Real learner records only after acceptance    |

Never copy the development `CONVEX_DEPLOY_KEY`, the Neon key or any Google token into the production frontend.

## 2. Production environment variables (names only)

Frontend (public):

- `VITE_GOOGLE_CLIENT_ID`
- `VITE_CONVEX_URL`
- `VITE_BASE_PATH`
- `VITE_APP_RELEASE`
- `VITE_SENTRY_DSN` (optional; the approved exception means it can stay empty)

Backend (private, Convex environment):

- `GOOGLE_CLIENT_ID`

CI secrets:

- `CONVEX_DEPLOY_KEY` (production-scoped, in the GitHub environment secret store)

## 3. Production Convex procedure (owner-approved only)

1. Owner creates the production deployment and keeps the production deploy key in CI secrets.
2. `npx convex deploy` with the production key deploys schema, indexes and functions. This command is not run in this phase.
3. Set `GOOGLE_CLIENT_ID` on the production deployment.
4. Configure Convex auth for Google OIDC exactly as in development.
5. Do not copy development data. Production starts empty.

## 4. Authentication

- Google OAuth client origin must include the production Pages origin.
- Only a Google ID token authenticates Convex; the Drive access token never does.
- MFA on the owner Google account is required.

## 5. Access control and data isolation

- Class access through active memberships.
- Subject access through teaching assignments.
- Owner-only structural snapshots.
- Shared subjects and their schemes are preserved during snapshot apply.
- Audit rows for sensitive mutations.

## 6. Backup and recovery

- Google Drive JSON backup with `drive.file`.
- Local full backup and CSV exports.
- Restore shows a preview, verifies the checksum and keeps a recovery copy.
- Older workspaces are normalised after checksum verification.

## 7. Monitoring and audit review

- Convex dashboard logs and `npx convex logs`.
- Durable audit rows: `auditRecords`, `syncOperations`, `subjectSubmissions`.
- Optional browser Sentry only if a DSN exists.
- Approved observability exception: `docs/security/OBSERVABILITY.md`.

## 8. Incident response

- Revoke a compromised OAuth grant at `https://myaccount.google.com/permissions`.
- Rotate the affected Convex deploy key.
- Never paste tokens into issues or logs.
- Restore from a verified Drive backup if local data is lost.
- See `docs/operations/INCIDENT_RESPONSE.md`.

## 9. Rollback and versioning

- Frontend: redeploy the previous Pages artefact; the release tag is `VITE_APP_RELEASE`.
- Backend: redeploy the previous commit with `npx convex deploy`; schema changes must remain backward-compatible.
- Data: keep backups before any migration.

## 10. Migration and compatibility

- `normalizeWorkspace` fills missing settings and collections.
- Backup schema version is checked; an unsupported version is refused, not guessed.
- No automatic deletion of learner records.

## 11. Post-deployment verification

1. Sign in with a real owner account and confirm `users:me`.
2. Create a class, learner, subject and marks; confirm server results.
3. Confirm an unauthenticated call returns `UNAUTHENTICATED`.
4. Confirm another account cannot read the class.
5. Create and restore a Drive backup.
6. Inspect audit rows and Convex logs.
7. Install the PWA on a phone and repeat the offline journey.

## 12. Cost and account setup (owner action)

Convex Professional may be needed for backend exception reporting or log streaming. Paid billing is not activated. Any cost decision belongs to the owner.
