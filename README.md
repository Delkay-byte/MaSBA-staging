# MaSBA

Teacher assessment and learner-position management for BloomCore Technologies.

MaSBA turns the repetitive part of terminal reporting into one workflow: import the existing Excel workbook, reconcile learner names, enter marks quickly, calculate continuous assessment, scaled examination marks, subject positions and overall class positions, review analytics, finalize results and export report-card-ready summaries.

> **Status:** Phase 2 implemented and tested locally. Not deployed. Not yet verified against a live Convex deployment or a live Google OAuth project. See [Release readiness](#release-readiness).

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
- **Convex cloud backend.** Authoritative schema, Google OIDC identity, class membership, subject-level teaching assignments, server-side mark validation and result calculation, finalization, audit records and idempotent sync.
- **Offline-first PWA.** Installable app shell, service worker asset cache, IndexedDB workspace and outbox, conflict detection, manual and automatic sync, update prompt.
- **Google Drive backup.** Optional JSON backup and restore through the Drive API with `drive.file`. Google Sheets is no longer a database.
- **Advanced academic intelligence.** Gender analysis with sample sizes, learner profiles, strengths/support needs, subject analysis, trends, at-risk indicators with evidence and an intervention register.
- **Backups and exports.** Excel-friendly CSVs with formula-injection protection, plus a complete structured JSON backup with checksum, review-before-restore and a recovery snapshot.

## Stack

| Layer     | Technology                                                                       |
| --------- | -------------------------------------------------------------------------------- |
| UI        | React 19, TypeScript, Vite 6, custom CSS design system                           |
| Hosting   | GitHub Pages (static, hash routing)                                              |
| Authority | Convex backend and database                                                      |
| Local     | IndexedDB workspace, outbox and recovery copy                                    |
| Offline   | PWA service worker (`vite-plugin-pwa`, injectManifest)                           |
| Backup    | Google Drive JSON files (optional)                                               |
| Auth      | Google OpenID Connect ID token verified by Convex; Drive access token for backup |
| Excel     | SheetJS (`xlsx` 0.20.3, CDN release)                                             |
| Tests     | Vitest, `convex-test`, Testing Library, Playwright, axe-core                     |

## Local development

```bash
npm install
npm run dev
```

The app runs **offline-first in local mode** (IndexedDB) until `VITE_CONVEX_URL` and Google sign-in are configured. Convex is the production authority; Google Drive is an optional backup destination.

```bash
cp .env.example .env.local
# set VITE_CONVEX_URL and VITE_GOOGLE_CLIENT_ID
```

No OAuth client secret is used or accepted. The client ID and Convex deployment URL are public configuration.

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

| Variable                | Purpose                                                                        |
| ----------------------- | ------------------------------------------------------------------------------ |
| `VITE_GOOGLE_CLIENT_ID` | Public Google Web OAuth client ID. Needed for Google sign-in and Drive backup. |
| `VITE_CONVEX_URL`       | Convex deployment URL. Needed for cloud sync.                                  |
| `VITE_BASE_PATH`        | Vite base path. Use `/<repository-name>/` for a GitHub Pages project site.     |
| `VITE_SENTRY_DSN`       | Not used. Sentry is not enabled. Do not add without owner approval.            |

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
- [Convex setup](docs/setup/CONVEX_SETUP.md)
- [Convex cost model](docs/CONVEX_COST_MODEL.md)
- [Google Cloud setup](docs/setup/GOOGLE_CLOUD_SETUP.md)
- [Offline and synchronisation](docs/operations/OFFLINE_AND_SYNC.md)
- [PWA and offline shell](docs/operations/PWA.md)
- [Teacher guide](docs/user-guide/TEACHER_GUIDE.md)

## Release readiness

**VERIFIED:** workbook parity (294 learner-subject comparisons, 0 mismatches), 84 unit tests including Convex backend tests, 24 browser checks across desktop, tablet and mobile, axe accessibility scan, offline PWA restart, device lock, production build, dependency audit (0 vulnerabilities) and Semgrep SAST (0 findings).

**OWNER ACTION REQUIRED:**

1. Create the Convex project and deploy the backend. Set `GOOGLE_CLIENT_ID` on the deployment. See `docs/setup/CONVEX_SETUP.md`.
2. Create the Google Cloud Web OAuth client for sign-in and Drive backup. See `docs/setup/GOOGLE_CLOUD_SETUP.md`.
3. Confirm school approval for processing real learner information.
4. Approve the GitHub Pages deployment. Nothing is deployed automatically.
5. Decide whether Sentry and a paid Convex plan are needed.

**BLOCKED until owner setup:** live Convex authentication and sync, live Google Drive backup, deployed-site smoke test, DAST and penetration testing (no staging target), k6 load test (no deployed target) and the real-device matrix.

**Not implemented by design:** simultaneous multi-teacher editing. The schema models memberships, invitations and subject assignments, but shared editing needs an explicit authorisation and concurrency design.

## Privacy

Student names and marks are confidential. This repository contains no real learner records. The supplied workbook is used only as a local calculation reference; its learners are never seeded into the application. Do not commit the workbook or screenshots of real data. Production records live in the teacher's Convex deployment and optional private Google Drive backups, and are never published by MaSBA.

## Phase 3 status

Development Convex deployed and enforcing authentication. Backend collaboration, encrypted local storage, raw mark-draft recovery and Sentry browser code implemented. Google consent, live Sentry DSN, authenticated DAST, independent penetration test and physical-device/print QA remain gated. See `docs/RELEASE_READINESS.md`.
