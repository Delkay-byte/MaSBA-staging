# MaSBA

Teacher assessment and learner-position management for BloomCore Technologies.

MaSBA turns the repetitive part of terminal reporting into one workflow: import the existing Excel workbook, reconcile learner names, enter marks quickly, calculate continuous assessment, scaled examination marks, subject positions and overall class positions, review analytics, finalize results and export report-card-ready summaries.

> **Status:** fully implemented locally and verified with automated tests. Two owner actions remain before real classroom use: Google Cloud OAuth setup, and explicit approval to deploy to GitHub Pages. See [Release readiness](#release-readiness).

## What it does

- **Excel import with a real preview.** Reads `.xlsx`/`.xls` in the browser. Detects subject sheets, assessment components and maxima, duplicate worksheets, potential spelling discrepancies, duplicate learners and invalid marks. Nothing is committed until the teacher confirms.
- **Master learner records.** Permanent internal IDs, not names or row numbers. Similar names are never merged automatically.
- **Teacher subject scope.** Configure which subjects you handle. Single-subject teachers are not forced into unrelated subjects, and marks/analytics can be filtered to your subjects.
- **Configurable assessment schemes.** Components and maxima per subject. The supplied workbook scheme (CA 50 + scaled exam 50 = 100) is the default.
- **Fast marks grid.** Keyboard navigation, multi-cell paste, validation, missing-vs-zero distinction, live totals and positions, undo, debounced autosave.
- **Deterministic ranking.** Competition ranking (1, 2, 2, 4) for each subject and for the overall class average. Ties are never broken alphabetically. Overall averages normalize each subject to 100 and use equal weighting by default. An overall position needs at least two required subjects; one subject never produces one.
- **Honest incomplete results.** A blank mark is never zero. Provisional positions are labelled. Final positions are withheld until required results are complete.
- **Analytics from real data.** Class and subject performance, distribution, completion, top learners, support list, individual breakdown and historical comparison only when history exists. Pass rate appears only when a pass threshold is configured.
- **Finalization and reopen.** Finalized marks are locked. Reopening requires a reason and writes an audit entry.
- **Google Drive storage.** A private MaSBA data workbook in the teacher's own Drive, using only `drive.file`. In-memory tokens, revision conflict detection, pending-edit recovery, retry with backoff and visible save states.
- **Backups and exports.** Excel-friendly CSVs with formula-injection protection, plus a complete structured JSON backup with checksum, review-before-restore and a recovery snapshot.

## Stack

| Layer   | Technology                                                             |
| ------- | ---------------------------------------------------------------------- |
| UI      | React 19, TypeScript, Vite 6, custom CSS design system                 |
| Hosting | GitHub Pages (static, hash routing)                                    |
| Storage | Google Sheets in the teacher's Google Drive; IndexedDB on-device cache |
| Auth    | Google Identity Services token model, `drive.file` scope               |
| Excel   | SheetJS (`xlsx` 0.20.3, CDN release)                                   |
| Tests   | Vitest, Testing Library, Playwright, axe-core                          |

## Local development

```bash
npm install
npm run dev
```

The app runs in **local mode** (IndexedDB) until a Google client ID is configured. Local mode is for development and offline use; Google Drive is the production store.

```bash
cp .env.example .env.local
# set VITE_GOOGLE_CLIENT_ID to the Web OAuth client ID
```

No OAuth client secret is used or accepted. The client ID is public configuration.

## Commands

```bash
npm run dev             # Vite dev server
npm run build           # type-check + production build
npm run preview         # preview the production build
npm test                # Vitest unit/component tests
npm run test:coverage   # coverage report
npm run e2e             # Playwright journeys (desktop + mobile)
npm run lint            # ESLint
npm run typecheck       # TypeScript project build
npm run format:check    # Prettier check
npm run format          # Prettier write
```

Current verified results are recorded in [docs/TEST_STRATEGY.md](docs/TEST_STRATEGY.md).

## Configuration

| Variable                | Purpose                                                                    |
| ----------------------- | -------------------------------------------------------------------------- |
| `VITE_GOOGLE_CLIENT_ID` | Public Google Web OAuth client ID. Required for Google Drive.              |
| `VITE_BASE_PATH`        | Vite base path. Use `/<repository-name>/` for a GitHub Pages project site. |
| `VITE_SENTRY_DSN`       | Not used. Sentry is not enabled. Do not add without owner approval.        |

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Business rules](docs/BUSINESS_RULES.md)
- [Role and permission matrix](docs/ROLE_PERMISSION_MATRIX.md)
- [Integrations and operations](docs/INTEGRATIONS_AND_OPERATIONS.md)
- [Test strategy](docs/TEST_STRATEGY.md)
- [Security profile](docs/security/SECURITY_PROFILE.md)
- [Threat model](docs/security/THREAT_MODEL.md)
- [Security findings](docs/security/SECURITY_FINDINGS.md)
- [Data protection and retention](docs/security/DATA_PROTECTION.md)
- [Incident response](docs/operations/INCIDENT_RESPONSE.md)
- [Backup and recovery](docs/operations/BACKUP_RECOVERY.md)
- [GitHub Pages deployment](docs/deployment/GITHUB_PAGES_DEPLOYMENT.md)
- [Google Cloud setup](docs/setup/GOOGLE_CLOUD_SETUP.md)
- [Teacher guide](docs/user-guide/TEACHER_GUIDE.md)

## Release readiness

**VERIFIED:** calculation parity against the supplied workbook (294 learner-subject comparisons, 0 mismatches), 58 unit tests, 18 browser checks across desktop, tablet and mobile, accessibility scan on primary pages, production build, dependency audit.

**OWNER ACTION REQUIRED:**

1. Create the Google Cloud project, OAuth consent screen and Web client ID, and authorise the teacher's account. See `docs/setup/GOOGLE_CLOUD_SETUP.md`.
2. Confirm school approval for processing real learner information.
3. Approve the GitHub Pages deployment. Nothing is deployed automatically.

**BLOCKED until owner setup:** live Google Drive connection, OAuth end-to-end verification and the deployed-site smoke test.

**Not implemented by design:** a backend. See the architecture conflict record in `docs/ARCHITECTURE.md` and `docs/security/SECURITY_PROFILE.md`.

## Privacy

Student names and marks are confidential. This repository contains no real learner records. The supplied workbook is used only as a local calculation reference; its learners are never seeded into the application. Do not commit the workbook or screenshots of real data. The production data file lives in the teacher's private Google Drive and is never published by MaSBA.
