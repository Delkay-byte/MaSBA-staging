# MaSBA Architecture

**Status:** implemented locally; not deployed. Google Drive path is implemented but not verified against a live Google Cloud project. See [Security profile](security/SECURITY_PROFILE.md).

## 1. Context

MaSBA is a static single-page application. There is no application backend. The browser is the only runtime. Persistent records live in a private Google Sheets workbook inside the teacher's own Google Drive. A device-local IndexedDB copy provides offline work and crash recovery.

```mermaid
flowchart LR
  T[Teacher] -->|uses| B[Browser: MaSBA SPA]
  B -->|OAuth token request| GIS[Google Identity Services]
  B -->|REST + bearer token| D[Google Drive API]
  B -->|REST + bearer token| S[Google Sheets API]
  D --> F[(Private MaSBA Data spreadsheet<br/>in teacher's Drive)]
  S --> F
  B <-->|workspace, pending edits,<br/>recovery copy| I[(IndexedDB on device)]
  B -->|reads only| X[Local .xlsx workbook]
  H[GitHub Pages] -->|serves static assets| B
```

## 2. Containers and components

| Container                | Responsibility                                                            | Trust                                                            |
| ------------------------ | ------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| GitHub Pages             | Serves HTML, CSS, JS, icons. No server logic.                             | Semi-trusted hosting; content integrity via repository controls. |
| MaSBA SPA                | UI, validation, import, calculation, ranking, export, sync orchestration. | Runs in the teacher's browser; fully inspectable.                |
| Google Identity Services | Issues short-lived OAuth access tokens.                                   | Google-controlled; token is a bearer credential.                 |
| Google Drive API         | Finds or creates the MaSBA data file.                                     | Google-controlled; scoped to `drive.file`.                       |
| Google Sheets API        | Reads and writes the data workbook tabs.                                  | Google-controlled; same file scope.                              |
| IndexedDB                | Workspace cache, pending unsaved edits, pre-restore recovery copy.        | Device-local; readable by anyone with browser profile access.    |
| Imported workbook        | Teacher-supplied `.xlsx`/`.xls` bytes.                                    | Untrusted input; parsed in-browser by SheetJS.                   |

Source layout:

```
src/
  app/        Shell, navigation, context, welcome, selectors, toasts
  components/ Design-system primitives, charts, sync badge, logo
  data/       Workspace store, sync queue, IndexedDB repository, actions
  data/google Auth, REST client, spreadsheet serialization, Sheets repository
  domain/     Types, assessment engine, ranking, validation, CSV, backup
  import/     SheetJS workbook analysis, reconciliation and commit
  lib/        Formatting and export helpers
  pages/      Overview, Classes, Learners, Marks, Results, Analytics, Archives, Settings, Import
  styles/     Design tokens and component CSS
tests/e2e/    Playwright journeys and synthetic workbook fixture
```

## 3. Data flow

### 3.1 Workbook import

1. Teacher chooses a local workbook in the Import page.
2. The file is read as bytes. A 20 MB limit and a 5,000-row-per-sheet limit apply.
3. SheetJS parses the workbook **in the browser**. It is never uploaded.
4. Each sheet with a `Student Name` header is analysed: component headers and maxima, exam column, learner rows, invalid values, duplicate fingerprints and roster differences.
5. The teacher reviews. Duplicate sheets require an explicit decision. Possible spelling matches require an explicit decision. Invalid marks must be corrected.
6. Only on confirmation is a new class/term structure, subjects, schemes, learners and marks committed to the workspace.
7. The original file is never modified.

### 3.2 Live calculation

All totals and positions are recomputed from the workspace in the browser.

- Subject result: CA components summed (partial sums preserved, as in the workbook), raw exam scaled, total, percentage, completion flag, provisional rank and final rank when the subject is fully complete.
- Overall result: each required subject percentage, equal-weighted average by default, completion flag, provisional rank and final rank when every active learner is complete. At least two required subjects are needed before any overall average or position is produced.

### 3.3 Persistence and sync

```mermaid
sequenceDiagram
  participant UI
  participant Store
  participant Cache as IndexedDB
  participant Repo as GoogleSheetsRepository
  participant Sheets
  UI->>Store: update(workspace)
  Store->>Cache: cache pending snapshot
  Store-->>UI: status pending
  Note over Store: debounce 700 ms
  Store->>Repo: save(workspace, baseRevision)
  Repo->>Sheets: read _meta revision
  alt revision matches
    Repo->>Sheets: write data tabs
    Repo->>Sheets: write _meta revision last
    Repo-->>Store: new revision + timestamp
    Store->>Cache: clear pending
    Store-->>UI: status saved
  else revision differs
    Repo-->>Store: ConflictError
    Store-->>UI: status conflict (choose stored or local copy)
  else network / 5xx / 429
    Repo-->>Store: retryable error
    Store->>Store: exponential backoff (1s → 60s)
    Store-->>UI: status offline, retrying
  else token expired
    Repo-->>Store: AuthExpiredError
    Store-->>UI: status auth-required
  end
```

The `_meta` tab is written last. An interrupted save therefore never looks complete. The pending snapshot is kept until storage confirms the write.

## 4. Data model

The `Workspace` aggregate is a schema-versioned document with:

- academic years, terms, classes;
- learners with permanent IDs and a normalized name used only for matching suggestions;
- subjects and assessment schemes (components, maxima, exam scale); each subject records whether this teacher handles it, whether it counts towards overall positions, and an optional source label;
- marks keyed by `subject::learner::component`, with `null` distinct from `0`;
- finalizations (subject or overall), audits and settings.

In Google Drive it is stored across tabs: `_meta`, `academic_years`, `terms`, `classes`, `learners`, `subjects`, `schemes`, `marks`, `finalizations`, `audit`, `settings`. Row numbers are never identifiers. See `src/data/google/serialize.ts`.

### 4.1 Teacher scope and combined subject results

`Subject.assignedToMe` separates "subjects I handle" from "subjects required for the overall position". `Subject.includeInOverall` controls the latter. Legacy subjects with no scope field are treated as the teacher's own.

- Marks tabs and the analytics subject filter default to the teacher's subjects, with an **All subjects** switch.
- Overall positions always consider every required subject, not just the teacher's.
- One subject produces no overall average or position. The computation returns a blocking reason (`fewer-than-two-subjects`, `incomplete-results`, `no-subjects`, `no-learners`) that the UI states plainly.
- Combining results from different teachers is supported at the data level by per-subject rows keyed by the same learner ID, plus an optional `teacherLabel`. **Sharing is not implemented.** Several teachers cannot safely share or edit one workspace without an explicit authentication, authorisation and conflict design; MaSBA does not pretend otherwise.

## 5. Calculation authority and the backend conflict

BC-SEC-STD-001 requires business-critical calculations to be validated by a trusted server-side authority. The product owner's hosting constraint excludes a custom backend and limits hosting to GitHub Pages with Google Drive storage.

**Recorded conflict:** the browser is not a trusted authority, and Google Sheets is not an application backend with server-side authorisation for MaSBA's business rules. A determined user can alter browser code or the Drive file because they own both.

**Implemented approach within the constraint:**

- The calculation engine is deterministic and independently unit-tested, including against the supplied workbook.
- Persisted totals can be compared with independently computed totals (`totalsAgree`).
- Finalization is blocked while required results are incomplete.
- Sheets writes use an optimistic revision check in `_meta`, so a stale session cannot silently overwrite a newer one.
- The data file is private and app-scoped, not public.

**What this protects:** accidental arithmetic errors, stale overwrites, incomplete publication, naive tampering by another browser tab, and silent data loss.

**What it does not protect:** a malicious owner of the Google account or browser, deliberate alteration of local code or the Drive workbook, and any server-enforced separation between users. There is one human user.

**Owner decision required:** accept this residual risk for a single-teacher tool, or approve a backend that would change the hosting constraint. MaSBA does not pretend the browser is backend-secure.

## 6. Routing and GitHub Pages base path

- HashRouter is used (`/#/marks`). GitHub Pages has no SPA rewrite, so hash routing guarantees direct refresh and deep links work without a 404 fallback.
- Vite `base` comes from `VITE_BASE_PATH`. CI sets it to `/<repository-name>/` for a project site.
- Public assets use `%BASE_URL%`.
- `.nojekyll` is in `public/`.
- The production build injects a restrictive CSP meta tag. GitHub Pages cannot set response headers, so a clickjacking frame-buster runs from `public/security/frame-buster.js`.

## 7. Deployment

| State       | Fact                                                                                                      |
| ----------- | --------------------------------------------------------------------------------------------------------- |
| Proposed    | GitHub Actions builds and deploys `dist/` to GitHub Pages after manual dispatch and environment approval. |
| Implemented | `.github/workflows/ci.yml`, `.github/workflows/pages.yml`, Vite base-path support, CSP injection.         |
| Deployed    | Nothing. No deployment has been performed.                                                                |

## 8. Known limitations

- Google Drive integration cannot be verified without the owner's Google Cloud OAuth client and account.
- No backend means no server-side rate limiting, tenant isolation or authoritative calculation. This is an accepted architectural constraint pending owner decision.
- IndexedDB cache contains learner data on the device until sign-out or browser cleanup.
- Parsing a malicious workbook can block the browser tab (SheetJS runs on the main thread). File-size and row caps reduce, but do not remove, this risk.
- Hash routing gives less clean URLs than history routing. This is a deliberate reliability trade-off for GitHub Pages.
