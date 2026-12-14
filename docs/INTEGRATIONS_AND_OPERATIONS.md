# Integrations and Operations

## 1. Google Identity Services (authentication)

| Item           | Implementation                                                       |
| -------------- | -------------------------------------------------------------------- |
| Model          | Browser token model (`google.accounts.oauth2.initTokenClient`)       |
| Scope          | `https://www.googleapis.com/auth/drive.file` only                    |
| Client ID      | Public configuration: `VITE_GOOGLE_CLIENT_ID`                        |
| Client secret  | Never used, never stored, never accepted                             |
| Token storage  | Module memory only, with expiry timestamp                            |
| Refresh        | User-driven reconnect after expiry; no refresh token is stored       |
| Revocation     | `google.accounts.oauth2.revoke` on sign-out when available           |
| Consent prompt | Empty on first use; explicit consent after sign-out or scope changes |

The app refreshes one minute before expiry only through a user interaction. It never writes a token to localStorage, IndexedDB, logs or screenshots.

**Why `drive.file`:** it gives per-file access to files MaSBA creates or the teacher opens with MaSBA. It does not grant access to the whole Drive. Broader access requires explicit owner approval and is not implemented.

## 2. Google Drive API

Endpoints used:

- `GET https://www.googleapis.com/drive/v3/files/{id}?fields=id,trashed` — validate the remembered file.
- `GET https://www.googleapis.com/drive/v3/files?q=...&fields=files(id,name)&spaces=drive` — find `MaSBA Data`.
- `POST https://www.googleapis.com/drive/v3/files?fields=id` with `{ name: "MaSBA Data", mimeType: "application/vnd.google-apps.spreadsheet" }` — create the file.

The file MIME type is a Google Spreadsheet. The file ID is cached in `localStorage["masba.drive.fileId"]`. A file ID is a locator, not a credential; it grants nothing without the account token. If the cache is lost, the app searches Drive by name within the `drive.file` scope.

MaSBA never changes sharing, publishing or permissions.

## 3. Google Sheets API

Endpoints used:

- `GET /v4/spreadsheets/{id}?fields=sheets.properties.title` — discover tabs.
- `POST /v4/spreadsheets/{id}:batchUpdate` with `addSheet` requests — create missing tabs.
- `GET /v4/spreadsheets/{id}/values/{range}` — read a tab.
- `PUT /v4/spreadsheets/{id}/values/{range}?valueInputOption=RAW` — write a tab.
- `POST /v4/spreadsheets/{id}/values:batchUpdate` is not used; data tabs are written sequentially, then `_meta` last.

Tabs:

| Tab                                                                     | Contents                                                             |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `_meta`                                                                 | Schema version, revision, timestamps. Written last.                  |
| `academic_years`, `terms`, `classes`, `learners`, `subjects`, `schemes` | Academic structure.                                                  |
| `marks`                                                                 | One row per learner-subject-component. Blank value is an empty cell. |
| `finalizations`                                                         | Locking records.                                                     |
| `audit`                                                                 | Activity entries.                                                    |
| `settings`                                                              | Key/value settings, JSON for structured values.                      |

Full-tab writes are used. The data volume is small for one teacher. A write is not reported as saved until every tab write, including `_meta`, succeeds.

## 4. Failure handling

| Condition                        | Behaviour                                                                                                 |
| -------------------------------- | --------------------------------------------------------------------------------------------------------- |
| HTTP 401                         | `AuthExpiredError`; UI asks to reconnect. Pending edits stay cached.                                      |
| HTTP 403                         | Clear permission message; no raw Google body is shown.                                                    |
| HTTP 404                         | Clear "data file not found" message; reconnect or search again.                                           |
| HTTP 429 / 500 / 502 / 503 / 504 | Bounded exponential backoff, maximum 3 retries per request, then the store retries with 1s → 60s backoff. |
| Network failure                  | Offline state, pending snapshot kept, retry on reconnect or manual retry.                                 |
| Revision mismatch                | Conflict state. Teacher chooses stored copy or local copy. Overwriting requires confirmation.             |
| Interrupted save                 | `_meta` remains at the old revision; on reload the pending edit is offered for recovery.                  |
| Invalid backup                   | Restore blocked with reasons.                                                                             |

Google's own quotas and rate limits still apply. No custom rate-limit bypass is implemented, and no request is retried without bound.

## 5. Sync and autosave settings

- Debounce: 700 ms.
- Retry: exponential, capped at 60 s.
- Undo history: 50 workspace snapshots in memory.
- Pending cache: IndexedDB, cleared only after a confirmed save.
- Conflict detection: optimistic revision in `_meta`.

## 6. Observability

| Signal                                                                | Where                                                                      |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Save state (pending, saving, saved, offline, conflict, auth required) | Top bar and marks toolbar                                                  |
| Last successful save time                                             | Overview and Settings                                                      |
| Activity and audit trail                                              | Overview recent activity, in-app audit list, `audit` tab                   |
| Errors                                                                | In-app human-readable messages and browser console                         |
| Remote telemetry                                                      | **None.** Sentry is not enabled; there is no analytics or advertising SDK. |

Tier 1 has no backend runtime, so Prometheus/Grafana are explicitly not installed. The optional Sentry browser SDK is not enabled because there is no owner approval and no documented need.

## 7. Environment configuration

| Variable                | Required                    | Notes                       |
| ----------------------- | --------------------------- | --------------------------- |
| `VITE_GOOGLE_CLIENT_ID` | For Google Drive            | Public Web OAuth client ID. |
| `VITE_BASE_PATH`        | For project-site deployment | `/<repository-name>/`.      |

No OAuth secret, service-account key, refresh token or private API key is accepted by this codebase.

## 8. Operational runbooks

### 8.1 First Google connection

1. Owner completes `docs/setup/GOOGLE_CLOUD_SETUP.md`.
2. Teacher opens MaSBA and chooses **Connect Google Drive**.
3. Consent is granted for the app's own files only.
4. MaSBA finds or creates `MaSBA Data` and loads it.
5. Confirm the save badge and that the Drive file exists.

### 8.2 New computer

1. Sign in to the same Google account.
2. Connect Google Drive.
3. MaSBA searches for the existing `MaSBA Data` file and loads it.
4. Do not create a second class or re-import unless the preview confirms it.

### 8.3 Token expired

The badge reads **Reconnect**. Press it, complete the Google prompt, and pending edits save automatically. Do not close the tab before reconnecting if there are unsaved edits; the device cache can still recover them.

### 8.4 Sync conflict

The app shows two copies. **Use stored copy** discards this session's pending edits. **Keep my copy** overwrites the stored revision after confirmation. Download a backup from Archives first if unsure.

### 8.5 Data file missing

Check that the teacher is signed in with the owning account. MaSBA searches by the name `MaSBA Data`. If the file was renamed or moved outside the app scope, restore the original name in Drive or restore a backup.

### 8.6 Offline or save failure

Do not clear browser data. The pending snapshot is kept. Reconnect and press **Retry now**, or reconnect Google. If the browser is closed, reopen MaSBA and accept the recovered pending edit.

### 8.7 Import duplicate or name discrepancy

The preview requires a decision for each duplicate worksheet and each possible spelling match. Choose **Keep separate** unless the teacher confirms they are the same learner. The workbook is never changed.

### 8.8 Backup and restore

Use Archives → **Download full backup**. To restore: Archives → **Restore backup** → review manifest and integrity result → confirm. A recovery copy of the current workspace is kept in IndexedDB first. See `docs/operations/BACKUP_RECOVERY.md`.

### 8.9 Deployment

Prepared but not authorised. Follow `docs/deployment/GITHUB_PAGES_DEPLOYMENT.md` only after the owner explicitly approves deployment.
