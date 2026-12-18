# Phase A corrections — implementation, test and staging publication report

**Date:** 17 December 2026
**Decision:** **CORRECTED PHASE A PUBLISHED TO STAGING AND VERIFIED FOR OWNER ACCEPTANCE**
**Production:** Not touched. No production deployment, billing change or production data exists or was changed.

This report records the Phase 0–10 correction brief. It separates verified facts, implemented changes and remaining limitations.

## 1. Source and publication

| Item                          | Value                                                                                                                                                                                                                |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Isolated worktree             | `C:/Users/SAVIOUR/.deepai-code/worktrees/MaSBA/phase-a-fixes`                                                                                                                                                        |
| Branch                        | `feature/phase-a-fixes` (from deployed Phase A source `c55d2686`)                                                                                                                                                    |
| Source commit                 | `d902db4c5aba30f77b887cac1357be29c51f04de` — `fix(phase-a): class setup wizard, admission numbers, safe importer, workbooks`                                                                                         |
| Development Convex deployment | `dev:fast-meerkat-264` — `https://fast-meerkat-264.convex.cloud`                                                                                                                                                     |
| Backend deployment command    | `npx convex dev --once --env-file .env` (functions ready)                                                                                                                                                            |
| Staging deployment repository | `Delkay-byte/MaSBA-staging`                                                                                                                                                                                          |
| Deployment commit             | `7ed7b38f853f233c93666f9c27100c96c2e39134`                                                                                                                                                                           |
| Previous staging deployment   | `3f541874`                                                                                                                                                                                                           |
| Pages workflow run            | `50132433689` — **success** (`Deploy staging site` completed)                                                                                                                                                        |
| Live URL                      | `https://delkay-byte.github.io/MaSBA-staging/`                                                                                                                                                                       |
| Live bundle                   | `/MaSBA-staging/assets/index-CDApfm_Z.js`                                                                                                                                                                            |
| Live release label            | `staging-d902db4c` (confirmed in Settings → Release)                                                                                                                                                                 |
| Staging build command         | `MSYS_NO_PATHCONV=1 VITE_BASE_PATH=/MaSBA-staging/ VITE_GOOGLE_CLIENT_ID=<public client id> VITE_CONVEX_URL=https://fast-meerkat-264.convex.cloud VITE_APP_RELEASE=staging-d902db4c npm run build -- --mode staging` |

Bundle checks on the deployed artefact: asset URLs use `/MaSBA-staging/`; manifest `start_url`/`scope` are `./`; service worker precached 19 entries; development Convex host is present; no `prod:` reference; no `CONVEX_DEPLOY_KEY` or `NEON_API_KEY` names or values; no credentials, learner records or source maps published.

Live smoke check in a fresh browser profile: app loaded, **Continue on this device** worked, Settings showed release `staging-d902db4c`, the new **Create class** popup opened with academic year, term, class name and level in one popup, CSP includes the dev Convex host, **0 page errors**, **0 failed requests**.

## 2. Phase 0–1 — preservation, backup and removal evidence

### Preservation

A fresh backup was taken before changes: `C:/Users/SAVIOUR/.masba-phase-a-fixes/backup-20261217/development-before-fixes.zip`, SHA-256 `ce16f1d865570af1d79d669ad04effb969caa58df0e89da4dc291cba34bd90eb`.

Read-only inspection of `dev:fast-meerkat-264` after the backend deploy shows:

| Table                                     |   Count | Note                                                                                                                         |
| ----------------------------------------- | ------: | ---------------------------------------------------------------------------------------------------------------------------- |
| `classes`                                 |       1 | only `Basic 5` (`jx76ymk9s3fcb7k16kndbq26t58m9x55`, clientId `class_c323a821-fc28-45b4-b88a-12449f3be3c6`)                   |
| `learners`                                |      10 | `Synthetic Learner 01` … `Synthetic Learner 10`, all active                                                                  |
| `academicYears` / `terms`                 |   1 / 1 | `2026/2027` / `Term 1`                                                                                                       |
| `subjects` / `marks`                      |   0 / 0 | **no marks were imported from the rejected workbook attempt**                                                                |
| `classMemberships`                        |       3 | 1 Class Teacher + 2 Subject Teacher memberships, active, preserved                                                           |
| `invitations`                             |       2 | accepted, preserved                                                                                                          |
| `teachingAssignments`                     |       0 | preserved                                                                                                                    |
| `auditRecords` / `syncOperations`         | 15 / 11 | preserved                                                                                                                    |
| `users`                                   |       3 | preserved Google identities: `saviour.amegayie.ds@gmail.com`, `amegayiesaviour@gmail.com`, `bloomcoretechnologies@gmail.com` |
| `sessions`                                |       0 | dormant table remains empty                                                                                                  |
| `admissionSequences` / `admissionNumbers` |   0 / 0 | new tables are empty; no existing learner was modified                                                                       |

The ten preserved Basic 5 learners currently have **no admission number**; they were left untouched and can be assigned a number from **Learners → Edit learner → Admission number** (auto or manual) later. No unexpected non-synthetic records were found; only these pre-existing synthetic staging records are present.

### Removed synthetic classes

Exact IDs extracted from the pre-cleanup backup and recorded in `src/offline/staleSyntheticCleanup.ts`:

- `ONE` (owner staging) — Convex `jx75ecf906kmw4f53n7bwphpg18m23a6`, clientId `class_79c5c918-5c60-4301-a5be-9326c763f8d9`
- `ONE` (second synthetic account) — Convex `jx70v2ysg77yhr8es98922mg4d8m4y65`, clientId `class_ae0e42f0-ed0f-440b-b153-0262cb1f6a6a`
- `MaSBA LIVE COLLAB QA` — Convex `jx76pq3x5waqr5ptdmbrpgrx018m3pq0`, clientId `class_9422a253-b55e-4af3-8ece-04910210e9c2`

Verified before and after the backend deploy that the `classes` table contains **only Basic 5**; those three old class IDs are already absent from the development backend, so no additional backend delete was performed. To stop stale browser cache/outbox data from restoring them:

- `src/offline/staleSyntheticCleanup.ts` strips only those exact client IDs and their dependent learners, subjects/schemes, marks, finalizations, interventions/observations/risk acknowledgements, audits and exclusively referenced terms/years; unrelated data and Basic 5 are preserved.
- On workspace load, `src/data/store.ts` cleans the stored workspace, pending snapshot and outbox/conflict/collab records for those exact IDs, and filters `localStorage['masba.sharedClasses.v1']`. It does not clear all IndexedDB, localStorage, vault or owner drafts.
- The Phase B report-sheet worktree and all other worktrees were not touched.

## 3. Phase 2 — class creation and manual-first setup

- **Create class** is now one clear popup on Class Teacher home and on **My class**: academic year, term, class name, level and school name together, with inline creation of a new year/term. Duplicate year, term and class names are refused. Creating a class makes the creator its first Class Teacher.
- After creation the wizard stays mounted and moves to a guided setup view with a progress list: **Class created**, **Learners added**, **Subjects configured**, **Teachers invited or assigned (optional)**. Actions: primary **Add students**, optional **Upload student roster workbook**, primary **Add subject**, primary **Invite teachers**. Manual entry remains primary.
- Home dashboard keeps a **Class setup shortcuts** card with **Add students**, **Add subject**, **Invite teachers**, and optional **Upload student roster** / **Upload SBA workbook** links.
- A regression was found and fixed during browser testing: creating the first class from the empty overview previously unmounted the wizard immediately; the overview now keeps the wizard mounted so guided setup is not lost.

## 4. Phase 3 — admission numbers

- Canonical learner model now has optional `admissionNumber` (frontend `Learner`, Convex `learners`, workspace snapshot and pull payloads, collab operations).
- **Add learner** form order is name → gender (Boy/Girl radios) → admission number options immediately below → Add: **Generate automatically (recommended)** with an immediate preview before saving, or **Enter manually** (trimmed, safe characters/length, school-wide uniqueness, clear duplicate error, no silent replacement). Missing school name prompts inline before generation.
- Generated format: school prefix + local date + zero-padded sequence, e.g. `KCS-20261217-0001`. School prefix derives from configured school name; no school name is guessed. Online signed-in teachers reserve server-side through `admissionNumbers:reserve` with a serializable per-owner/prefix/date sequence and skip existing numbers, so concurrent devices cannot receive the same number. Local/offline and signed-in-offline paths use local sequential or collision-resistant provisional numbers (`-PXXXXX`) that are shown before saving and stay stable after creation.
- Backend registry (`admissionNumbers`) enforces school-wide uniqueness across classes while allowing the same master learner (`masterId`) to keep a number across promoted classes. Convex `learners.create`/`update`, workspace push and collab learner operations validate the same rules.
- Existing learners without a number get a clear **Admission number missing** section in **Edit learner** with automatic/manual assignment, stability explanation and no page-load assignment or data loss.
- **Upload student roster** is a separate workbook workflow (not SBA marks import) with preview table, duplicate learner/admission detection within the workbook and against the class/school, no silent duplicate creation, optional automatic admission numbers (manual admission numbers in the same workbook are reserved so generated numbers cannot collide with them), and an explicit add action after review.

## 5. Phase 4 — manual subjects and teacher assignment

- Prominent **Add subject** on the Class Teacher dashboard, setup wizard and class list/detail (header, per-class button and subject-management dialog).
- Subject form: name, optional code (validated/derived, unique per class), assessment scheme (copy default or choose existing), include in overall, and teacher assignment from **verified active Subject Teacher memberships only** — never a typed display name. The Class Teacher's own subjects are the default and need no invitation.
- Duplicate subject names/codes are refused. OWOP is refused for Basic 1–9; Nursery/KG classes show the opt-in OWOP note. Existing Basic 5 subjects/marks flow and subject management remain intact.
- **Invite teachers** is reachable from the dashboard, setup wizard and class list, not buried in Settings. It resolves the class in shared records, creates the invitation through the backend, and explains the signed-out/local-only state when unavailable.

## 6. Phase 5 — workbook root cause, importer and regenerated workbooks

### Verified root cause

- The old parser stopped only on a `legend|class list` label. Every marks sheet in the supplied workbooks had **row 23** footer `SYNTHETIC QA DATA — these learners and marks are not real school records.` below the ten learners, so it was parsed as an **eleventh learner** with blank marks: 11 learners per sheet and one unmatched footer row per sheet (5 unmatched across the five-sheet workbook).
- The 44 "invalid decimal" cells in `01_Class_Teacher_5_Subjects.xlsx` were **not** real decimal errors. The old check `Math.round(raw * 100) !== raw * 100` fails for binary floating-point representations such as `69.9 * 100 = 6990.000000000001`; the stored XML values are one-decimal numbers inside their maxima.

### Importer fixes

- Summary/footer rows (`TOTAL`, `TOTALS`, `SUBTOTAL`, `AVERAGE`, `AVG`, `MEAN`, class average/total/summary, `SUMMARY`, `LEGEND`, `CLASS LIST`, `SYNTHETIC QA DATA`, `NOTES`, `REMARKS`, `END OF …`) are detected and excluded with an explicit per-sheet explanation; they are never silently treated as learners. Generic synthetic learner names remain learners.
- Safe decimal validation (`hasAtMostDecimalPlaces` / `canonicalMarkValue`): accepts values with at most 2 decimal places even when the binary float is inexact (`12.3`, `12.30` stored as binary float), rejects `12.345`, `12.3450001` and other over-precision values, keeps range validation and preserves blank vs. explicit zero. The same helper is shared by server assessment validation and client entry.
- Learner matching order: manual confirmation → canonical MaSBA learner ID (`learnerId`/`masterId`) → normalized admission number → exact normalized full name for legacy workbooks. Roster position is never identity. Ambiguous names and unmatched rows require explicit selection from the active class roster; candidate lists are shown.
- Duplicate matched learners within one sheet are blocked with row references. Marks workbooks **never create classes or learners** — the target selector only offers existing classes, and preview shows unmatched rows with instructions instead of an auto-create option.
- Preview is summary-first (ready/ invalid marks, unmatched/ambiguous rows, duplicate rows, new/updated marks, excluded summary rows), with progressive disclosure of workbook rows and supplied values, allowed range/precision, correction inputs and an import button disabled until every blocker is resolved.
- Import success is reported only after `store.update` + `await store.flush()` reports the local save state; cloud status is then reported as synced, pending or local-only. On-behalf attribution from Phase A remains: audit records the actual uploader and preparer, and the subject label records the preparer; the uploader is never impersonated.

### Regenerated workbooks and parser validation

Both private generators were updated and all four workbooks regenerated in `private/phase-a-owner-acceptance-package/` and `private/phase-a-test-workbooks/`:

- No footer/summary rows in the data area; every marks sheet has exactly 10 learner rows, same admission numbers as the roster (`SYN-2026-001` … `SYN-2026-010`), 5 components and 50 component marks per sheet, one decimal place maximum. The synthetic notice remains in the header row above the table.
- Validated with the real MaSBA parser (`parseWorkbook` / `parseRosterWorkbook` / `previewSheetImport` / `previewRosterImport`) against a ten-learner workspace: roster 10 valid rows, 0 excluded; `01` = 5 sheets × 10 learners × 5 components = **250 marks**; `02` = **50 marks**; `03` = **50 marks**; total **350 marks**; **0 invalid, 0 unmatched, 0 duplicate rows, 0 excluded rows**, every row matched by admission number.
- `01` sheet 4: subject identity is exactly **`History`** in the Subject metadata row and importer subject name. The worksheet tab name remains `History ` with a trailing space because SheetJS refuses the reserved exact name `History` (`Sheet name cannot be 'History'`); this is a workbook label limitation only, not a subject identity change (see limitations).

## 7. Phase 6–9 — three-teacher model, acceptance tests, Shared Classes/auth

- **Three-teacher model preserved:** Class Teacher owns five subjects; Subject Teacher A uploads Ewe independently; Subject Teacher B's Creative Arts is uploaded by the Class Teacher on their behalf with actual uploader vs. preparer audit attribution; Subject Teachers only see/assigned their subjects; Viewer is read-only; dashboards unchanged in intent.
- Added `src/domain/threeTeacherAcceptance.test.ts` modelling the 10-learner, 7-subject, 5-component structure: **350 component marks**, all within maxima with at most 2 decimals; overall positions remain gated (`finalReady=false`) while any required subject is incomplete and open only when all are complete; blank marks are never zero; subject positions remain independent.
- **Shared Classes auto-loading regression fixed:** `SharedClassesProvider` was updating the `lastSuccessAt`/`lastSyncedAt` refs during render, so the effects comparing new activity to the previous timestamp never fired. Refs now update inside the effects, restoring refresh on invitation acceptance, subject assignment/removal, handover completion and partner activity. Refresh remains coalesced, uses `pullNow({ force: true, preserveLocalOnly: true })`, and never calls `syncNow` or replays queued operations. New tests cover sign-in auto-load, loading state, sign-in after page open, partner-activity reload, offline cache retention, auth expiry with local data untouched, and no token in localStorage/cache.
- Auth remains memory-only token with only a non-secret session flag; persistent-session storage remains excluded. Existing shared auth state, Google token renewal/session restoration and no-token-in-storage tests remain in place.

## 8. Phase 10 — verification gates

Commands ran in the isolated worktree at commit `d902db4c` unless noted.

| Gate               | Command                                                                             | Result                                                                                                                                                                  |
| ------------------ | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Format             | `npm run format:check`                                                              | **PASS** — all matched files use Prettier style                                                                                                                         |
| Lint               | `npm run lint`                                                                      | **PASS** — exit 0, no warnings                                                                                                                                          |
| App types          | `npm run typecheck`                                                                 | **PASS**                                                                                                                                                                |
| Backend types      | `npm run typecheck:convex`                                                          | **PASS**                                                                                                                                                                |
| Unit/backend tests | `npm test`                                                                          | **PASS** — 51 files, **381 passed**, 0 failed                                                                                                                           |
| Browser tests      | `npm run e2e`                                                                       | **PASS** — **94 passed, 0 failed, 24 skipped** (118 total) _(see final run log confirmation below)_                                                                     |
| Production build   | `npm run build`                                                                     | **PASS**                                                                                                                                                                |
| Dependency audit   | `npm audit --audit-level=high`                                                      | **PASS** — exit 0; 4 moderate build-tool advisories (`vite-plugin-pwa` → `workbox-build` chain), no high/critical                                                       |
| SAST               | Semgrep 1.187.0 CI rule packs (`p/default`, `p/typescript`, `p/react`, CI excludes) | **PASS** — exit 0, 0 findings. An initial run flagged dynamic `RegExp` construction in `maxSequenceForDate`; rewritten to string prefix/suffix checks and re-run clean. |
| Secret scan        | gitleaks 8.30.1 `gitleaks git . --config .gitleaks.toml --redact --exit-code 1`     | **PASS** — 43 commits scanned at source commit, no leaks found                                                                                                          |

Skipped browser tests (24) are existing platform-dependent paths: desktop-only tests skipped in the mobile project and mobile-only tests skipped in the desktop project; no test was weakened or suppressed to pass.

### New and updated tests

- `src/import/excelImport.test.ts` extended to 20 tests: footer/summary exclusion, blank vs. zero, binary float acceptance (`12.3`, `12.30`), rejection of `12.345`/`12.3450001`, ID → admission → exact-name matching, ambiguous manual confirmation, duplicate rows, no class/learner creation, existing-subject/scheme reuse, on-behalf attribution remains in `workbookAttribution.test.ts`.
- `src/domain/admissionNumbers.test.ts` (13), `src/import/rosterImport.test.ts` (6), `src/domain/threeTeacherAcceptance.test.ts` (3), `convex/admissionNumbers.test.ts` (3), `src/offline/staleSyntheticCleanup.test.ts` (3), `src/cloud/SharedClassesProvider.test.tsx` (7), and new cases in `src/data/actions.test.ts` (16 total).
- New Playwright spec `tests/e2e/phase-a-fixes.spec.ts` (5 tests × 2 projects): wizard and setup progress, Add learner DOM order and generated preview matching stored number, duplicate manual admission refusal, dashboard shortcuts, OWOP/duplicate subject guards, invite signed-out state, import summary/footer exclusion/manual match/decimal correction gating, and 360/390 px overflow checks. Existing e2e specs updated for the new class/roster seeding flow and new importer labels.

## 9. Screenshots (synthetic data only)

Folder: `docs/release/screenshots-phase-a-fixes/`

- Before (live staging prior release): `before-classes-1440.png`, `before-dashboard-1440.png`, `before-add-learner-1440.png`.
- After (new build): `after-create-class-1440.png`, `after-create-class-390.png`, `after-setup-progress-1440.png`, `after-add-student-1440.png`, `after-add-student-390.png`, `after-dashboard-shortcuts-1440.png`, `after-dashboard-shortcuts-390.png`, `after-add-subject-1440.png`, `after-import-preview-1440.png`.
- Automated QA also verified zero horizontal overflow at 320/360/390/430/768/820/1280/1440 px, axe accessibility scans of primary pages (existing suite), and dialog fit at 360/390 px. No real learner data or screenshots containing real data were added.

## 10. Known limitations and remaining risks

1. **History tab name:** SheetJS cannot write a worksheet named exactly `History` (reserved name). The tab is stored as `History `; subject identity in metadata, preview and imported subject name is exactly `History`. Removing the trailing space requires post-processing the XLSX XML outside SheetJS or another workbook library; it was not considered technically safe to hand-edit the package.
2. **Interactive Google sign-in / multi-account flows:** automated tests cover auth state, token renewal, expiry, shared provider loading and permission models, but interactive Google consent, real invitation acceptance by a second/third browser session and real handover across accounts were not executed in this preparation. Owner manual acceptance is required.
3. **Preserved Basic 5 learners lack admission numbers:** they were deliberately not mutated. Import into Basic 5 matches them by exact full name; to exercise admission matching, assign numbers via Edit or use an acceptance class seeded from the roster workbook.
4. **Provisional admission numbers:** offline signed-in numbers use collision-resistant `PXXXXX` suffixes and stay stable after creation; when online again the app does not rewrite them automatically, matching the stability promise. Server uniqueness is enforced when learners sync.
5. **Browser storage:** owner storage was not cleared. Targeted cleanup removes only the exact old synthetic class IDs; other local data remains. A fresh browser profile is still recommended for the owner acceptance run to avoid old service-worker caches or unrelated local state.
6. **Dependency advisories:** 4 moderate advisories in the `vite-plugin-pwa` build chain remain; no high/critical findings, dependencies not changed.
7. **Not performed:** production deployment, billing changes, authenticated DAST, k6 load testing, merge to `main`, or touches to the separate Phase B report-sheet worktree.
8. **Staging environment:** deployment uses the development Convex backend and synthetic data only. Live staging verification was a fresh local-only smoke check; the owner's signed-in acceptance run remains the final gate.

## 11. Owner acceptance package

Updated privately (outside the repository):

- `private/phase-a-owner-acceptance-package/OWNER-ACCEPTANCE-GUIDE.md` — simplified manual testing guide for the corrected Phase A flows and three-teacher workbook acceptance.
- Regenerated `00_Basic_5_Learner_Roster.xlsx`, `01_Class_Teacher_5_Subjects.xlsx`, `02_Subject_Teacher_A_Self_Upload.xlsx`, `03_Subject_Teacher_B_Class_Teacher_Upload.xlsx`.
- `MaSBA-Phase-A-Acceptance-Package.zip` refreshed with the updated guide and workbooks.
