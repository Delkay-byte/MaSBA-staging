# Phase 9 report

**Date:** 15 December 2026
**Recommendation:** **READY FOR STAGING PUBLICATION APPROVAL**
**Production with real learner records:** **NO-GO**

## 1. Repository

| Item                    | Value                                                                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Branch                  | `main`                                                                                                                                         |
| HEAD at start           | `6b7c9d9ffcd8cb9fe1ccf7a0ee098c87cffb4c64`                                                                                                     |
| Phase 8 report baseline | `6f5ee50`                                                                                                                                      |
| Discrepancy             | One later local commit (`6b7c9d9`, the sidebar/brand change requested after the Phase 8 report). The actual repository is the source of truth. |
| Final commit            | The latest commit on `main`; see `git log -1`.                                                                                                 |
| Working tree            | Clean after the final commit                                                                                                                   |
| Remotes                 | None                                                                                                                                           |
| Remote action           | **None**                                                                                                                                       |

## 2. Authentication model wording

MaSBA has two legitimate modes and no password accounts:

- **Google-connected:** sign in with Google; the backend creates the teacher record on first sign-in.
- **Device-only:** "Continue on this device"; local and offline; never presented as synchronised.

Updated wording: Welcome screen, Settings cloud section, `docs/user-guide/TEACHER_GUIDE.md` and `docs/user-guide/MULTI_TEACHER_GUIDE.md`. No registration form, password field, password recovery or new provider was added.

## 3. UI requests implemented

| Request                                   | Implementation                                                                                                                                                                                            |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Move BloomCore Technologies to the bottom | Sidebar footer, anchored with `margin-top: auto`, above no navigation. Collapsed rail shows a subtle "BC" mark with a title.                                                                              |
| Enlarge the logo                          | Monogram 38 to 46 px, with matching sidebar spacing. Palette unchanged.                                                                                                                                   |
| Collapsible sidebar                       | Toggle with `aria-expanded`, persisted in local storage. Collapsed rail keeps icons, `aria-label` and `title` on every link. Mobile and tablet keep the persistent bottom navigation (no trapped drawer). |

## 4. Responsive QA

Verified in a real Chromium browser at 1440, 1280, 820, 390 and 360 px across Overview, Classes, Learners, Marks, Results, Analytics, Intelligence, Interventions, Archives, Settings, Help and Messages: **no horizontal overflow**. The collapsed rail was also checked at 1440, 1280 and 820 px. Keyboard toggling, reload persistence and the hidden full attribution were asserted. Reduced motion is honoured by the existing media query.

## 5. Two-account collaboration

Identities: `saviour.amegayie.ds@gmail.com` (owner) and `amegayiesaviour@gmail.com` (teacher), separate Chrome profiles, development Convex.

| #     | Scenario                                                   | Status                                                                       |
| ----- | ---------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1     | Both open the same class                                   | **VERIFIED LIVE** (her membership is active in the shared-class list)        |
| 2     | Subject teacher enters marks while class teacher is active | **OWNER ACTION REQUIRED**                                                    |
| 3     | Class teacher sees progress and submitted data             | **OWNER ACTION REQUIRED**                                                    |
| 4     | Different learners edited concurrently                     | **OWNER ACTION REQUIRED**                                                    |
| 5-6   | Same mark concurrently, conflict surfaced                  | **VERIFIED LOCALLY** (`convex-test`, no silent double success); live not run |
| 7-9   | Network interruption, offline refresh, reconnect           | **VERIFIED LOCALLY**; live not run                                           |
| 10    | Replay idempotency                                         | **VERIFIED LOCALLY**                                                         |
| 11-12 | Revocation rejects writes, pending work retained           | **VERIFIED LOCALLY**; live not run                                           |
| 13    | Unauthorised class access denied                           | **VERIFIED LOCALLY**                                                         |

An invitation was created and accepted, and MATHEMATICS was assigned, in live sessions. The mark-level scenarios need both profiles operated at the same time. Owner-assisted sequence: in her profile open Marks for `MaSBA LIVE COLLAB QA`, enter a mark; in this profile enter a mark for another learner; then both edit the same cell; then revoke her assignment in Settings.

## 6. Data durability and Google Drive

- Autosave, raw draft restoration, offline restart, quota failure, conflict and revocation: **VERIFIED LOCALLY** (139 tests, browser journeys).
- Drive connect, upload, list, download and restore: **VERIFIED LIVE** earlier with the owner account.
- Reload reconnect UI: **IMPLEMENTED**, unit-tested.
- Token expiry, revoked consent, reconnect and retry: **OWNER ACTION REQUIRED**.

## 7. Staging architecture corrected

GitHub Pages serves one site per repository and a project URL comes from the repository name.

- Staging repository: **`Delkay-byte/MaSBA-staging`**
- URL: **`https://delkay-byte.github.io/MaSBA-staging/`**
- Base path: **`/MaSBA-staging/`**
- Workflow: `.github/workflows/pages-staging.yml`, manual dispatch, environment `github-pages-staging`
- Existence check: `git ls-remote` returned **"Repository not found"**. The owner must create it or confirm access if it is private.

Corrected documents: `docs/deployment/STAGING_DEPLOYMENT.md`, `docs/release/STAGING_PUBLICATION_CHECKLIST.md`, `docs/release/PHASE_8_REPORT.md`, `docs/RELEASE_READINESS.md`.

## 8. Staging build verification

At the final code state: base path `/MaSBA-staging/`, manifest `start_url`/`scope` `./`, 19 static precache entries, development Convex host present, no production Convex reference, no `CONVEX_DEPLOY_KEY`, no `NEON_API_KEY`, no Google client secret, no real learner names.

GitHub Pages is public. Privacy relies on backend authentication and authorisation, not on obscurity.

## 9. Regression and security

| Check                        | Result                                                                |
| ---------------------------- | --------------------------------------------------------------------- |
| `npm test`                   | 139 passed, 23 files                                                  |
| Playwright                   | 43 passed, 9 environment-dependent skips (after the sidebar test fix) |
| Typecheck / Convex typecheck | Passed                                                                |
| Lint / formatting            | 0 problems / clean                                                    |
| Production build             | Passed, 19 precache entries                                           |
| Dependency audit             | exit 0 at high; 3 moderate build-tool advisories accepted             |
| Semgrep                      | 0 findings, 133 files                                                 |
| Gitleaks 8.30.1              | 0 leaks                                                               |
| ZAP passive baseline         | 0 FAIL, 7 WARN, 61 PASS, triaged in `docs/security/DAST_SCOPE.md`     |
| Authenticated DAST           | **BLOCKED** until staging is published                                |
| Independent penetration test | **DEFERRED** to 12 June 2027                                          |

## 10. Owner actions

1. Create `Delkay-byte/MaSBA-staging` (or confirm access) and approve adding the remote and pushing.
2. Approve staging publication.
3. Complete the phone acceptance and teacher acceptance.
4. Complete the live mark/conflict/revocation collaboration sequence.
5. Retest Drive expiry and revocation.

## 11. Rollback

Redeploy the previous GitHub Pages artefact from the staging repository's deployment history, or disable the staging Pages site. No production data is involved.

## 12. Decision

**READY FOR STAGING PUBLICATION APPROVAL.** The staging candidate is verified and safe to publish with synthetic data. It is not evidence that MaSBA is production-ready: live collaboration mark scenarios, authenticated DAST, phone and teacher acceptance, and the deferred independent assessment remain open.
