# Cloud Sync, teacher access and mobile marks entry report

**Date:** 16 December 2026
**Scope:** PART 1 Cloud Sync permission handling, PART 2 Subject Teacher visibility and Class Teacher display, PART 3 mobile student-by-student marks entry, PART 4 quality assurance, PART 5 completion report.
**Repository:** local `main`, working tree contains uncommitted changes. Nothing pushed, merged, published, deployed, or changed in production or in the development Convex deployment during this phase.
**Decision:** **LOCAL ACCEPTANCE COMPLETE — AWAITING OWNER REVIEW.** Not production-ready. Staging publication requires separate owner approval, including deployment of the changed Convex functions to the development deployment.

Statuses used: VERIFIED (automated or direct evidence), IMPLEMENTED BUT NOT VERIFIED LIVE (needs owner action or external service), OWNER ACTION REQUIRED, NOT DONE.

---

## 1. Root cause of the Cloud Sync FORBIDDEN error

**Observed state:** Online · Signed in · pull idle · push failed · pending snapshot changes 1 · cloud revision 3 · last push none · server response `FORBIDDEN: only the Class Teacher can replace this workspace.` (request ID `5ac6a37bb8251df9`).

**Chain that produced the error:**

1. The signed-in account was a member of the shared class, but not its active `class_teacher` (the role is derived from `classMemberships` on the backend, not from the signed-in label).
2. Any local workspace edit is diffed by the store change listener. `planCollabOperations` sets `structuralChange` when classes, subjects, schemes, learners or finalizations are added/changed, or when a first mark is created alongside a structural edit.
3. When `structuralChange` was true, the client enqueued a **whole-workspace snapshot operation** into the `masba-offline/outbox` store (in addition to any single-record operations).
4. `SyncEngine` then called `sync:pushWorkspace`. On the server, `applyWorkspace` requires the caller to hold an active `class_teacher` membership for every class in the payload, and threw the plain error `FORBIDDEN: only the Class Teacher can replace this workspace.`
5. The engine treated the rejection as a generic failure: status `error`, retry with backoff, and another attempt on every `online` event, schedule tick, reopen and reconnect. The snapshot stayed in the outbox forever, so the forbidden push repeated.

**What the pending snapshot was:** it was a whole-workspace snapshot operation carrying structural change(s) (for example newly added learners, a subject/scheme change, or the first mark that the planner attached to a structural edit). The live device outbox was not available in this environment, so the exact record was not inspected. The Settings page now reads the snapshot operation's change summary and shows only categories and counts (for example `1 add learner`), never learner names or marks.

**Why single-record changes were affected:** the presence of the blocked snapshot kept the Cloud Sync page in a failed/pending state and triggered repeated push attempts; the independent collaboration queue was not the cause, but its progress was obscured by the snapshot error and by the misleading combined pending count.

## 2. Exact correction to the snapshot and collaboration workflow

Backend authorization was **not weakened**; the guard that rejects non-Class-Teacher workspace replacement remains in place.

- **Role-aware snapshot protection (`src/offline/syncEngine.ts`)**
  - `SyncEngine` receives `classRoles()` from `CollabEngine.classRoles()`, which reads the backend-derived roles from `collab:classesForMe`.
  - Before any network call, `runSync` checks each pending snapshot's payload classes. If the caller's known role for a class is not `class_teacher`, the operation is parked as `permission-required` with `blockedReason: 'class-teacher-required'` — no request is sent.
  - If the server still answers `FORBIDDEN` (for example a role changed after the check), the operation is parked once with the same status; it is excluded from automatic retries, backoff, `syncNow()` and `retryNow()`.
  - Snapshots that existed before this session are never pushed automatically after refresh, reopen, reconnect or an `online` event; only an explicit user action can push them.
  - `recheckPermissionRequired()` re-reads roles and releases parked operations only when the account is now the Class Teacher, then pushes.
  - `lastFullySyncedAt` is only recorded when nothing is pending, parked or in conflict. Pending counts exclude parked rows; `permissionRequiredCount` is reported separately.
  - Pulls triggered by access changes use `preserveLocalOnly: true`, so device-only classes, subjects, marks and finalizations are never erased by a refresh.
- **Planning and queueing (`src/offline/SyncContext.tsx`, `src/offline/collabOps.ts`)**
  - The change listener reads backend roles first. A snapshot is only planned as a fallback when every known role is `class_teacher` (or when no cloud role is known, i.e. device-only work).
  - For a Subject Teacher or Viewer, edits are planned as single-record collaboration operations. `planCollabOperations(..., { snapshotFallback: false })` no longer skips the first mark of a subject: it is queued as a single-record mark upsert.
  - If a non-Class-Teacher edit still requires a whole-workspace change, the snapshot is retained locally and the teacher receives a plain explanation that only the Class Teacher can upload it; permitted mark and learner changes still sync individually.
  - Save All in the student modal commits marks with `skipSyncPlanning: true` after writing its own single-record operations, so it can never turn into a snapshot.
- **Stale snapshot protection (`convex/collab.ts`)**
  - After applying a collaboration batch, the server now bumps `syncMetadata.serverRevision` for every affected user of the touched classes. A Class Teacher snapshot that started from an older revision therefore fails `pushWorkspace`'s base-revision check with `CONFLICT` instead of overwriting newer collaboration changes.
  - Regression test: `convex/masba.test.ts` — "rejects a Class Teacher snapshot that started before a newer collaboration change".
- **Truthful Cloud Sync UI (`src/pages/SettingsPage.tsx`)**
  - Two separate cards replace the combined pending-snapshot block:
    - **Single-record collaboration changes** (`data-testid="collab-sync-summary"`): queued count, conflicts/rejected, who may submit and what happens locally.
    - **Whole-workspace snapshot changes** (`data-testid="snapshot-sync-summary"`): Waiting to sync count, Permission required count, `Contains: …` change summary, role explanation, the friendly FORBIDDEN explanation, a **Check permission again** button, and an explicit note that whole-workspace uploads never run automatically after refresh, sign-in or reconnect and that a stale snapshot cannot overwrite newer collaboration changes.
  - Status labels are truthful: `On this device only`, `Saved on this device`, `Saved on this device · offline`, `Waiting to sync`, `Syncing`, `Synced to school records`, `Needs attention`, `Sign in required`, `Permission required`. Local saving is never labelled as cloud-synchronised.
  - The sync diagnostic now reports `pendingCount` including parked rows, alongside the separate counts.

## 3. Evidence that Subject Teachers can synchronise assigned-subject marks without replacing the workspace

| Requirement                                                                       | Evidence                                                                                                                                                                                                                                                                                                                          | Status                               |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Subject Teacher submits an authorised mark change without replacing the workspace | `src/offline/collabOps.test.ts`: "queues a Subject Teacher first mark as a single-record operation even with a structural edit" and "keeps Class Teacher structural planning unchanged by default"                                                                                                                                | VERIFIED (unit)                      |
| Forbidden snapshot is not sent and does not retry                                 | `src/offline/syncEngine.test.ts`: "parks a Subject Teacher snapshot locally without calling the server" (push calls 0, row status `permission-required`, snapshot intact); "parks a server-forbidden snapshot once and never retries it automatically"; "does not replace the workspace automatically after refresh or reconnect" | VERIFIED (unit)                      |
| Permitted single-record changes still sync while a snapshot is blocked            | `src/offline/syncEngine.test.ts`: "keeps single-record collaboration sync working while a snapshot is blocked"                                                                                                                                                                                                                    | VERIFIED (unit)                      |
| Class Teacher snapshot allowed; Viewer blocked                                    | `src/offline/syncEngine.test.ts`: "allows an authorised Class Teacher snapshot and blocks a Viewer"                                                                                                                                                                                                                               | VERIFIED (unit)                      |
| Parked snapshot released only after an explicit permission recheck                | `src/offline/syncEngine.test.ts`: "releases a parked snapshot only after an explicit permission recheck"                                                                                                                                                                                                                          | VERIFIED (unit)                      |
| Stale snapshot cannot overwrite newer collaboration changes                       | `convex/masba.test.ts` stale-snapshot conflict test                                                                                                                                                                                                                                                                               | VERIFIED (backend `convex-test`)     |
| Subject assignment governs access                                                 | `convex/collab.test.ts`: subject `assignedToMe` true only while `canEnterMarks`; false after flags removed; typed `teacherLabel` never yields `assignedToMe`                                                                                                                                                                      | VERIFIED (backend)                   |
| Failed operations retain local data; retries do not duplicate                     | Existing `syncEngine.test.ts` queue/replay/transient/expiry tests plus the new role-aware tests; `collabEngine` duplicate `operationId` handling                                                                                                                                                                                  | VERIFIED (unit)                      |
| Settings shows the two queues separately and honestly                             | `tests/e2e/conflict-review.spec.ts` "cloud sync and shared classes show the same signed-out state" (updated to the new snapshot summary)                                                                                                                                                                                          | VERIFIED (browser, local-only build) |

**Not verified live:** a two-Google-account browser session against the development Convex deployment. It needs real Google sign-in and the owner's accounts; this is listed under owner actions.

## 4. Root cause of the missing class and subject visibility

1. **No pull after invitation acceptance.** Accepting an invitation created the membership on the server, but the client kept reading only its local workspace. `useActiveContext` and every page (Classes, Overview, Marks Entry, Results, analytics) read local classes, so the shared class never appeared. There was no automatic pull on acceptance, assignment, revocation or handover.
2. **Display name was not an assignment.** `subjects:assignTeacher` existed on the backend, but the Classes page only saved the free-text `teacherLabel`. The invited teacher therefore had no `teachingAssignments` row and `assignedToMe` stayed false.
3. **Assignment flags were ignored in queries.** `subjects:listByClass` and the bounded pull marked `assignedToMe` true for any assignment row, even when `canEnterMarks` was false, so revoking edit rights did not remove the subject from the teacher's list.
4. **No client-side role gating.** Marks Entry did not distinguish Viewer from Subject Teacher or check whether a subject was assigned, so unassigned subjects were still editable locally.

**Corrections implemented:**

- `CollabEngine.classRoles()` exposes backend-derived roles per class; `onAccessChanged` fires after invitation acceptance, teacher assignment/removal, member revocation and accepted handover.
- `SyncContext` reacts by pulling with `{ force: true, preserveLocalOnly: true }`. `mergeRemoteWorkspace` keeps device-only records and refreshes shared classes, subjects and their `assignedToMe` flags (`mergeRemoteSubjects`).
- `SharedClassesCard` loads classes, invitations and members together and refreshes the workspace after acceptance; it no longer clears members while reloading.
- `ClassesPage` now has verified assignment controls for shared classes: a selector of active `subject_teacher` members (name and email), **Assign verified teacher**, and **Remove** per assigned teacher, all calling `collab.assignTeacher` on stable user and subject IDs, then refreshing both cloud state and local workspace. The teacher name field is relabelled "Teacher name (display only — does not grant access)" and legacy name-only labels show a warning instead of being mapped to an account.
- `convex/subjects.ts` and `convex/lib/pull.ts` derive `assignedToMe` from `assignment.canEnterMarks` only.
- `src/app/access.ts` (`useClassAccess`) derives editing and finalization rights from cached backend roles and verified assignment. Viewer is read-only; an unassigned Subject Teacher sees the class and subject list but gets "You are not assigned to this subject. Ask the Class Teacher to assign it to you before entering marks." Marks Entry defaults to **My subjects** with a read-only **All subjects** view and an explicit empty state when nothing is assigned yet.
- Refresh after acceptance or assignment no longer needs sign-out, storage clearing or reinstall.

## 5. Evidence that assignment and membership work across teacher-facing pages

| Area                                                       | Evidence                                                                                                                                                                | Status                                      |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Backend membership, assignment, revocation, handover       | `convex/collab.test.ts` (21 tests), `convex/masba.test.ts` (16 tests), `convex/pull.test.ts` (invited teacher and post-handover Class Teacher pages)                    | VERIFIED (backend)                          |
| Shared class arrives after acceptance                      | `src/offline/pullProtocol.test.ts`: "preserves device-only classes and refreshes server subject access when requested"                                                  | VERIFIED (unit)                             |
| Marks Entry respects assignment and role                   | `useClassAccess` gating in `MarksEntryPage`; e2e "teacher scope hides subjects she does not teach and blocks one-subject overall positions" passes                      | VERIFIED (unit + browser for teacher scope) |
| Subject list `assignedToMe`                                | `convex/collab.test.ts` new tests                                                                                                                                       | VERIFIED (backend)                          |
| Class Teacher display from membership records              | `src/components/HandoverPanel.test.tsx` (3 tests)                                                                                                                       | VERIFIED (component)                        |
| Shared-class assignment UI and live two-account visibility | Requires a configured Convex deployment and two Google accounts; not exercised in the local-only browser build (the Shared classes card is hidden without a Convex URL) | OWNER ACTION REQUIRED                       |
| Legacy name-only records                                   | Flagged in the subject configuration with a warning; never auto-mapped to an account                                                                                    | VERIFIED (code + UI)                        |

## 6. Root cause and correction for the inconsistent Class Teacher display

**Root cause:** the collapsed Shared Classes card and the Members/Handover panel used different member sources. `SharedClassesCard` loaded members lazily only when the Members panel was opened, and cleared `members` to `[]` while reloading. `HandoverPanel` derived the Class Teacher from that array, so whenever it was empty it fell back to `Not recorded`, while the open panel still showed the loaded name. Other places could show an optional metadata label instead of membership records.

**Correction:**

- `SharedClassesCard` loads members for every shared class together with the class list, keeps previous members while refreshing, and passes `loading` to `HandoverPanel`.
- `HandoverPanel` reads only active `class_teacher` memberships:
  - while loading: `Loading…` (role `status`) instead of `Not recorded`;
  - exactly one active Class Teacher: the name from membership records;
  - more than one: an error-styled list marked "more than one active Class Teacher — needs review";
  - none: `Not recorded — no active Class Teacher membership`.
- The subject assignment selector lists only active `subject_teacher` members; invitations never create a Class Teacher, and handover remains the only path that changes Class Teacher responsibility (accepted handover demotes the previous holder on the backend).
- No legacy membership is silently rewritten. Inconsistent records are reported for owner review.

## 7. Screenshots of the redesigned mobile marks-entry experience

Generated by `tests/e2e/mobile-marks.spec.ts` on the Playwright Pixel 5 emulation with synthetic learners only:

- `docs/release/evidence/mobile-marks-list.png` — phone marks list: one full-width row per learner with name, total/position or missing count, and a draft/Complete badge; no horizontal scrolling; the header shows the logo, controls and a compact truthful save status.
- `docs/release/evidence/mobile-student-entry.png` — full-screen student entry sheet: class and subject, learner name, `Student 1 of 6`, saved-on-device status, each component with its maximum and saved-mark hint, and the footer with Previous Student, Next Student, Close, Save All, Save and Next and Save and Close.

The modal is a full-screen sheet on phones (≤760 px) and a centred dialog on larger screens. Inputs use `inputMode="decimal"`, fields are stacked vertically, the body scrolls while header and footer stay fixed, and touch targets are at least 44 px.

## 8. Durable draft and recovery mechanism

- **Store:** IndexedDB database `masba-drafts`, object store `cells` (key path `key`). Each draft stores the raw `value`, validation `error`, stable identity (`classId`, `termId`, `subjectId`, `learnerId`, `componentId`), `updatedAt`, and a reserved `pendingOperationId` once a commit is attempted. Drafts are encrypted when a recovery vault is unlocked.
- **Stable key:** `classId::termId::subjectId::learnerId::componentId` (`draftKeyFor(cellIdentity(...))`). The legacy `learnerId:componentId` key is still read on upgrade and is replaced by the stable key on the next edit.
- **Immediate persistence:** every change in the modal or grid writes the draft through a serialised promise chain immediately (no debounce, no reliance on React state). A late IndexedDB read on page load is merged with touched keys, so a slow read can never overwrite a value typed or committed in the current session.
- **Dismissal is not deletion:** Close, Escape, the X button and backdrop dismissal keep drafts and show a message that unfinished entries stay on the device and can be resumed. The marks toolbar shows `N uncommitted cell(s) · unfinished entries on this device`, **Resume unfinished entries**, **Save All** and **Discard drafts**. Discard requires an explicit `window.confirm` naming the count and subject; saved marks are not affected.
- **Commit sequence (Save All, Save and Close, Save and Next):**
  1. `buildDraftBatch` validates every draft for the subject or the current learner with the shared rules: blank → null, `0` is a real mark, maximum per component, at most two decimals, comma decimal accepted.
  2. Invalid drafts keep their exact text and message; valid learners are committed independently, so one invalid learner never discards other valid entries.
  3. In cloud mode, each valid draft gets a `pendingOperationId` (reused on retry) and a single-record mark `upsert` record is written to `masba-offline/collabOutbox` in one IndexedDB transaction via `enqueueCollabOperations` **before** touching the marks store. Failure here aborts the commit and keeps drafts.
  4. Valid marks are written with `setMarksBulk` and `skipSyncPlanning: true`; the store is flushed and the commit only proceeds when the local store reports `saved`.
  5. Drafts are deleted in one IndexedDB transaction (`deleteDrafts`) only after both the outbox write and the local marks save succeeded. `collab.syncNow()` then sends the durable operations. Unchanged drafts are cleared without writing.
- **Offline:** entry, save and draft recovery work offline because all steps are local. The modal and toolbar show truthful cloud status (for example `Saved on this device · no changes waiting to sync`, `… syncing to school records`, `… permission required (sign in again to sync)`); local saving is never presented as cloud sync.
- **Save All is not a workspace replacement:** it writes single-record mark operations only and suppresses snapshot planning.
- **Recovery after crash:** reopening the marks page reloads drafts from IndexedDB and shows the unfinished count and Resume unfinished entries.

## 9. Test results and exact pass/fail/skip counts

All commands were run locally after the final change.

| Check                                                                                      | Command                                                                                                                                                      | Result                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Formatting                                                                                 | `npm run format:check`                                                                                                                                       | Passed                                                                                                                                                                                     |
| Lint                                                                                       | `npm run lint`                                                                                                                                               | Passed, 0 problems                                                                                                                                                                         |
| TypeScript                                                                                 | `npm run typecheck`                                                                                                                                          | Passed                                                                                                                                                                                     |
| Convex TypeScript                                                                          | `npm run typecheck:convex`                                                                                                                                   | Passed                                                                                                                                                                                     |
| Unit, backend and integration (Vitest, jsdom, fake IndexedDB, edge runtime, `convex-test`) | `npm test`                                                                                                                                                   | **44 files passed, 304 tests passed, 0 failed, 0 skipped** (166.7 s)                                                                                                                       |
| Browser end-to-end (Playwright, desktop + Pixel 5)                                         | `npx playwright test`                                                                                                                                        | **90 passed, 24 skipped, 0 failed** (114 total; desktop 51 passed, mobile 39 passed; 4.6 min)                                                                                              |
| Production build                                                                           | `npm run build`                                                                                                                                              | Passed; PWA inject manifest with 15 unique precache URLs (19 manifest entries; 1,137.96 KiB), `dist/sw.js` generated, all precached files present in `dist`                                |
| Dependency audit                                                                           | `npm audit --audit-level=high`                                                                                                                               | Exit 0; 4 moderate advisories in build tooling (`workbox-build` → `glob` → `minimatch` via `vite-plugin-pwa`); no high or critical; fix requires a breaking `vite-plugin-pwa` major change |
| SAST                                                                                       | `semgrep --config auto --error --quiet src convex`                                                                                                           | Exit 0, no findings                                                                                                                                                                        |
| Secret scan                                                                                | gitleaks binary not installed locally; heuristic scan of tracked and untracked files for Google client secrets, private keys, deploy keys and refresh tokens | 0 findings; CI workflow pins the official gitleaks binary on Linux                                                                                                                         |

**E2E skip breakdown (all intentional):** 6 desktop skips are the mobile-only `mobile-marks.spec.ts` journeys (`test.skip(!isMobile)`). 18 mobile skips are desktop-oriented journeys (spreadsheet grid keyboard/paste/offline/refresh journeys, printable PDF, accessibility scan on desktop layout, roster reuse, teacher scope, tablet layout, sidebar collapse, screenshot capture, add-subject-after-import).

**Environment note:** the first full Playwright run failed almost entirely because the sandbox's safe-delete shim blocked Playwright's cleanup of accumulated artifacts under the default `test-results` directory. Re-running with a fresh per-run `--output` directory produced genuine results. No test, assertion or CI gate was weakened. The single real failure seen in an intermediate full run was a race in `MarksEntryPage` where a late IndexedDB draft read could overwrite a draft typed moments earlier; this was fixed with touched-key merging and verified by the final full pass.

**Mapping to the required test lists:**

- PART 1 (9 scenarios): Class Teacher, Subject Teacher and Viewer snapshot protection, single-record sync, no automatic push, no duplicate retry, stale snapshot conflict and retained local data are covered by `syncEngine.test.ts` (12 tests), `collabOps.test.ts` (10), `convex/masba.test.ts` and `convex/collab.test.ts`; the Settings separation is covered by browser test.
- PART 2 (11 scenarios): backend membership, assignment, revocation, handover, `assignedToMe` and typed-label rejection are covered by `convex/collab.test.ts`, `convex/masba.test.ts`, `convex/pull.test.ts`, `pullProtocol.test.ts` and `HandoverPanel.test.tsx`; teacher scope is covered in the browser. The two-account live browser journey is an owner action.
- PART 3 (19 scenarios): mobile modal, Save and Close, Save and Next, Previous/Next, Save All with one invalid learner, close and reopen, refresh, offline reload, partial values, blank versus zero, above-maximum and non-numeric validation, discard confirmation and no horizontal overflow are covered by the six mobile browser tests and 10 `studentEntry.test.ts` unit tests. Decimal-place, negative and duplicate-operation rules are covered by unit/backend tests. PWA restart on a physical phone is an owner action.

## 10. Browser and device acceptance results

| Environment                                                             | Result                                                                                                                                | Evidence                                                                             |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Desktop Chrome (Playwright, 1440×900)                                   | 51 passed, 18 skipped, 0 failed                                                                                                       | Full suite                                                                           |
| Mobile Chrome emulation (Playwright Pixel 5, 393×851)                   | 39 passed, 6 skipped, 0 failed                                                                                                        | Full suite; 6 mobile marks-entry journeys; offline reload with active service worker |
| Installed PWA on physical phone                                         | NOT TESTED — needs a physical device and staging over HTTPS                                                                           | OWNER ACTION REQUIRED                                                                |
| Physical Windows Chrome, Firefox, Android Chrome, iOS Safari, iPad      | BLOCKED — no physical devices available                                                                                               | See `docs/DEVICE_QA.md`                                                              |
| Two separate Google accounts (live)                                     | NOT TESTED — needs real Google sign-in and the owner's accounts                                                                       | OWNER ACTION REQUIRED                                                                |
| Subject assignment and revocation (live)                                | NOT TESTED live; covered by backend and unit tests                                                                                    | OWNER ACTION REQUIRED                                                                |
| Cloud push and pull, conflict preservation, finalized protection (live) | NOT TESTED live against the development deployment; covered by backend and unit tests                                                 | OWNER ACTION REQUIRED                                                                |
| Responsive marks entry and offline draft recovery                       | VERIFIED in emulation: no horizontal overflow, full-screen sheet, drafts restored after close, navigation, refresh and offline reload | Mobile e2e + screenshots                                                             |

## 11. Data integrity and remaining risks

**Data integrity:**

- No production or development database was accessed, migrated or modified during this phase. All automated tests use synthetic learners.
- The existing local workspace, marks, drafts, finalized results and queued operations were not cleared or replaced by any code path added here. Pulls triggered by access changes use `preserveLocalOnly: true`.
- Local draft commits write outbox operations before local marks, delete drafts only after both succeed, and reuse reserved operation IDs on retry.
- No whole-workspace replacement is attempted for Subject Teachers or Viewers; stale Class Teacher snapshots now conflict instead of overwriting newer collaboration changes.
- Side effect of running the browser suite: `docs/release/screenshots-phase11/*.png` were regenerated from synthetic data by the existing screenshot test.

**Remaining risks and defects:**

1. **Development Convex not updated in this phase.** The backend changes (`convex/collab.ts` revision bump, `convex/subjects.ts` and `convex/lib/pull.ts` access derivation) are verified with `convex-test` only. They take effect on the development deployment only after an approved deployment. Until then, live behaviour of the revision bump and `assignedToMe` change is not active.
2. **Live two-account flow unverified.** Invitation, acceptance, assignment, revocation and handover across two real Google accounts have not been exercised in a browser against Convex.
3. **Physical device and installed PWA unverified.** Emulation is not physical-device evidence.
4. **Spreadsheet quick-edit and paste path differs from the modal path.** Grid edits and pasted blocks still commit through the change listener's single-record planning rather than the modal's pre-reserved operation ID and explicit outbox transaction; they remain single-record operations and are not whole-workspace replacements, but an operation ID is generated at planning time rather than reserved in the draft. Pasting over a cell that already has an unfinished draft leaves that draft displayed (drafts take precedence over saved marks) until it is committed or discarded. Both are desktop-spreadsheet edge cases; recommend aligning them with the modal commit path in a follow-up.
5. **Legacy name-only teacher labels and inconsistent memberships** are reported, not repaired. An owner-approved reconciliation is still needed for existing records.
6. **Offline role cache.** `useClassAccess` caches role and permissions (no learner data) in `localStorage` so offline entry keeps working for a previously downloaded class. If a role or assignment changes on the server while the device is offline, the device may allow local edits until the next sync; the server remains the authority and rejects unauthorised operations.
7. **Mobile toolbar density.** On narrow phones the search box and summary badges in the marks toolbar are compact; the list, modal and save actions are fully usable and no horizontal overflow was measured.
8. **Dependency advisories.** Four moderate advisories remain in build tooling; no runtime high/critical advisory.
9. **Production readiness is not claimed.** Passing automated tests and emulation do not replace staging publication, live two-account verification and physical device acceptance.

## 12. Readiness for staging publication

**Recommendation: ready for owner review and a controlled staging publication once the owner approves the following steps.** It is not ready for production.

Prerequisites before staging publication:

1. Owner review of this report and the local diff.
2. Separate owner approval to deploy the changed Convex functions (`convex/collab.ts`, `convex/subjects.ts`, `convex/lib/pull.ts`) to the development deployment — no deployment was performed in this phase.
3. Separate owner approval to publish the staging frontend build.
4. After publication: owner smoke test with two Google accounts on staging (invite, accept, assign, enter marks as Subject Teacher, confirm no FORBIDDEN error, confirm Class Teacher name is consistent, confirm mobile entry and draft recovery on a phone).

No push, merge, permission change, staging publication, production deployment or billing change was performed. The work stops here at the completed local acceptance report and awaits the owner's review and separate approval.

---

## 13. Follow-up: notifications cover every notice a teacher must attend to

**Owner request (16 December 2026, after the acceptance report):** the notification bell must respond to all-round notices — when a message is sent the other users must receive a notification alert; not only invitations or submissions/finalizations.

**Root cause found:** `notifications:listMine` only derived pending invitations, submitted subjects and overall finalizations. Class messages (`messages` table), pending Class Teacher handovers and subject-level finalizations were never part of the feed, so the bell counter never changed for them.

**Changes implemented:** `convex/notifications.ts` (new kinds `message`, `handover`, `subject-finalization`; limit raised to 50), `Notice.kind` union and notice refresh bus (`src/cloud/noticeBus.ts`), `src/components/NotificationBell.tsx` (per-notice seen IDs in `masba.notifications.seen` with legacy timestamp cutoff, counter capped at `9+`, 15 s poll plus visibility/online refresh and immediate refresh signal, notices arriving while the panel is open are marked seen), `src/pages/MessagesPage.tsx` (signals the bell after a successful send), tests in `convex/collab.test.ts` (invitation, message, handover, subject-finalization) and `src/components/NotificationBell.test.tsx` (unread counter, `9+`, seen persistence, refresh signal), docs in `docs/architecture/COLLABORATION_QUEUE.md`.

**Verification:** `npm run format:check`, `lint`, `typecheck`, `typecheck:convex`, `npm run build` all pass. `npm test`: 44 files, 311 tests passed. Bell e2e (`tests/e2e/masba.spec.ts` — desktop) passed.

**Backend deployment note:** `convex/notifications.ts` changed; the new notice kinds appear in the live bell only after the changed Convex functions are deployed to the development deployment with separate owner approval (not done in this phase).
