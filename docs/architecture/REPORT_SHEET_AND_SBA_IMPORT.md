# Official report sheet, issuance and SBA workbook import

Implemented and tested locally for review. Not committed, deployed or published.

## Official report sheet

- Source of truth for the design: untouched `image/report card.jpeg` (904 × 1296)
  and `image/badge.jpeg` (1025 × 1025).
- Badge: `public/badge-transparent.png`, derived from `badge.jpeg` by removing only
  the exterior black background through a border flood fill. Internal details are
  untouched. The badge sits top-left of the school heading and is sized
  approximately 19.7 mm × 18.3 mm.
- Layout: `src/components/ReportSheet.tsx` renders an A4 portrait sheet
  (210 mm × 297 mm) in HTML/CSS. The source is a photograph, so the sheet is
  rebuilt as vector-quality text and borders rather than stretched. Long names,
  class headings and remarks wrap without horizontal clipping; long content
  grows the sheet onto additional A4 pages.
- Column order follows the original form: SUBJECTS, EXAMS SCORE (50%),
  CLASS & HOME WORK SCORE (50%), TOTAL SCORE (100%), GRADE, POSITION IN THE
  SUBJECT, REMARKS.
- Subject order follows the original form via `STANDARD_SUBJECTS` in
  `src/domain/reportSheet.ts`, with canonical aliases for imported names
  (for example MATHS, EWE, RME and OWOP).
- Class-level heading is `ClassGroup.level`, configurable per class and printed
  verbatim (UPPER PRIMARY, LOWER PRIMARY, KG, NURSERY).
- Term and academic year come from the class context. `NEXT TERM BEGINS` is
  entered by the Class Teacher (or later an academic calendar) and is stored per
  class and term. It is never invented.
- Number on Roll is the active learner count of the class.

## Calculations

`src/domain/reportSheet.ts` does not compute scores itself. It calls the existing
`computeSubjectResults` (weighted CA + scaled exam, completion, competition
ranking) and `rankScores` (1, 2, 2, 4). A blank mark stays blank. Incomplete
subjects get no total, position or remark.

Performance bands use the raw total without rounding:

| Score          | Remark                       |
| -------------- | ---------------------------- |
| 80 and above   | ADVANCE (A)                  |
| 75 to below 80 | PROFICIENT (P)               |
| 70 to below 75 | APPROACHING PROFICIENCY (AP) |
| 65 to below 70 | DEVELOPING (D)               |
| below 65       | BEGINNING (B)                |

The report template requires the verified 50/50 scheme (Class and Homework 50,
examination raw 100 scaled to 50). Any other scheme is reported as a template
error and the report cannot be issued.

## OWOP policy

The policy is shared between frontend and Convex (`src/domain/owop.ts` and
`convex/lib/owop.ts`):

- Basic 1 to Basic 9: OWOP is excluded everywhere from current assessment: it is
  not offered, filtered out of report subjects, excluded from totals, averages,
  positions, completion and subject counts, and `includeInOverall` is forced to
  `false`. New writes or imports for OWOP in Basic 1-9 are rejected. Existing
  historical marks and records are preserved, and nothing is normalized during
  React rendering, workspace loading or routine page loads.
- Nursery and KG: the Class Teacher can enable OWOP per class (`owopEnabled`).
  When disabled it is excluded everywhere, not only hidden.
- `convex/owop.ts` provides an audited, idempotent `normalizeBasicOwop` internal
  mutation with a `dryRun` preview listing examined subjects, applicable
  offerings and proposed `includeInOverall` changes without touching marks.
  It has only been exercised in synthetic Convex tests, never against Phase A
  staging data.

## Manual report fields and durable outbox

`ATTENDANCE`, `OUT OF`, `ATTITUDE/CONDUCT`, `INTEREST`, `CLASS TEACHER'S REMARKS`
and `PROMOTED TO` are saved while typing to IndexedDB (`masba-reports` database in
`src/offline/reportDb.ts`, sealed with the existing vault key when the vault is
unlocked). Raw typed strings are preserved exactly.

Changes enter a durable outbox (`src/offline/reportOutbox.ts`) with a stable
operation id, per-learner monotonic timestamp and `baseUpdatedAt`. The visible
states are `local`, `waiting`, `syncing`, `synced`, `rejected` and
`permission-required`. Operations survive offline work, reload, PWA restart,
reconnect and retry without duplicating effects. The Convex mutation
`reports:saveReportFields` is idempotent by operation id, requires the Class
Teacher role, writes an audit record naming actor, time and changed fields, and
rejects a stale `baseUpdatedAt` with a conflict instead of overwriting newer
cloud values. The outbox drains when connectivity, visibility or the app allows.

## Head Teacher signature

- PNG only, validated by declared type, decoding, dimensions and size
  (≤ 512 KB) in the browser and in the mutation.
- Stored in IndexedDB and in `headSignatures` on Convex with uploader, timestamp,
  version, active flag and replacement reason. Exactly one version is active.
- A version history is kept; new reports use the active version. Issued reports
  retain the version they were issued with and are never rewritten when the
  signature changes.
- No signature means a visible warning and issuance is blocked. Nothing is
  fabricated.

## Draft preview, deterministic PDF and issuance

States are Draft Preview, Ready to Issue (all validations pass) and Officially
Issued.

- `src/reports/pdf.ts` is a deterministic A4 PDF generator using standard PDF
  fonts and raw RGB images, with pagination and page-break handling for long
  tables, manual fields and rubric text. It does not replace the original
  rendered HTML preview.
- Issuance stores an immutable snapshot (identity, class context, term and year,
  subject scores, totals, positions, remarks, manual fields, template version,
  badge version, signature version, issue date and issuing teacher) with a
  SHA-256 checksum, and the exact generated PDF bytes (base64) with their own
  SHA-256 checksum.
- `convex/reports.ts` requires a valid A4 PDF and matching checksum before
  inserting, stores the PDF in protected chunked artifact records
  (`issuedReportArtifacts`), and exposes no update or delete mutation for issued
  reports or artifacts. There is no public URL; retrieval is an authenticated
  Convex query that checks the caller's class role. Cross-device restoration
  (`src/reports/issuedRecovery.ts`) paginates the authorised queries, verifies
  snapshot and PDF checksums, keeps all versions and refuses tampered or
  missing-checksum artifacts.
- A correction requires a reason and creates a new version with
  `previousReportId`; the original snapshot and artifact remain intact.
- Issuance and reissue are Class Teacher only, enforced server-side.

## Admission / roll number and roster workflow

`Learner.admissionNumber` is an optional, editable, canonical unique identifier
(indexed in Convex and searchable in the roster). It is backwards compatible and
never derived from roster position or used as a roster index.

The dedicated roster import workflow (`src/import/rosterWorkbook.ts`,
`RosterImportPage`) is separate from SBA marks import and previews duplicates and
conflicts before writing.

SBA matching priority (`src/import/sbaWorkbook.ts`) is: stable MaSBA id, then
admission/roll number, then exact normalised full name, otherwise manual
resolution. When an id or admission/roll number is supplied but does not match,
the row stops for manual confirmation instead of silently falling back to a name
or roster position. Unknown canonical learners are never auto-created.

## SBA workbook import

`src/import/sbaWorkbook.ts` parses worksheets locally with SheetJS (no macros,
formulas or external links), suggests a column mapping and flags ambiguous,
duplicate or unmatched rows. Nothing is written until preview is confirmed.
The preview shows target class, term/year, subject, matches, duplicates, missing
and invalid values, more than two decimals, values above component maximum, and
existing versus new marks with old/new values. Blank and zero remain different.

On confirmation, the client commits locally and enqueues single-record
collaboration operations with deterministic operation ids
(`sba:class:subject:learner:component:value`), so retries are duplicates rather
than second writes. The page reports a staged success state only after the
backend `recordSbaImport` acknowledgement; local-only mode labels the save as on
this device only. Valid and invalid rows are preserved independently. Audit
records name the authenticated uploader actor, original preparer/on-behalf scope
when supplied, time, source workbook and summary; the authenticated actor is
never falsified.

Permissions are authoritative: `permissions.enterMarks` (not `assignedToMe`
alone) is required for Subject Teacher entry. Class Teachers may enter/import
marks and manage reports for every subject; Subject Teachers may enter marks only
for assigned subjects when permitted and otherwise view/print permitted reports
read-only; viewers are read-only. Convex enforces these checks and reports role
rejection tests cover Subject Teacher and viewer attempts.

## Recovery export

Recovery Export format v2 (`src/domain/recoveryExport.ts`,
`src/offline/recoveryRestore.ts`) includes report fields, unfinished drafts,
signature version metadata (image bytes redacted), issued snapshots and metadata,
pending report-field operations and reissue history. It explains that protected
PDF artifacts are retrieved through authorised cloud recovery; PDF bytes and
authentication credentials are not exported. Restore is idempotent, skips newer
local records, refuses conflicting immutable issued reports and preserves pending
outbox work.

## Tests

- `src/domain/reportSheet.test.ts`, `convex/reports.test.ts`,
  `convex/owop.test.ts`, `src/reports/pdf.test.ts`: rubric bands, report rules,
  PDF determinism/pagination/header order, signature validation and history,
  frozen snapshots, reissue immutability, PDF/checksum validation, paginated
  authorised retrieval, role rejection, SBA permission/audit attribution,
  admission uniqueness and Basic 1-9 OWOP enforcement/migration preview.
- `src/offline/reportOutbox.test.ts`, `reportDb.test.ts`,
  `src/reports/issuedRecovery.test.ts`, `src/offline/recoveryReporting.test.ts`:
  offline retry, duplicate idempotency, stale conflict, independent learners,
  cross-device restoration, tamper detection, history preservation and recovery
  export/restore safety.
- `src/import/sbaWorkbook.test.ts`, `rosterWorkbook.test.ts`,
  `src/app/access.test.ts`, `src/domain/reportAccess.test.ts`: matching
  priority, ambiguity/manual resolution, no auto-create, roster conflicts,
  authoritative permissions and report capability matrix.
- `tests/e2e/report-sheet.spec.ts` and
  `tests/e2e/report-sheet-phase-b.spec.ts`: A4 official preview/print, ten-subject
  overflow with long names/remarks, ambiguous SBA manual resolution, Basic 1-9
  OWOP UI exclusion, offline report-field survival across reload, signature
  upload, local issuance/reopen/reissue for exact PDFs, SBA preview/import and
  responsive widths.

## Known limitations

- Local browser E2E runs without a Convex deployment (`VITE_CONVEX_URL`
  unset), so issuer/role scenarios are exercised in local-only mode; cloud role
  rejection, pagination, tamper checks and cross-device restoration are covered
  by `convex-test` and mocked-gateway integration tests, not against a shared
  deployment.
- Cloud restoration of issued PDFs and outbox draining require the feature to
  be separately approved and deployed to a backend; nothing was deployed as part
  of this work.
- Positions are provisional until the subject is finalized.
- Browser print output still depends on the print engine for the HTML
  interactive preview; the issued artifact is the deterministic generated PDF.
- The signature is an image; the system records uploader, version and time, not
  independent proof that the Head Teacher personally approved it.
- No independent penetration test has been performed for this feature.
