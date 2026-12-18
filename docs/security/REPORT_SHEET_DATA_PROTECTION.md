# Report sheet and SBA import data protection

Local implementation and test evidence only. No production access, deployment,
staging database change or data migration was performed.

## Data

Learner names, admission numbers, marks, report remarks, attendance, issued
report snapshots/PDFs and the Head Teacher signature are confidential
personal/educational data. SBA and roster workbooks are untrusted input and stay
in the browser: only parsed values are used, and workbook files are not uploaded.

## Controls

| Risk                              | Control                                                                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Unauthorised report writes        | Convex `assertClassPermission`; issuance, signature and report fields require `class_teacher`                      |
| Subject Teacher over-reach        | Authoritative `permissions.enterMarks` plus assigned-subject checks in UI and Convex; not `assignedToMe` alone     |
| Viewer writes                     | No mutation path; backend rejects; write controls are not rendered                                                 |
| Report role UI scope              | `src/domain/reportAccess.ts`: Class Teacher manages; Subject Teacher/viewer read-only when `view` is granted       |
| Signature spoofing                | PNG data URL, decoded image, size and dimension checks in UI and mutation; version history and audit record        |
| Local disclosure on a lost device | IndexedDB records are sealed with the existing AES-GCM vault key when unlocked; signature bytes redacted in export |
| Tampered issued report            | SHA-256 checksums for snapshot and PDF; immutable local and Convex records; no update/delete mutations             |
| Public PDF exposure               | No public URL; chunked artifacts retrieved only by an authenticated, class-scoped Convex query                     |
| Stale report-field overwrite      | Optimistic `baseUpdatedAt` check returns `CONFLICT`; durable outbox retains rejected operation state               |
| Import duplication on retry       | Deterministic operation IDs and server/client duplicate checks; report-field idempotency keyed by operation id     |
| Whole-workspace overwrite         | Import uses single-record operations, never a snapshot push                                                        |
| Cross-class learner match         | Matching limited to active class roster; supplied unmatched id/admission stops for manual resolution               |
| Unknown learner creation          | SBA importer never auto-creates canonical learners                                                                 |
| OWOP leakage / mutation on load   | Shared policy filters Basic 1-9; new writes blocked; migration is explicit, audited, idempotent and has a dry run  |
| Malicious workbook                | No macros, formulas or external links are evaluated; 20 MB and 5000-row limits                                     |
| Export credential leakage         | Recovery Export excludes tokens/credentials and raw signature/PDF bytes; reports warnings and recovery guidance    |

## Audit

Convex audit records cover report-field saves (including actor, time and changed
fields), signature upload/replacement, issuance/reissue with reason, SBA import
acknowledgement with actual uploader and preparer/on-behalf scope, and OWOP
normalization runs. The local workspace audit records confirmed imports with the
authenticated teacher as actor and the workbook as source.

## Verification evidence

- `convex/reports.test.ts`, `convex/owop.test.ts`: server-side role rejection,
  signature validation/history, frozen snapshots/reissue, PDF/checksum
  enforcement, authorised pagination, SBA permissions/attribution, admission
  uniqueness, Basic 1-9 OWOP guard and migration dry run/apply.
- `src/offline/reportOutbox.test.ts`,
  `src/offline/recoveryReporting.test.ts`,
  `src/reports/issuedRecovery.test.ts`: retry/duplicate/conflict safety,
  cross-device checksum verification, tamper rejection, idempotent restore and
  no credential/artifact leakage in exports.
- `src/app/access.test.ts`, `src/domain/reportAccess.test.ts`: authoritative
  mark and reporting role matrix.
- `tests/e2e/report-sheet-phase-b.spec.ts`: ten-subject print overflow,
  ambiguous learner manual resolution, OWOP UI exclusion, offline field
  restart, local signature and issuance/reissue flow.
- No test used real learner data or the Phase A staging database.

## Remaining risks

- Cloud-side PDF recovery and role checks have been verified only with
  synthetic `convex-test`/mocked-gateway fixtures until a separate backend
  deployment is approved; local E2E runs in local-only mode.
- Official report snapshots and PDFs are produced by the authorised Class
  Teacher's client. Convex verifies learner/term/template/badge/signature
  linkage, snapshot/PDF checksums, A4 PDF structure, active signature version
  and immutability, but it does not independently recompute marks, HTML or PDF
  content from authoritative database values. A compromised or buggy
  Class Teacher client could submit a self-consistent incorrect report; an
  owner decision is required if server-side rendering or recomputation is
  needed for official records.
- The signature is an image; the application records who uploaded it and when,
  not that the Head Teacher personally authorised it. School approval policy
  for signature use and delegation remains an owner decision.
- SQLite/IndexedDB local disk encryption depends on the OS/browser profile;
  application-level vault sealing applies only while the vault is unlocked.
- Browser print output for the interactive preview depends on the print engine;
  the issued artifact is the deterministic generated PDF. School printer checks
  remain advisable.
- No independent penetration test has been performed for this feature.
