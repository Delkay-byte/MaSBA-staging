# Staging defect resolution and owner acceptance preparation

**Date:** 15 December 2026
**Phase:** 11
**Repository:** `C:\Users\SAVIOUR\Documents\DScience\MaSBA`
**Branch:** `main`
**HEAD at start:** `7afaab0806f309aa5e37b30deecf1cdeaa9c2840`
**Working tree:** clean at start; this phase's changes are uncommitted until the local commit that ends the phase.
**Published:** nothing. No push, no staging update, no production deployment.

**Recommendation: READY FOR STAGING UPDATE AND OWNER RETEST.** Staging publication still needs the owner's separate approval.

## 1. Issue results

| Issue                                 | Required result                                                    | Status                                                                                                                          |
| ------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Tutorial navigation on mobile         | Fixed and tested across route changes                              | **VERIFIED** on desktop Chromium and Pixel 5 emulation at 1440, 390 and 360 px                                                  |
| Notification panel clipping           | Fixed and tested at narrow widths                                  | **VERIFIED LOCALLY** by geometry tests at all supported widths and DOM tests; a screenshot needs an authenticated cloud session |
| PWA installation prompt               | Implemented with supported-browser fallbacks                       | **IMPLEMENTED**, unit and browser tested; phone installation is **OWNER ACTION REQUIRED**                                       |
| Failed to fetch during Google sign-in | Root cause established; local and live results separated           | **ROOT CAUSE VERIFIED LOCALLY**; live sign-in is **OWNER ACTION REQUIRED**                                                      |
| Alphabetical sorting                  | A–Z and Z–A verified                                               | **VERIFIED**                                                                                                                    |
| Gender filtering                      | All, Boys and Girls verified                                       | **VERIFIED**                                                                                                                    |
| Mobile All Sections menu              | All authorised routes discoverable and navigable                   | **VERIFIED**                                                                                                                    |
| Add Subject after import              | Existing data preserved; new subject works                         | **VERIFIED**                                                                                                                    |
| Intelligence                          | Calculations independently validated with populated synthetic data | **VERIFIED** with synthetic data; see `docs/release/INTELLIGENCE_VALIDATION.md`                                                 |
| Existing owner workbook and class     | Preservation and recovery status explicitly verified               | **VERIFIED from source** that no change in this phase touches it; live recovery is **OWNER ACTION REQUIRED**                    |

## 2. Owner data protection first

Full report: `docs/release/OWNER_DATA_PROTECTION.md`.

- The class and imported workbook are one encrypted `Workspace` record in IndexedDB (`masba` / `kv` / `workspace`). The workbook file itself is never stored.
- Device-only records (drafts, vault, outbox, conflicts, pending and recovery snapshots) never reach Convex.
- Because sign-in was failing, the safe assumption is that the local copy is the only copy the owner controls.
- Nothing in this phase cleared IndexedDB, cleared storage, deleted the service worker, reset a database, re-imported the workbook or ran a migration.
- The owner's first step is **Archives → Download full backup**.
- No destructive operation was performed and none is recommended.

## 3. Defect 1: tutorial Next did not change page on mobile

**Cause:** several tour steps pointed at sidebar navigation that is hidden at mobile widths, and the tour targeted controls on other pages without a route. The overlay also retried for under one second and could keep measuring the previous page's element.

**Fix:** `src/tutorials/TutorialOverlay.tsx`, `src/tutorials/content.ts`, `src/pages/HelpPage.tsx`.

- Every cross-page step now declares its route.
- The overlay navigates, then waits up to 24 attempts for a visible target before measuring.
- Hidden, zero-size elements count as missing.
- The target is scrolled into view with the card's real height taken into account.
- A missing target shows the fallback text and the button becomes **Continue**.
- The spotlight and card placement are recalculated after the route change.
- Previous, Next, Finish, Skip, Close, Escape and the progress indicator are preserved.

**Tests:** `tests/e2e/phase11.spec.ts` follows the full "Read the analytics" guide across Analytics → Intelligence → Interventions at 1440, 390 and 360 px, asserts highlight visibility, checks that the card does not overlap the highlight, finishes, and confirms the guide is marked Reviewed. A second test exercises Previous, Skip, Close and reopening.

## 4. Defect 2: notification panel cut off on the left

**Cause:** the panel used `position: absolute; right: 0` inside the top bar. Its width could exceed the space left of the bell, and the top bar's stacking and backdrop context could clip it on narrow screens.

**Fix:** `src/components/NotificationBell.tsx`, `src/components/notificationPosition.ts`, `src/styles/index.css`.

- The panel renders in a portal on `document.body` with `position: fixed`.
- `positionNotificationMenu` clamps it inside the viewport with a 12 px gutter and safe-area insets.
- It is nearly full width on phones, aligned to the bell on desktop, and flips above the bell when there is no room below.
- Height is bounded with internal scrolling and `overscroll-behavior: contain`.
- Long notification text wraps with `overflow-wrap: anywhere`.
- Escape, outside pointer-down and Close all dismiss it; focus returns to the bell; opening focuses the panel's first action.

**Tests:** `notificationPosition.test.ts` at 320, 360, 390, 430, 768, 820, 1280 and 1440 px, both edges and both vertical placements. `NotificationBell.test.tsx` covers focus, Escape, outside click, empty state and a 12-item list.

**Screenshot:** not captured. The bell only renders when signed in to the cloud backend, and no authenticated session exists in this phase. Geometry is covered by tests at every required width.

## 5. Feature 1: PWA installation prompt

**Implemented:** `src/app/InstallPrompt.tsx`, mounted in `src/App.tsx`, guidance also in Settings and Help.

- Captures `beforeinstallprompt` and prevents the default mini-infobar.
- Shows an accessible MaSBA dialog explaining the benefit, with **Install** and **Not now**.
- Calls the native `prompt()` only after the Install click, then reads `userChoice`.
- Never claims success unless the browser reports acceptance.
- Remembers **Not now** per release so it is not repeated.
- Handles `appinstalled` and standalone display mode.
- Without the event, shows platform guidance: iPhone/iPad Safari Share → Add to Home Screen, or the Chrome menu.
- Manifest, icons, HTTPS, `start_url` and `scope` were checked in the staging build.

**Tests:** `InstallPrompt.test.tsx` covers first eligible visit, Install accepted, Not now remembered, already installed, `appinstalled`, and a dismissed native choice. `phase11.spec.ts` covers the captured event and the single native prompt call after consent.

## 6. Defect 4: Google sign-in "Failed to fetch" (highest priority)

### Root cause: VERIFIED LOCALLY

The deployed staging bundle calls the development Convex deployment at `https://fast-meerkat-264.convex.cloud`. The live staging Content-Security-Policy had:

`connect-src 'self' https://accounts.google.com https://www.googleapis.com https://oauth2.googleapis.com https://*.ingest.sentry.io`

The Convex origin was absent. The browser therefore blocked the post-sign-in backend request and `fetch` rejected with `TypeError: Failed to fetch`. The UI printed that raw message. Google sign-in itself was not the failing part; the backend call immediately after it was.

**Evidence:** the live staging HTML's CSP meta tag and the live staging JavaScript bundle's Convex URL, both inspected read-only on 15 December 2026.

### Corrections

`src/lib/csp.ts` (new), `vite.config.ts`, `src/cloud/cloudErrors.ts` (new), `src/main.tsx`, `src/pages/SettingsPage.tsx`:

- `productionCsp(convexUrl)` derives the exact `https://` and `wss://` Convex origins from `VITE_CONVEX_URL`. No wildcard.
- Vite loads the environment through `loadEnv` and injects the CSP into production HTML only.
- CSP violations are recorded through `securitypolicyviolation`.
- Sign-in failures are now distinguished: offline, blocked by security policy, backend unreachable, session expired, cancelled, configuration problem, account setup failed.
- Raw "Failed to fetch" is never the only explanation.
- Account setup failure leaves the teacher not signed in, keeps local data, and says so.
- A successful sign-in followed by failed sync says that the teacher is signed in but sync did not finish.
- The release version is shown in Settings so the owner can confirm which build is open.

**Tests:** `src/lib/csp.test.ts` proves the Convex origin is allowed, no wildcard is used, other directives stay strict, and malformed or insecure URLs are ignored. `src/cloud/cloudErrors.test.ts` covers each failure class and CSP recording.

### What is not verified

Live Google sign-in on staging was not tested. It needs the owner's Google profile and the corrected staging build. Status: **OWNER ACTION REQUIRED**. Local tests do not prove the live sign-in.

If sign-in still fails after the staging update, the next diagnostic is the Google OAuth client's authorised JavaScript origin list, which must contain `https://delkay-byte.github.io`. That is an owner Google account setting and was not changed in this phase. The improved error messages now name whether the failure is a blocked backend, an unavailable backend, an expired session or a configuration problem.

## 7. Feature 2: learner sorting and gender filtering

**Implemented:** `src/pages/LearnersPage.tsx`, `src/data/actions.ts`, `src/import/excelImport.ts`.

- Sort: Name A–Z, Name Z–A, Overall position, Original roster order.
- Filter: All learners, Boys, Girls, Need gender.
- Sort and filter combine. Sorting never rewrites learner records.
- There is no Other or third-gender option. The edit dialog offers Boy, Girl or "Not recorded — needs correction".
- New learners require Boy or Girl.
- Unclassified learners show a **Needs correction** badge and can be listed with one filter.

**Import mapping:** only an explicit `GENDER`, `SEX`, `BOY/GIRL` or `GIRL/BOY` column is used. `male`/`M` map to Boy and `female`/`F` map to Girl. Blank or unknown values stay unspecified. A warning tells the teacher how many records need correction. Conflicting gender values for the same learner stay unspecified instead of being guessed. Gender is never inferred from a name.

**Tests:** `src/import/genderMapping.test.ts` and the browser test `learner sorting and gender filtering work together`.

## 8. Feature 3: mobile All Sections menu

**Implemented:** `src/app/AppShell.tsx`, `src/styles/index.css`.

- The mobile bar now has Home, Marks, Results, **All Sections** and More.
- The standalone Analytics item was removed from the bar.
- All Sections is a dialog listing every user-accessible route from the real navigation inventory: Overview, Classes, Learners, Marks Entry, Results, Analytics, Intelligence, Interventions, Archives, Settings, Messages, Help and Import workbook.
- Selecting an entry navigates and closes the menu.
- The toggle stays highlighted when the current page is not one of the bar destinations.
- Escape, outside tap and Close dismiss it.
- The menu uses the same route list as the navigation, so a page cannot silently disappear.

**Access:** the current route inventory has no role-restricted frontend destination. Backend authorisation still decides what data a signed-in user can read. The menu shows only routes the app exposes.

**Tests:** the browser test opens the menu at 360 px, checks all 13 destinations, navigates to Intelligence and Help, and confirms the menu closes each time.

## 9. Feature 4: add subjects after import

**Implemented:** `src/pages/ClassesPage.tsx`, `src/data/actions.ts`, `convex/subjects.ts`.

- A visible **Add subject** action in the Classes header and a manage-subjects action per class.
- The form shows the class, academic year and term derived from the existing class.
- The teacher chooses an existing valid assessment scheme or copies the default. Components and weights are never invented.
- A review line states what will be created before confirming.
- Duplicate names in the same class are refused, case-insensitively.
- Blank names, missing schemes, schemes without exactly one exam, and non-positive maxima are refused.
- The subject is created for the existing class with `assignedToMe: true` and `includeInOverall: true`.
- Existing learners get no mark rows, so every mark reads as blank, never zero.
- An audit record `subject.create` is written.
- Overall results become incomplete or provisional while the new required subject has missing marks.
- Class Teacher authority is enforced in the UI and in `subjects.create`; a subject teacher with edit permission is refused.

**Tests:** `src/data/actions.test.ts` covers duplicate rejection, invalid scheme rejection, preservation of learners and marks, blank new marks, provisional overall results and the audit record. `convex/masba.test.ts` covers Class Teacher success, duplicate rejection, invalid exam scale and denial for a subject teacher. The browser test imports a synthetic workbook, records an existing mark, adds a subject, confirms the learner count and the old mark are unchanged, confirms every new mark is empty, enters a new mark, checks Results, Analytics and Intelligence, and confirms the duplicate warning.

## 10. Intelligence validation

Full report: `docs/release/INTELLIGENCE_VALIDATION.md`.

Twelve defects were corrected, including partial totals being labelled as strengths or support needs, incomplete results entering group averages and trends, a future term being labelled "previous", duplicate subject names colliding, inconsistent threshold boundaries, null averages drawn as zero, and gender differences shown for groups smaller than three. Eight independent tests with a populated synthetic dataset compare application output against arithmetic computed by hand.

## 10b. Additional owner-reported defect: typing loses focus

**Reported:** after one letter, the cursor leaves the name field in Add learner. The owner calls it system-wide.

**Cause:** the shared `Modal` component ran its focus effect whenever `onClose` changed identity. Every caller passes an inline callback, so every keystroke re-rendered the dialog, re-ran the effect and focused the first focusable element, which was the header Close button.

**Fix:** `src/components/ui.tsx`. The latest `onClose` is kept in a ref, so Escape still works, and the focus effect runs only when the dialog opens. It now prefers the first field in the dialog body over the header button.

**Tests:** `src/components/Modal.test.tsx` types a full name into a controlled field and asserts focus and value, checks initial focus, and checks Escape uses the latest callback. The first two tests fail against the previous component and pass after the fix. The browser test `typing in a dialog keeps focus in the field` adds a learner by typing, chooses Girl, and verifies the new row appears; it passes on desktop and mobile.

This affects every dialog in the application, not only Add learner.

## 11. Repository state

| Item                  | Value                                                       |
| --------------------- | ----------------------------------------------------------- |
| Branch                | `main`                                                      |
| HEAD at start         | `7afaab0`                                                   |
| Remote                | `staging` only (`Delkay-byte/MaSBA-staging`)                |
| Working tree          | Changes from this phase, uncommitted at the time of writing |
| Push / merge / deploy | None                                                        |

## 12. Files and areas changed

Frontend: `src/App.tsx`, `src/main.tsx`, `src/app/AppShell.tsx`, `src/app/InstallPrompt.tsx` (new), `src/components/NotificationBell.tsx`, `src/components/notificationPosition.ts` (new), `src/pages/ClassesPage.tsx`, `src/pages/HelpPage.tsx`, `src/pages/IntelligencePage.tsx`, `src/pages/LearnersPage.tsx`, `src/pages/SettingsPage.tsx`, `src/styles/index.css`, `src/tutorials/TutorialOverlay.tsx`, `src/tutorials/content.ts`, `vite.config.ts`.

Domain and data: `src/domain/advancedAnalytics.ts`, `src/data/actions.ts`, `src/import/excelImport.ts`, `src/lib/csp.ts` (new), `src/cloud/cloudErrors.ts` (new).

Backend: `convex/subjects.ts` (Class Teacher guard, duplicate check, exam-scale validation).

Tests: `src/app/InstallPrompt.test.tsx`, `src/cloud/cloudErrors.test.ts`, `src/components/NotificationBell.test.tsx`, `src/components/notificationPosition.test.ts`, `src/domain/intelligenceValidation.test.ts`, `src/import/genderMapping.test.ts`, `src/lib/csp.test.ts`, `tests/e2e/phase11.spec.ts`, `tests/e2e/phase11-shots.spec.ts` (screenshot helper), plus updates to `src/data/actions.test.ts`, `src/domain/advancedAnalytics.test.ts`, `convex/masba.test.ts`, `src/lib/diagnostics.test.ts`.

CI: `.github/workflows/ci.yml` excludes the generated ZAP HTML reports from Semgrep (they are third-party tool output, not code).

Documentation: this report, `INTELLIGENCE_VALIDATION.md`, `OWNER_DATA_PROTECTION.md`, `RELEASE_REGISTER.md`, `OWNER_ACTIONS.md`, `DEVICE_QA.md`, `TUTORIALS.md`, `DAST_SCOPE.md`, `ARCHITECTURE.md`, `OFFLINE_AND_SYNC.md`, and `RELEASE_READINESS.md`.

## 13. Test counts and results

| Command                                                       | Result                                                                          |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `npm test`                                                    | **198 passed**, 31 files                                                        |
| `npx playwright test --grep-invert "capture mobile evidence"` | **61 passed, 9 skipped, 0 failed** (desktop Chromium + Pixel 5 emulation)       |
| `npm run typecheck`                                           | Passed                                                                          |
| `npm run typecheck:convex`                                    | Passed                                                                          |
| `npm run lint`                                                | **0 problems**                                                                  |
| `npm run format:check`                                        | Passed                                                                          |
| `npm run build`                                               | Passed; PWA precache 19 entries                                                 |
| `npm audit --audit-level=high`                                | exit 0; 4 moderate build-tool advisories                                        |
| Semgrep 1.187.0 (`p/default`, `p/typescript`, `p/react`)      | **0 findings** after excluding generated ZAP HTML reports; 263 rules, 211 files |
| Gitleaks 8.30.1                                               | **0 leaks**, 17 commits                                                         |
| ZAP passive baseline (production build)                       | **0 FAIL, 7 WARN, 61 PASS**                                                     |

The 9 Playwright skips are the pre-existing environment-dependent skips (mobile repeats of desktop-only journeys, Chromium-only PDF generation, tablet-width and sidebar checks).

No failing test was suppressed and no assertion was removed. Two existing analytics assertions were updated because they asserted the old, incorrect behaviour (a partial subject treated as a support need); the tests now assert the corrected rule and keep an explicit complete-low-result support case.

## 14. Security results

- No secret is in source, the build or the test output.
- The CSP now permits only the exact configured Convex origin, in addition to the previously allowed Google endpoints.
- No authentication, authorisation, tenant isolation or CI gate was weakened.
- The backend now has an explicit Class Teacher check and duplicate check for subject creation.
- ZAP warnings are the documented header-only or informational limitations; none was suppressed.

## 15. Mobile screenshots (synthetic data only)

`docs/release/screenshots-phase11/`:

- `all-sections-320.png`, `all-sections-360.png`, `all-sections-390.png`
- `learners-320.png`, `learners-360.png`, `learners-390.png`
- `tutorial-analytics-320.png`, `tutorial-analytics-360.png`, `tutorial-analytics-390.png`

Regenerate with `npx playwright test tests/e2e/phase11-shots.spec.ts`. No real learner name or mark is used.

## 16. Blocked checks and owner actions still required

| Item                                  | Status                                             |
| ------------------------------------- | -------------------------------------------------- |
| Live Google sign-in on staging        | **OWNER ACTION REQUIRED** after the staging update |
| First-login provisioning on staging   | **OWNER ACTION REQUIRED**                          |
| Phone acceptance and PWA installation | **OWNER ACTION REQUIRED**                          |
| Two-account collaboration             | **OWNER ACTION REQUIRED**                          |
| Authenticated DAST                    | **BLOCKED** until a signed-in session exists       |
| Teacher acceptance                    | **OWNER ACTION REQUIRED**                          |
| Independent penetration test          | **DEFERRED** to 12 June 2027                       |
| Production deployment                 | **NOT APPROVED**                                   |
| Staging update publication            | **OWNER ACTION REQUIRED**                          |

## 17. Corrected staging candidate

The candidate is produced with:

```
MSYS_NO_PATHCONV=1 VITE_BASE_PATH=/MaSBA-staging/ \
VITE_GOOGLE_CLIENT_ID=<public client ID> \
VITE_CONVEX_URL=<development Convex URL> \
VITE_APP_RELEASE=staging-<commit> \
npx vite build --mode staging
```

Verified in the candidate:

- Assets and manifest under `/MaSBA-staging/`.
- Manifest `start_url` and `scope` are `./`, so they resolve to the staging path.
- Service-worker precache entries are scope-relative.
- CSP `connect-src` includes `https://fast-meerkat-264.convex.cloud` and its `wss://` origin.
- No `CONVEX_DEPLOY_KEY`, `NEON_API_KEY`, Google client secret or real learner data in the bundle.
- No synthetic test records in the bundle.
- The backend is the existing development Convex deployment, never production.

## 18. Staging release approval and publication

**PUBLISHED on 15 December 2026 after explicit owner approval.** Details: `docs/release/PHASE_11_REPORT.md`.

| Item                      | Value                                                                                                                                                                         |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source                    | Local `main`, source commit `858504b`                                                                                                                                         |
| Staging deployment commit | `0e9d1c7`; GitHub Actions run `49562211731` (success)                                                                                                                         |
| Destination               | `Delkay-byte/MaSBA-staging`, remote `main`, Pages environment `github-pages-staging`                                                                                          |
| URL                       | https://delkay-byte.github.io/MaSBA-staging/                                                                                                                                  |
| Backend                   | Development Convex deployment (`fast-meerkat-264`)                                                                                                                            |
| Expected impact           | Corrects sign-in CSP, tutorial navigation, notification panel, install prompt, learner sorting/filtering, mobile sections menu, Add Subject and Intelligence calculations     |
| Data preservation         | No IndexedDB schema, vault, outbox, service-worker data handling or Convex schema change. Existing local records are read, never reset. Add Subject only appends records.     |
| Rollback                  | Redeploy the previous Pages artifact from the staging deployment history, or disable Pages for the staging repository. Local owner data is unaffected by a frontend rollback. |
| Sequence                  | Owner downloaded a backup, approved publication, staging was rebuilt and published; owner retests sign-in and the reported defects next                                       |

Nothing will be published until the owner explicitly approves it.

## 19. Exact next steps for the owner

1. Open MaSBA on the phone or computer where the class was created.
2. Unlock it and open **Archives → Download full backup**. Keep the JSON file somewhere private.
3. Confirm the class and learners are visible in **All records by term**.
4. Approve or decline the corrected staging update.
5. After the update is published, open https://delkay-byte.github.io/MaSBA-staging/ and sign in with Google.
6. Retest: tutorial Next on a phone, the notification bell, the install prompt, learner sort/filter, All Sections, and Add Subject.
7. Record the results in `docs/DEVICE_QA.md` and send any defect with a screenshot (no real learner names).

## 20. Decision

**READY FOR STAGING UPDATE AND OWNER RETEST.** Local implementation and regression checks pass. Staging publication requires owner approval. This is not a production-readiness decision.
