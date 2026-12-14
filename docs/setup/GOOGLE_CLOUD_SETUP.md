# Google Cloud Setup

**Owner action.** MaSBA cannot complete this for you, and no live Google integration has been verified yet. Console labels change; use the current Google Cloud console.

## 1. What you are creating

- A Google Cloud project for MaSBA.
- Drive API enabled for optional JSON backups.
- An OAuth consent screen with only the `drive.file` scope.
- A **Web application** OAuth client ID.
- Authorised JavaScript origins for local development and GitHub Pages.

You do **not** need a service account, API key, client secret in the app, or a paid resource.

## 2. Create the project

1. Open https://console.cloud.google.com/.
2. Create a project named `MaSBA` (or use an existing BloomCore project).
3. Select it.

## 3. Enable APIs

In **APIs & Services → Library**, enable **Google Drive API**. Google Identity Services is loaded from `accounts.google.com` and needs no API enablement. Google Sheets is not used.

## 4. OAuth consent screen

1. **APIs & Services → OAuth consent screen**.
2. User type: **External** (unless the account is a Workspace organisation and Internal is appropriate).
3. App name: `MaSBA`.
4. User support email and developer contact: the owner's email.
5. **Scopes**: add only `https://www.googleapis.com/auth/drive.file`. Do not add full Drive, Sheets, Gmail or profile scopes.
6. **Test users**: add the teacher's Google account while the app is in testing. Otherwise the app will be blocked for her.
7. Review the data access summary.

`drive.file` is the scope MaSBA requests for Drive backup. It gives per-file access to files the app creates. Convex identity uses a Google ID token; Drive access is never accepted as identity.

## 5. Create the OAuth client

1. **APIs & Services → Credentials → Create credentials → OAuth client ID**.
2. Application type: **Web application**.
3. Name: `MaSBA Web`.
4. **Authorised JavaScript origins**:
   - `http://localhost:5173`
   - `http://127.0.0.1:5173`
   - `https://<owner>.github.io` (for GitHub Pages)
   - If a custom domain is used, add `https://<domain>`.
5. Authorised redirect URIs: not required for the Google Identity Services token popup. Add none unless the current Google documentation for your flow requires one.
6. Create. Copy the **client ID**.

The console may also show a client secret. MaSBA does not use it. Do not put it in the app, repository, `.env`, CI or chat.

## 6. Configure MaSBA

Local:

```bash
cp .env.example .env.local
# edit .env.local
VITE_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
```

GitHub Actions: add `VITE_GOOGLE_CLIENT_ID` as a repository **variable** (see the deployment guide).

Restart the dev server after changing the variable.

## 7. Verify

1. Open MaSBA.
2. Choose **Connect Google Drive**.
3. Sign in as the teacher.
4. Confirm the consent screen asks only to "see, edit, create and delete only the specific Google Drive files you use with this app" (wording may vary).
5. Open Archives → Connect Google Drive → Back up now. Confirm a `MaSBA-backup-*.json` file appears in Drive.
6. Enter a mark, wait for **Saved**, then reload and confirm it persisted locally.
7. Disconnect the network and confirm the offline state, then reconnect.
8. Let the token expire (or revoke it) and confirm the reconnect flow.
9. Download a full backup and restore it after the integrity review.

Record the date and result in `SECURITY_FINDINGS.md` (F-006).

## 8. Troubleshooting

| Message                                | Cause                                  | Fix                                                                                  |
| -------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------ |
| `origin_mismatch`                      | Origin not listed on the OAuth client  | Add the exact scheme + host + port                                                   |
| `access_denied`                        | User cancelled or not a test user      | Add the teacher as a test user, retry                                                |
| `Google authorisation was not granted` | Consent was denied                     | Retry and approve                                                                    |
| `Google Drive refused this action`     | Drive API disabled or account mismatch | Enable the API, use the owning account                                               |
| `The MaSBA data file was not found`    | Wrong account, file renamed            | Switch account or rename in Drive                                                    |
| Reconnect keeps appearing              | Token expired                          | Expected after about an hour; reconnect. A refresh token is deliberately not stored. |

## 9. Production considerations

- Publishing the consent screen to production may be required to avoid testing-mode limits. `drive.file` is a non-sensitive scope, but Google's current review requirements still apply.
- Keep the Google account protected with MFA.
- Drive backup files are private by default. MaSBA never changes sharing.
- Decide whether the teacher's personal account or a school-managed account should own the data. This is a school decision.

## 10. Checklist

- [ ] Project created
- [ ] Drive API enabled
- [ ] Consent screen configured
- [ ] Only `drive.file` scope requested
- [ ] Teacher added as test user (or app published)
- [ ] Web OAuth client created
- [ ] JavaScript origins added
- [ ] Client ID configured in `.env.local` / GitHub variable and `GOOGLE_CLIENT_ID` set on Convex
- [ ] Live sign-in and Drive backup verified
- [ ] Verification result recorded

## Phase 3 verification status

The public client ID name is `VITE_GOOGLE_CLIENT_ID`; the Convex backend uses the non-public name `GOOGLE_CLIENT_ID`. These are configured from the owner-supplied `.env`. No client secret is used in the browser. Authorised origins are `http://localhost:5173` and `https://delkay-byte.github.io`. Live consent and Drive backup upload/download/restore require one owner gesture and are recorded as OWNER ACTION REQUIRED, not as verified.
