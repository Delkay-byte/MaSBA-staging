# MaSBA Phase B — Owner Decision Register and Isolated Live Integration Test Plan

**Date:** 18 December 2026
**Companion report:** `docs/release/PHASE_B_GATE_EVIDENCE_REPORT.md`
**Status:** Prepared only — **NOT EXECUTED**. Requires separate explicit owner approval. No deployment, backend connection, staging/production access, browser-data clearing, migration apply or real learner record change was performed.

## 1. Execution boundary for the proposed live tests

The live plan must not touch:

- The Phase A staging frontend (`https://delkay-byte.github.io/MaSBA-staging/`) or its backend. That staging site uses the existing development Convex deployment `dev:fast-meerkat-264` (`https://fast-meerkat-264.convex.cloud`); it is **not** an isolated test backend for this gate.
- Any production Convex or Pages deployment (no production deployment is approved).
- Real learner names, marks, admission numbers, real report remarks, real school signature images or the teacher’s real Google account/browser profile.
- Phase A staging database cleanup, reset or record deletion.

Use a **new, dedicated Convex test deployment** created only for this gate, local preview frontend only, synthetic test data only and owner-provisioned test Google identities. Do not publish the test frontend to GitHub Pages.

## 2. Owner decision register

| ID  | Decision required                                                                                                       | Options / recommendation                                                                                                                                                                                                                                                                                                                                                                                                         | Why it blocks release or what it unblocks                                                                            |
| --- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| D1  | Approve creation and use of a new isolated Convex test backend and test OAuth identities                                | Recommend: owner creates a new Convex dev deployment (`masba-phase-b-gate`, separate from `dev:fast-meerkat-264` and production) and a dedicated test Google OAuth client with local preview origin; approve running scenarios 1–9 below.                                                                                                                                                                                        | Unblocks all live authentication, role, sync, recovery and permission verification.                                  |
| D2  | Accept or replace the `glob@14.0.9` npm override                                                                        | Options: accept reviewed out-of-range build-time override (`workbox-build` declares `glob ^11.0.1`), wait for upstream compatible release, or accept a reviewed `vite-plugin-pwa` major downgrade (not recommended).                                                                                                                                                                                                             | Must be explicitly accepted before treating `npm audit` as risk-cleared; otherwise remains an open release decision. |
| D3  | School approval policy for Head Teacher signature use/delegation and who authorises official report management/issuance | Recommend: owner records written school approval naming the authorised Class Teacher(s) and Head Teacher signature use/delegation policy. The application records uploader/time/version/reason but cannot prove personal signature approval.                                                                                                                                                                                     | Required before any real official report is issued; no second-human approval workflow currently exists.              |
| D4  | Decide whether official report snapshots/PDFs need server-side recomputation or signing                                 | Current implementation generates snapshot/PDF on the authorised Class Teacher client; Convex verifies linkage, metadata, checksums, A4 PDF structure, active signature and immutability, but does not recompute marks/content from authoritative records. Recommend: accept this risk for advisory/teacher-managed reports only if the school accepts it; otherwise require server-side generation/verification before real use. | Determines whether the current design is acceptable for real official records.                                       |
| D5  | Decide mandatory vault/device policy for local IndexedDB data                                                           | Report stores are AES-GCM sealed only when the vault key is unlocked; otherwise they rely on browser profile/OS disk protection. Recommend: mandate vault/device lock and private export storage for real learner data.                                                                                                                                                                                                          | Data protection policy for lost/shared devices.                                                                      |
| D6  | Independent penetration test                                                                                            | Existing Phase 5 decision defers independent testing to 12 June 2027; this feature has no independent pentest. Owner may keep deferral or schedule earlier.                                                                                                                                                                                                                                                                      | Remaining assurance gap, explicitly unverified.                                                                      |
| D7  | Approve commit/push/PR/publication/staging/production separately after gate review                                      | No approval is granted by this report; review evidence and live test results first.                                                                                                                                                                                                                                                                                                                                              | Release boundary; separate explicit approval is mandatory.                                                           |
| D8  | Confirm exclusion of main-worktree persistent-session/cloud-sync changes                                                | Main worktree has uncommitted unapproved changes and persistent-session work marked NOT READY; they were not integrated. Recommend keeping excluded unless separately reviewed and approved.                                                                                                                                                                                                                                     | Prevents accidental inclusion of unapproved work.                                                                    |
| D9  | Confirm no staging database reset/cleanup or owner-browser clearing is needed for this gate                             | Recommend leaving staging and owner browser data untouched; use only new test profiles and isolated test deployment.                                                                                                                                                                                                                                                                                                             | Preserves Phase A staging and owner data.                                                                            |

## 3. Isolated live test environment setup

### 3.1 Backend

1. After D1 approval, in the owner’s Convex dashboard create a **new** Convex project/deployment dedicated to this gate, for example `masba-phase-b-gate`. Confirm the CLI/CLI banner target name before any command; never pass `--prod`; never use `dev:fast-meerkat-264`.
2. Create a gitignored local env file for the isolated deployment (example `.env.phase-b-gate`, outside tracked files) containing:
   - `CONVEX_DEPLOYMENT=dev:<new-test-deployment-name>`
   - `VITE_CONVEX_URL=https://<new-test-deployment-name>.convex.cloud`
   - `VITE_GOOGLE_CLIENT_ID=<public test OAuth client ID>`
   - `VITE_APP_RELEASE=phase-b-gate`
   - backend-only `GOOGLE_CLIENT_ID=<same test OAuth client ID>` set on the test Convex deployment environment (keep deploy keys in owner/CI secret storage, never in `VITE_*` variables or the repository).
3. Deploy the integrated Phase B schema/functions to that new test deployment from a clean isolated copy/worktree of this candidate, using the approved Convex CLI procedure after confirming the target banner (for example `npx convex dev --once --env-file .env.phase-b-gate`). Do not copy data from staging, development or production. The deployment starts empty.
4. Verify `GOOGLE_CLIENT_ID` on the test deployment matches the test OAuth client so Convex validates the Google ID token audience.

### 3.2 Test identities and Google OAuth

Use three dedicated, owner-controlled test Google accounts — do not use the real teacher account or real learner data:

| Identity       | Role in test                                                                     | Purpose                                                                              |
| -------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Test Teacher A | Class Teacher (class creator/owner membership)                                   | Management, signature, issuance/reissue, recovery, offline sync, conflicts.          |
| Test Teacher B | Subject Teacher (invited/accepted membership with `enterMarks`, optional `view`) | Assigned-subject SBA/marks, read-only reports, denied unassigned/management actions. |
| Test Viewer C  | Viewer member (invited/accepted membership with `view`)                          | Read-only verification and server write rejection.                                   |

- Configure a dedicated test Google OAuth client (or owner-approved test client) with authorized JavaScript origin for the local preview URL, e.g. `http://127.0.0.1:48230`, and whatever redirect origin the provider requires. Do not broaden scopes on the production/real client. Only Google identity scopes are required for these tests; Google Drive backup is not part of these scenarios.
- Keep OAuth secrets out of the frontend, repository, logs and screenshots. Tokens remain in memory only. Do not export/copy tokens between devices; sign in separately on each fresh browser profile.
- For direct server rejection checks, invoke functions through the app/test harness using in-memory test identity tokens or a Convex test invocation configured for the isolated deployment; record only function name, identity label and error code/message (never tokens).

### 3.3 Frontend and synthetic data

1. Build the integrated Phase B candidate in an isolated copy with the test environment variables and serve it locally on a unique port (e.g. `http://127.0.0.1:48230`). Verify the network log contains only the isolated Convex URL and no staging/production host.
2. Use fresh browser profiles/contexts for Device A and Device B and for each identity; do not use the owner’s real browser profile.
3. Synthetic dataset:
   - Academic year `2026/2027`, term `Term 1`, school `Synthetic Test School`, class `Basic 5` (and a separate `KG` opt-in class for OWOP scenario), synthetic teacher names.
   - Six synthetic learners `SYNTHETIC LEARNER 01`–`06` with admission numbers `SYN-2026-001`–`006`, alternating genders.
   - Subjects `ENGLISH LANGUAGE` and `MATHEMATICS` with default schemes; full synthetic marks for both.
   - Synthetic PNG test signature image (generated placeholder, clearly marked synthetic; never a real Head Teacher signature).
4. Preserve evidence (screenshots, JSON exports containing synthetic data only, checksums, response codes/messages) under a private evidence folder; never publish it.
5. After testing, destroy or leave the isolated synthetic deployment as the owner directs; never copy its records to staging or production.

## 4. Live test scenarios and expected results

Execute each scenario on the isolated backend with Test Teacher A, B, C as specified. Record pass/fail, response codes/messages, audit entries and synthetic checksums. If any expectation fails, stop and record it as a release finding rather than weakening the test.

### Scenario 1 — Report field offline save and sync

**Actor:** Test Teacher A on Device A (fresh profile).
**Steps:** Open Official reports for `Basic 5`/`Term 1`/first synthetic learner; set browser offline; enter attendance, out-of, conduct, interest, remarks and promoted-to fields; observe save state; reload/close and reopen offline; restore online; allow the report outbox to drain; verify with a server read/audit and (optionally) Device B sign-in.
**Expected:**

- Local values are persisted before any cloud call; status is waiting/not cloud-saved while offline and after restart the exact values remain.
- No success indicator appears before server acknowledgement.
- On reconnect the operation drains with its stable operation ID; server fields match exact local text; audit `report.fields.save` has actor Test Teacher A, time and changed fields; replaying the same operation returns duplicate acknowledgement without a second audit row.

### Scenario 2 — Issued report and exact PDF recovery on a second device/profile

**Actor:** Test Teacher A on Device A, then fresh Device B.
**Steps:** Upload the synthetic PNG signature; enter synthetic report fields; issue report v1; record `reportId`, snapshot checksum, PDF checksum and SHA-256 of the exact PDF. Open a fresh Device B profile, sign in as Test Teacher A, pull shared class data, open Official reports and recover issued report/PDF from the cloud; compare downloaded PDF bytes/checksum with Device A. On Device A or B reissue v2 with a reason.
**Expected:**

- v1 stores immutable snapshot and exact A4 PDF with matching checksums; `issuedReports`/artifacts show `hasPdf`.
- Device B recovers v1 metadata, snapshot and byte-identical PDF (same SHA-256 and PDF checksum); playback/download matches; no fabricated PDF for metadata-only records.
- Reissue requires a reason, creates a new `reportId` with version 2 and `previousReportId = v1`, and v1 remains unchanged; issue/reissue audit rows are present. No reissue without reason or without an existing learner/term report.

### Scenario 3 — Checksum and immutability verification

**Actor:** Test Teacher A on isolated test device; optional isolated deployment admin check.
**Steps:** With an issued report present, capture snapshot/PDF checksums. In the isolated test browser profile only, tamper with a copy of the local IndexedDB snapshot or PDF bytes (flip one character/byte) and attempt recovery/verification; verify local recovery rejects it and does not overwrite the original record. Verify via UI/server query that valid records match checksums; verify no update/delete mutation is exposed for issued reports and that attempting a replacement through local API is rejected. Do not modify staging/production or real records.
**Expected:**

- Tampered snapshot or PDF produces an integrity/verification error; the existing valid local record is not overwritten.
- Exact artifact reassembly verifies chunk order, total byte length and checksum; incomplete/tampered chunks are rejected.
- Reissue is the only path to a new version; immutable v1 content and checksums do not change.

### Scenario 4 — Class Teacher management permissions

**Actor:** Test Teacher A (Class Teacher).
**Steps:** Create class/learners/subjects; generate/manual admission number and confirm duplicate rejection; upload signature v1; attempt replacement without reason (expect validation error); replace with reason v2; edit report fields; issue/reissue report; recover PDF; inspect audit rows. Confirm Subject Teacher/Viewer invitation/revocation controls appear only for Class Teacher.
**Expected:**

- All Class Teacher report management actions succeed only under Test Teacher A’s class membership.
- Replacement without reason fails; v2 is active, v1 inactive, full version history and uploader label retained; audit records actor/time/reason/changed fields.
- Class/learner/subject management respects Phase A admission rules and duplicate subject/OWOP guards; no other account can manage.

### Scenario 5 — Subject Teacher and Viewer read-only permissions

**Actors:** Test Teacher B (Subject Teacher assigned to `MATHEMATICS` only) and Test Viewer C.
**Steps:** Invite B and C using Test Teacher A; accept invitations as each identity. Verify class visibility and report view:

- B/C view Official reports/signatures/issued reports if membership `view` granted.
- Attempt UI and direct server calls: save report fields, upload/replace signature, issue/reissue/store PDF, edit class/learners/subjects, invite teachers.
- B enters marks/SBA only for assigned `MATHEMATICS`; attempt `ENGLISH LANGUAGE` and unassigned subject writes.
- C attempts mark entry and any report mutation.
  **Expected:**
- B and C can read only authorised class/learner/term data; no report edit/signature/issue/reissue controls render for them.
- Direct server calls from B/C to report management mutations fail with FORBIDDEN/NOT_FOUND; B can write marks/SBA only for assigned `MATHEMATICS` with membership `enterMarks`; B’s writes to unassigned `ENGLISH LANGUAGE` fail; C’s writes fail.
- Existing finalize rules remain exactly as `docs/ROLE_PERMISSION_MATRIX.md`: no new authority is introduced.

### Scenario 6 — SBA import attribution and assigned-subject authorization

**Actors:** Test Teacher B (assigned `MATHEMATICS`), Test Teacher A and Test Viewer C.
**Steps:** B uploads a synthetic SBA workbook for assigned `MATHEMATICS` with prepared-by/on-behalf fields; verify preview/import and audit. B attempts an SBA workbook for unassigned `ENGLISH LANGUAGE`. C attempts an SBA upload. A uploads for `MATHEMATICS` as Class Teacher. Attempt an SBA import for OWOP in a Basic 1–9 class. Repeat the same operation ID.
**Expected:**

- B’s assigned-subject import succeeds; audit `import.sba` records authenticated uploader B’s name/email/ID, prepared-by/on-behalf fields, counts and operation ID; repeating the operation returns duplicate without a second audit row.
- B’s unassigned-subject import, C’s import and any Basic 1–9 OWOP import fail server-side; preview/UI also warns/rejects where applicable.
- A’s Class Teacher import succeeds and attributes uploader A accurately.

### Scenario 7 — Retry, idempotency and conflict

**Actor:** Test Teacher A on Device A and Device B (same identity, fresh profiles).
**Steps:**

1. Device A goes offline and saves report fields based on timestamp T0. Device B (online) saves newer fields for the same learner, advancing server `updatedAt` to T1. Device A reconnects and drains the outbox.
2. Simulate a transient network failure during another field save; restore connectivity and let the outbox retry.
3. Replay/duplicate an operation with the same operation ID.
4. Verify one learner’s failed save does not block another learner’s save.
   **Expected:**

- Device A’s stale operation is rejected with `CONFLICT`; its local value remains intact and UI reports rejected/needs attention; it is not blindly retried; Device B’s newer server value is not silently overwritten. After manual reconciliation/retry with current base timestamp, the intended value saves and is audited once.
- Transient failure retries with exponential backoff and the same operation ID; once acknowledged, retry stops and no duplicate data/audit row is created.
- Duplicate operation acknowledgement returns the original response; sibling learners continue independently.

### Scenario 8 — OWOP Basic 1–9 exclusion and Nursery/KG configuration

**Actor:** Test Teacher A on isolated test backend.
**Steps:**

1. Create a `KG` class with OWOP opt-in enabled; add OWOP, English and Maths; complete synthetic marks for a learner. Verify progress/results include 3 subjects.
2. Reclassify the class as `Basic 5` (or create equivalent synthetic historical fixture in the isolated test backend) without rewriting stored subjects/marks. Verify current Marks Entry tabs, report sheet and overall results exclude OWOP while historical OWOP marks remain stored.
3. Attempt to add OWOP to a separate Basic 5 class; verify rejection.
4. Create Nursery/KG classes with OWOP opt-in off and on; verify OWOP is excluded when opt-in is off and included when on; creation policy matches the shared rule (Basic 1–9 blocked; Nursery/KG opt-in controls inclusion).
   **Expected:**

- Basic 1–9 current marks, current-curriculum subjects, overall results and report sheet hide/exclude OWOP; server rejects new Basic 1–9 OWOP creation/mark writes/import; historical marks are preserved and not deleted.
- Nursery/KG with opt-in on includes OWOP; with opt-in off excludes it from current inclusion/overall results; no silent historical deletion.

### Scenario 9 — Recovery after browser restart and cache loss

**Actor:** Test Teacher A on Device A and fresh Device B.
**Steps:** After issuing a report and having offline/pending report fields, clear the test browser profile’s site data/cache (test profile only, never owner data) or use a fresh Device B profile; sign in as Test Teacher A; pull class data; recover issued reports/PDF from Convex; restore a Recovery Export into the fresh profile and verify reporting data; check that signature/PDF bytes are not embedded in the export and that redacted snapshot placeholders are replaced only by verified cloud records.
**Expected:**

- Server-persisted report fields, issued metadata/snapshots and exact PDFs are recoverable on the fresh profile; checksum verification passes; local recovery is idempotent and does not overwrite newer/conflicting local records.
- Export manifest validates; no tokens/credentials, signature images or PDF bytes are embedded; signature versions are recovered via authorised cloud recovery; a redacted snapshot placeholder is replaced only by the verified authoritative cloud record; tampered exports/records are rejected.
- Pending unsynced local edits that were only on a cleared device cannot be claimed recovered unless previously synced/exported; no false success message. (Record any lost unsynced synthetic field as expected data-loss evidence, not a server defect.)

## 5. Synthetic OWOP migration verification (isolated only)

Do **not** run the migration against staging, production or any real record. The function is an internal Convex mutation and is not exposed through the frontend. For live verification, run it only on the new isolated synthetic deployment after D1 approval.

**Synthetic before/after procedure:**

1. In the isolated test backend create a `KG` class with `owopEnabled: true`, add OWOP, English and Maths, add one synthetic learner and complete marks for all components (5 OWOP component marks in the default scheme).
2. Confirm `classProgress`/`overallResults` include 3 subjects.
3. Reclassify the class to `Basic 5` without editing subjects or marks (or use an equivalent synthetic fixture created in the isolated backend).
4. Invoke `owop:normalizeBasicOwop` by the approved internal/admin test route **with no `dryRun` argument** and with `{ dryRun: true }`:
   - Expected: `dryRun: true`, `applicableOfferings` contains the OWOP offering with `includeInOverall: true` and `marksPreserved: 5`, `changes` contains `{ subjectName: 'OUR WORLD OUR PEOPLE (OWOP)', from: true, to: false }`, `applied: 0`; database subject flag remains `true`; no migration audit row is written.
5. Invoke with `{ dryRun: false }`:
   - Expected: `applied: 1`; subject `includeInOverall` becomes `false`; all 5 marks remain; one audit row `owop.migration.includeInOverall` with `changedFields: ['includeInOverall']` and details `{ from: true, to: false }`; overall results now exclude OWOP (2 subjects).
6. Invoke `{ dryRun: false }` again:
   - Expected: `changes: 0`, `applied: 0`, marks/audit unchanged (idempotent).
7. Verify Nursery/KG classes are not modified by the Basic 1–9 migration and remain controlled by their opt-in setting. Verify Basic 1–9 OWOP creation and mark writes are rejected while stored historical marks remain readable only as historical data.

**Local synthetic evidence already collected (no live backend):** `convex/owop.test.ts` passes all 3 tests; the before/after assertions above are covered, including default dry-run read-only, explicit apply, audit row, marks preservation, idempotent rerun and Nursery/KG opt-in.

## 6. Approval request

> Please review `docs/release/PHASE_B_GATE_EVIDENCE_REPORT.md` and this plan. I request explicit approval to (1) create and use a new isolated Convex test deployment and dedicated test Google identities, and (2) execute the nine synthetic live-integration scenarios and the synthetic OWOP migration live check against that isolated deployment only. No Phase A staging, production, real learner data, owner browser data or existing backend deployment will be touched. No commit, push, publication, merge or production deployment is requested by this approval. Separately, please record decisions D2–D6 (npm override acceptance, signature authorisation/school policy, server-side report recomputation decision, vault policy and penetration-test deferral) before any real school use.

## 7. Cleanup and rollback

- Test browser profiles and synthetic screenshots/exports are disposable; do not clear the owner’s real browser data.
- The isolated Convex test deployment contains synthetic data only; after the test the owner may instruct keeping it for retest or destroying it. Never copy its data to staging/production.
- If any live scenario fails, stop, preserve its synthetic evidence and open a finding; do not weaken validators, permissions or tests to make it pass.
- No staging reset, staging cleanup, production migration or real record modification is authorized or planned.
