# Integrations and Operations

## 1. Identity and tokens

| Item                  | Implementation                                            |
| --------------------- | --------------------------------------------------------- |
| Convex identity       | Google OpenID Connect **ID token**                        |
| Drive backup identity | Google OAuth **access token**                             |
| Scope for Drive       | `https://www.googleapis.com/auth/drive.file` only         |
| Client ID             | Public: `VITE_GOOGLE_CLIENT_ID`                           |
| Client secret         | Never used by MaSBA                                       |
| Token storage         | Memory only, with expiry                                  |
| Refresh               | User-driven sign-in after expiry; no refresh token stored |
| Revocation            | Google revoke on disconnect where available               |

Convex verifies the ID token's signature, issuer, audience and expiry. The Drive access token is **never accepted as identity**. Both are cleared on sign-out.

## 2. Convex

| Item       | Implementation                                          |
| ---------- | ------------------------------------------------------- |
| Client     | `ConvexHttpClient` through `src/cloud/convexGateway.ts` |
| URL        | `VITE_CONVEX_URL` (public locator)                      |
| Push       | `sync:pushWorkspace`                                    |
| Pull       | `sync:pullWorkspace`                                    |
| State      | `sync:syncState`                                        |
| Auth       | `client.setAuth(idToken)`                               |
| Deploy key | Never in the frontend. Owner/CI secret only.            |

The server is authoritative. See `CONVEX_SETUP.md` and `OFFLINE_AND_SYNC.md`.

## 3. Google Drive backup

| Item      | Implementation                                                               |
| --------- | ---------------------------------------------------------------------------- |
| Upload    | `POST https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart` |
| List      | `GET https://www.googleapis.com/drive/v3/files?q=...`                        |
| Download  | `GET https://www.googleapis.com/drive/v3/files/{id}?alt=media`               |
| File type | JSON full backup                                                             |
| Naming    | `MaSBA-backup-<ISO timestamp>.json`                                          |
| Sharing   | Never changed by MaSBA                                                       |

Google Sheets is not used. The Drive API is used only for backup files.

## 4. Failure handling

### Convex sync

| Condition                          | Behaviour                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------ |
| No `VITE_CONVEX_URL` (or no token) | Local-only / auth-required state; local work continues                         |
| Revision mismatch                  | Conflict record; teacher chooses keep-local or use-cloud                       |
| Replayed operation ID              | Original acknowledgement returned; no duplicate apply                          |
| Network / 5xx / timeout            | Operation stays queued; exponential backoff up to 60 s; manual retry available |
| Expired token                      | `auth-required`; no blind retry                                                |

### Google Drive

| Condition       | Behaviour                                           |
| --------------- | --------------------------------------------------- |
| 401             | Message to reconnect; no token stored               |
| 403             | Clear permission message                            |
| 404             | Backup file not found                               |
| 429 / 5xx       | Bounded retry with backoff                          |
| Network failure | Clear offline message; local backup still available |

## 5. Observability

| Signal                                                  | Where                                                                     |
| ------------------------------------------------------- | ------------------------------------------------------------------------- |
| Local save status                                       | Top bar and marks toolbar                                                 |
| Cloud status, pending count, conflicts, server revision | Settings → Cloud sync                                                     |
| Offline state                                           | Offline banner                                                            |
| Audit trail                                             | Convex `auditRecords`; workspace audit list                               |
| Backend logs                                            | Convex dashboard                                                          |
| Remote errors                                           | **None.** Sentry is not configured.                                       |
| Metrics                                                 | **No owner-controlled `/metrics`.** Convex is managed; use its dashboard. |

No learner name or mark is written to application logs by MaSBA.

## 6. Environment configuration

| Variable                | Required                            | Notes                      |
| ----------------------- | ----------------------------------- | -------------------------- |
| `VITE_CONVEX_URL`       | For cloud sync                      | Public deployment URL      |
| `VITE_GOOGLE_CLIENT_ID` | For Google sign-in and Drive backup | Public Web OAuth client ID |
| `VITE_BASE_PATH`        | For project-site deployment         | `/<repository>/`           |

Server-side Convex configuration (`GOOGLE_CLIENT_ID`) is set with `npx convex env set`, never in the frontend.

## 7. Runbooks

### 7.1 First cloud connection

1. Owner deploys Convex and sets `GOOGLE_CLIENT_ID` (`CONVEX_SETUP.md`).
2. Owner configures the Google OAuth origin (`GOOGLE_CLOUD_SETUP.md`).
3. Add `VITE_CONVEX_URL` and `VITE_GOOGLE_CLIENT_ID` to the build.
4. Open Settings → Cloud sync → Sign in with Google.
5. Confirm the server revision appears.
6. Enter a mark, confirm sync, reload, confirm it returns.

### 7.2 New device

1. Sign in with the same Google account.
2. Accept any pending class invitation.
3. Cloud sync pulls the workspace. Do not import the workbook again unless you intend to.
4. If an old device has unsynced edits, sync it first or resolve the conflict explicitly.

### 7.3 Token expired

The UI shows **auth-required** or **Reconnect**. Sign in again. Queued marks stay in IndexedDB.

### 7.4 Sync conflict

1. Optionally download a backup from Archives.
2. Read the server revision shown in the conflict card.
3. **Keep my copy** rebases and retries.
4. **Use cloud copy** discards the local operation and pulls the server projection.
5. Never assume last-write-wins.

### 7.5 Offline

1. Continue entering marks. The local save indicator must show Saved.
2. Pending cloud changes stay in the outbox.
3. On reconnect, sync runs automatically, or press **Sync now**.
4. Do not clear browser data while the outbox is not empty.

### 7.6 Google Drive backup

1. Archives → Connect Google Drive.
2. **Back up now**.
3. **Refresh** to see history.
4. **Download** a backup or **Restore** it after the integrity review.
5. Restore keeps a recovery copy of the current workspace.

### 7.7 Deployment

Prepared but not authorised. See `GITHUB_PAGES_DEPLOYMENT.md`. Nothing is deployed.

## Phase 3 operations

- Development Convex deployment: `npx convex dev --once --env-file .env` pushed the schema, indexes and functions. `GOOGLE_CLIENT_ID` is set on the dev deployment. The production deployment was not touched.
- Google identity uses a Google ID token verified by Convex; the Drive access token is separate and used only with `drive.file`. Live consent has not been performed, so Google flows remain owner-action-required.
- Browser Sentry is implemented but off until `VITE_SENTRY_DSN` is supplied. Events scrub headers, tokens, learner names and marks. Convex cannot run a Node Sentry SDK and does not expose an owner-controlled `/metrics` endpoint.
- OWASP ZAP passive baseline scope and results: `docs/security/DAST_SCOPE.md` and `docs/security/SECURITY_FINDINGS.md`.
