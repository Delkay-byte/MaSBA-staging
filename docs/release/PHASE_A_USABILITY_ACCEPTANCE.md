# Phase A usability release — implementation and acceptance record

Date: 17 December 2026
Worktree: `C:/Users/SAVIOUR/.deepai-code/worktrees/MaSBA/phase-a-usability`
Branch: `feature/phase-a-usability` (based on `bfa755b7`)
Staging frontend target: `https://delkay-byte.github.io/MaSBA-staging/`
Staging backend: `dev:fast-meerkat-264` (`https://fast-meerkat-264.convex.cloud/`)
Production: not touched.

## 1. Staging synthetic-data cleanup

### Dry-run inventory and recovery backup

- Backup folder: `C:/Users/SAVIOUR/.masba-staging-cleanup/dev-fast-meerkat-264-20261217/`
- Files: `raw-backup.json`, `backup.json`, `manifest.json`, `raw-backup.stderr.log`
- Total archived records: **3,453** across 27 tables.
- SHA-256 of `backup.json`: `40c1d7e8462672a518a750a12cd84b7bac4bf7eec313a4ac2ab070d1b4df8bd7`
- Verification confirmed the checksum matched the manifest before cleanup.
- The archive contains synthetic staging data only. It is outside the repository.

Counts by table in the archive:

| Table                 | Records |
| --------------------- | ------: |
| academicYears         |       6 |
| assessmentComponents  |      65 |
| assessmentSchemes     |      13 |
| auditRecords          |      40 |
| classes               |       6 |
| classMemberships      |       8 |
| classTeacherHandovers |       0 |
| finalizations         |       3 |
| interventions         |       0 |
| invitations           |       2 |
| learners              |      66 |
| marks                 |   1,457 |
| messages              |       8 |
| observations          |       0 |
| overallResults        |      66 |
| performanceSnapshots  |       0 |
| riskAcknowledgements  |       0 |
| subjectResults        |     328 |
| subjects              |      13 |
| subjectSubmissions    |       0 |
| syncMetadata          |       3 |
| syncOperations        |   1,341 |
| teacherProfiles       |       3 |
| teacherSettings       |       3 |
| teachingAssignments   |      14 |
| terms                 |       5 |
| users                 |       3 |

The six synthetic class IDs were identified from known test provenance and linked
synthetic records. Three synthetic user records were removed. Two owner Google
identities were preserved.

### Guarded cleanup

- Command path: `.freebuff/run-cleanup.mjs` with the confirmation token for
  `dev:fast-meerkat-264`.
- Deletion order followed dependencies: sync/audit/finalization records first,
  then results, marks, assignments, memberships, invitations, messages,
  interventions, learners, subjects, schemes, classes, terms, years, teacher
  data, then synthetic users.
- Temporary maintenance mutation was removed and the baseline backend functions
  were redeployed after cleanup.
- No browser storage, OAuth configuration, schema or deployment secrets were
  deleted.

### Post-cleanup verification

Read-only query on `dev:fast-meerkat-264` after the Phase A backend deploy:

| Table                                              | Records |
| -------------------------------------------------- | ------: |
| academicYears, terms, classes, learners, subjects  |       0 |
| assessmentSchemes, assessmentComponents            |       0 |
| marks, teachingAssignments, classMemberships       |       0 |
| invitations, messages, finalizations, auditRecords |       0 |
| syncOperations, sessions                           |       0 |
| users                                              |       2 |
| teacherProfiles, teacherSettings                   |  2 each |

Both preserved users have issuer `https://accounts.google.com`:

- `saviour.amegayie.ds@gmail.com`
- `amegayiesaviour@gmail.com`

Deployment configuration and secrets remain in place. The dormant `sessions`
table remains empty. Existing browser storage was not cleared; use a fresh
browser profile for the controlled test so old local outbox records cannot push
old synthetic data back into staging.

## 2. Role-based dashboards and navigation

### Class Teacher dashboard

- **My class** card: class name and level, academic year/term, learner count,
  subject count, marks-entry progress, submission progress, report readiness.
- **My teaching responsibilities**: each subject assigned personally to the Class
  Teacher, with marks entered, outstanding count, status and next action.
  Missing Class Teacher results show `YOUR RESULTS FOR [SUBJECT] ARE STILL
NEEDED.` with **Enter marks** and **Upload workbook** actions.
- **Subject Teachers' progress**: every delegated subject with teacher, status,
  on-behalf upload marker and review requirement.
- **What needs your attention**: only unresolved tasks the current teacher can
  act on. Finalized subjects, resolved conflicts and completed imports are not
  listed. Each item has a status reason and direct action.
- Full Class Teacher navigation includes Dashboard, My class, Learners, My
  subjects, Subject Teachers, Marks Entry, Import workbook, Results, Overall
  performance, Analytics, Intelligence, Reports, Interventions, Archives,
  Messages, Settings and Help.

### Subject Teacher dashboard

- Separate welcome, class information, prominent **My subjects** button,
  subject list with status, direct **Enter marks** / **Upload SBA workbook**
  actions, submission action, **Overall class performance** destination and
  read-only **View other subjects** link.
- No class creation, learner deletion, invitations, handover, workspace
  replacement, class-wide settings or security controls for this role.
- `/subjects` is the My Subjects page; `/other-subjects` is read-only;
  `/overall-performance` explains which subjects are outstanding until the gate
  opens. Viewer mode is read-only.

## 3. One status vocabulary

Source of truth: `src/domain/subjectStatus.ts`, used by dashboard, marks,
results, analytics, notifications and reports.

States: **Not started**, **Marks in progress**, **Marks complete**,
**Submitted**, **Awaiting review** (Class Teacher view of the same submitted
state), **Finalized**, **Needs correction**.

- Action builder: `src/domain/dashboard.ts`.
- Only marks missing, unsubmitted complete marks, submitted-work review and
  unresolved conflicts produce action items.
- Finalized subjects do not appear as pending.
- Results page no longer shows a false “Overall positions final” badge.
  Overall positions remain provisional until the authoritative overall
  finalization exists.
- Backend submission permission in `convex/collab.ts` now checks `enterMarks`
  so assigned Subject Teachers can submit; finalization remains restricted to
  separate backend finalization mutations.

## 4. Automatic Shared Classes loading

`src/cloud/SharedClassesProvider.tsx` shows cached classes first, then refreshes
from the backend. Automatic triggers:

- sign-in and app start with a restored session;
- Google reconnect / session restoration;
- invitation accepted, subject assigned or removed, Class Teacher handover;
- network `online` event;
- tab becomes visible again;
- completion of a mutating collaboration action.

Refresh calls are coalesced so overlapping triggers do not issue duplicate
requests. Refresh never flushes queued mutations. **Refresh classes** remains as
an optional fallback. Loading, ready, empty, invitation, expired-session and
connection states are explicit; the empty state is not shown while loading.

## 5. Google sign-in continuity

- Root cause: MaSBA keeps the Google ID token in memory and gives it only to
  Convex identity verification. The token expires after about one hour. Gmail
  may still be signed in while MaSBA's token has expired. A page reload also
  lost the token because only a non-secret active flag was kept in
  `sessionStorage`.
- Fixes: proactive silent Google Identity Services renewal before expiry;
  `restoreGoogleSession()` on app start when the non-secret active flag exists;
  clear reconnect prompt that keeps drafts and local work; sync resumes only
  after successful reauthentication.
- No Google access token or refresh token is stored in `localStorage` or
  `IndexedDB`.
- Remaining limitation: Google may still require interaction after consent
  revocation, third-party-cookie blocking or long inactivity. No server-side
  persistent OAuth session was added in Phase A.

## 6. Synthetic workbooks and test setup

Folder: `C:/Users/SAVIOUR/Documents/DScience/MaSBA/private/phase-a-test-workbooks/`

- `00_Basic_5_Roster.xlsx` — roster-only reference for manual class setup.
- `01_Class_Teacher_5_Subjects.xlsx` — English Language, Mathematics, Science,
  History, Computing.
- `02_Subject_Teacher_A_Self_Upload.xlsx` — Ewe.
- `03_Subject_Teacher_B_Class_Teacher_Upload.xlsx` — Creative Arts, prepared by
  Subject Teacher B for Class Teacher upload.
- `README-OWNER.md` — plain-language steps.
- `generate-workbooks.mjs` — generator.

Setup: Basic 5, Term 1, 2026/2027, `Synthetic Learner 01`–`10`, identifiers
`SYN-2026-001`–`SYN-2026-010`, no OWOP. Components: Test 1 /20, Group Work /10,
Test 2 /10, Project Work /10, Terminal Exam Raw Mark /100.

Import rules:

- Importing into an existing class requires every learner to match the existing
  roster. Unmatched learners block the commit and must be fixed first.
- Importing into **Create a new class** keeps the original behaviour of creating
  the class and learners from the workbook.
- Existing subjects can be reused by the UI; `commitImport` default behaviour is
  unchanged for existing unit tests.
- On-behalf uploads record the actual signed-in uploader and the teacher selected
  in **Prepared by / upload on behalf of**.

## 7. Workflow evidence

Automated coverage checks the shared status logic, attribution audit fields,
import rules, dashboard builders, gate logic and full local browser journeys.
Live three-Google-account browser acceptance on staging was **not executed** in
this session because the two Google test accounts require interactive sign-in
and consent. It remains an owner acceptance item, using the steps in
`README-OWNER.md`.

What is implemented for each scenario:

1. **Class Teacher five subjects** — select four sheets initially; the fifth
   subject stays visible as missing Class Teacher results; upload the fifth;
   submit all five from My subjects.
2. **Subject Teacher A self-upload** — simple Subject Teacher dashboard, My
   subjects, Ewe upload, preview, confirm and submit; uploader is the
   authenticated Subject Teacher A.
3. **Class Teacher on behalf of Subject Teacher B** — choose Creative Arts and
   Prepared by Subject Teacher B; upload, review and submit; audit records the
   Class Teacher as actual uploader.

Overall performance gate: disabled until all seven required subjects are
submitted; message names outstanding subjects. Once open, Subject Teacher A has
read-only access; provisional positions are labelled provisional until final
overall finalization.

## 8. Checks run

- `npm run format:check` — passed.
- `npm run lint` — passed.
- `npm run typecheck` — passed.
- `npm run typecheck:convex` — passed.
- `npm test` — 45 test files passed, 327 tests passed, 0 failed.
- `npm run build` — passed.
- `npm run e2e` — 78 passed, 24 skipped, 0 failed (102 tests across desktop and mobile projects).
- `npm audit --audit-level=high` — exit 0; 4 moderate findings in the build-time
  `vite-plugin-pwa` / `workbox-build` / `glob` / `minimatch` chain. No high or
  critical findings. The suggested fix is a breaking downgrade of
  `vite-plugin-pwa`, so it was not applied in Phase A.

E2E was run with `VITE_CONVEX_URL='' VITE_CONVEX_SITE_URL=''
VITE_GOOGLE_CLIENT_ID=''` for the local-only browser journeys. Result:
**78 passed, 24 skipped, 0 failed** across the desktop and mobile projects
(102 tests).

## 8a. Staging publication

| Item                                  | Value                                                                                                                                                        |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Built source commit                   | `23b7c9fa928ec8e8f8750001f2daa592f389021c`                                                                                                                   |
| Staging repo `main` deployment commit | `3f541874baf27cde3412edfe9fc48bc8cd61d93e`                                                                                                                   |
| Pages workflow run                    | `50070588834` — success (https://github.com/Delkay-byte/MaSBA-staging/actions/runs/50070588834)                                                              |
| Live bundle                           | `/MaSBA-staging/assets/index-DsilFTIH.js`                                                                                                                    |
| Release label                         | `staging-23b7c9fa`                                                                                                                                           |
| Live URL                              | https://delkay-byte.github.io/MaSBA-staging/                                                                                                                 |
| Live check                            | Fresh headless browser loaded the staging welcome screen with 0 page errors and 0 failed requests; index, JS, CSS, manifest and service worker returned 200. |

Note: the first deployment attempt (`3d6fa44`, run `50070034297`) was superseded
because Git Bash converted the leading slash of `VITE_BASE_PATH`, producing wrong
asset URLs. Rebuilding with `MSYS_NO_PATHCONV=1` fixed the live base path; the
corrected deployment commit is `3f54187`.

The live bundle contains only the development Convex host
`fast-meerkat-264.convex.cloud`, includes `staging-23b7c9fa`, and contains no
`prod:` reference, deploy keys, account emails or synthetic learner names.

## 9. Screenshots and before/after comparison

- After screenshots (Class Teacher dashboard, local synthetic workspace):
  - `C:/Users/SAVIOUR/Documents/DScience/MaSBA/private/phase-a-screenshots/class-teacher-dashboard-after-1440.png`
  - `C:/Users/SAVIOUR/Documents/DScience/MaSBA/private/phase-a-screenshots/class-teacher-dashboard-after-390.png`
- Subject Teacher live screenshot: pending owner sign-in on staging.
- Before baseline: the owner-supplied 17 screenshots; key changes:
  - Overview actions now exclude finalized/completed work.
  - Overview is replaced by role-specific dashboards.
  - Shared Classes no longer require manual Refresh classes.
  - Messages shows a reconnect prompt instead of only “session expired”.
  - Results no longer claims final overall positions when none exist.

## 10. Remaining risks and limitations

- Live Google three-account acceptance, real phone/PWA testing and staging
  screenshots require owner interaction and remain pending.
- Google silent renewal still depends on browser/Google consent state.
- A fresh browser profile is recommended for the clean staging test; old local
  outbox records in an existing browser profile were intentionally not cleared.
- The importer still creates learners when explicitly importing into a brand-new
  class; this preserves existing workflow tests. Existing-class imports require
  an exact roster match.
- Four moderate build-tool audit findings remain; no high or critical findings.

## 11. Owner acceptance checklist

- [ ] Open the staging URL in a fresh browser profile.
- [ ] Sign in with the Class Teacher Google account; confirm both accounts are
      present and no old synthetic classes appear.
- [ ] Create Basic 5, Term 1, 2026/2027 with the 10 synthetic learners.
- [ ] Add the 7 subjects and assign Ewe to Subject Teacher A and Creative Arts to
      Subject Teacher B.
- [ ] Upload `01_Class_Teacher_5_Subjects.xlsx`, initially choosing four sheets;
      confirm the fifth subject is called out on the dashboard; upload the
      remaining sheet and submit all five.
- [ ] Sign in as Subject Teacher A; confirm the simple Subject Teacher dashboard;
      upload and submit `02_Subject_Teacher_A_Self_Upload.xlsx`.
- [ ] As Class Teacher, upload
      `03_Subject_Teacher_B_Class_Teacher_Upload.xlsx` with Prepared by set to
      Subject Teacher B; confirm audit attribution.
- [ ] Confirm Overall class performance stays disabled and lists outstanding
      subjects until all 7 are submitted.
- [ ] Confirm Subject Teacher A can view overall performance read-only and that
      provisional positions are labelled provisional.
- [ ] Confirm Shared Classes loads automatically after sign-in and after reload.
- [ ] Confirm no old synthetic data appears after the controlled test.
- [ ] Accept the Phase A staging release.
