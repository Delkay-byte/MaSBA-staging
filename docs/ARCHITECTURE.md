# MaSBA Architecture

**Status:** Phase 2 implemented locally. Convex backend code and offline client are tested with mocks; no Convex deployment, Google OAuth project or GitHub Pages deployment exists yet.

## 1. Context

MaSBA is a static, installable React application. GitHub Pages serves the frontend. Convex is the authoritative backend and database. The browser keeps an IndexedDB workspace and outbox so the teacher can keep working offline. Google Drive is an optional backup destination.

```mermaid
flowchart LR
  T[Teacher] --> B[Browser: MaSBA PWA]
  H[GitHub Pages static frontend] --> B
  B -->|Google ID token| G[Google Identity Services]
  B -->|authenticated functions| C[Convex backend]
  C --> DB[(Convex database)]
  B <-->|workspace, outbox, conflicts| I[(IndexedDB)]
  B -->|optional JSON backup| D[Google Drive]
  SW[Service worker asset cache] --> B
```

## 2. Components

| Component                | Responsibility                                                                                                                         | Trust                                                      |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| GitHub Pages             | Static HTML, JS, CSS, icons, service worker. No server logic.                                                                          | Semi-trusted hosting; integrity from repository controls.  |
| React PWA                | UI, spreadsheet import, provisional calculations, outbox, conflict workflow, exports.                                                  | Runs on the teacher's device; fully inspectable.           |
| Service worker           | Precaches static assets, prompts for updates, relays Background Sync nudges.                                                           | Cannot hold auth tokens. Never caches learner data.        |
| IndexedDB                | Workspace cache, pending snapshot, outbox, conflicts, raw mark drafts, device-lock verifier and recovery vault.                        | Device-local; sensitive records AES-GCM encrypted at rest. |
| Convex backend           | Authoritative schema, identity mapping, authorisation, mark validation, calculations, rankings, finalization, audit, sync idempotency. | Trusted server side, managed by Convex.                    |
| Google Identity Services | Issues a Google ID token for Convex and a short-lived Drive access token for backup.                                                   | Google-controlled; tokens are bearer credentials.          |
| Google Drive             | Optional JSON backup files.                                                                                                            | Google-controlled private storage.                         |

Source layout:

```
convex/       schema, auth config, functions, server-side libs, backend tests
src/
  app/        shell, lock, welcome, toasts, context
  cloud/      Convex gateway, Google identity, Drive backup
  components/ design system, charts, sync badge
  data/       workspace store, local repository, actions
  domain/     assessment, ranking, advanced analytics, validation, CSV, backup
  import/     workbook parsing and reconciliation
  offline/    IndexedDB, outbox, sync engine, lock verifier
  pages/      Overview, Classes, Learners, Marks, Results, Analytics, Intelligence,
              Interventions, Archives, Settings, Import
  styles/     design tokens and responsive CSS
tests/e2e/    Playwright journeys and synthetic fixtures
```

## 3. Authority model

- Convex is authoritative for persisted records, identity, permissions, mark validation, subject and overall results, rankings, finalization and audit.
- The frontend may compute provisional results for responsiveness. It must label them provisional.
- `convex/lib/assessment.ts` recomputes and persists subject and overall results after mark or structure changes.
- Finalization mutations recompute and refuse incomplete results.
- A single required subject never produces an overall average or position. At least two required subjects are needed.

## 4. Identity and authorisation

- Google ID tokens are verified by Convex using OIDC discovery for `https://accounts.google.com` and an audience equal to the Web OAuth client ID.
- The Drive access token is separate and is never accepted as identity.
- `users` maps `tokenIdentifier` to one user. `teacherProfiles` and `teacherSettings` are per user.
- `classMemberships` grant class-level permissions: view, enterMarks, edit, finalize. The owner has all.
- `teachingAssignments` grant subject-level scope. A teacher without an assignment cannot enter that subject's marks.
- `invitations` require an explicit invite by the owner and acceptance by the invited user. A class ID alone grants nothing.
- Every function derives the caller from `ctx.auth`, never from an argument.
- Missing membership and a missing class return the same not-found error to prevent ID probing.

## 5. Data model

Main Convex tables:

- identity and configuration: `users`, `teacherProfiles`, `teacherSettings`;
- academic structure: `academicYears`, `terms`, `classes`;
- access: `classMemberships`, `invitations`, `teachingAssignments`;
- learners and subjects: `learners`, `subjects`, `assessmentSchemes`, `assessmentComponents`;
- marks and results: `marks`, `subjectResults`, `overallResults`, `finalizations`;
- support and history: `interventions`, `observations`, `riskAcknowledgements`, `performanceSnapshots`;
- operations: `auditRecords`, `syncOperations`, `syncMetadata`, `backupRecords`.

Stable identity:

- Convex document IDs are the server identity.
- Every syncable record also has a `clientId`, so offline-created records keep one identity across retries.
- `learners.masterId` links the same person across classes and terms.
- Names are never identity. Similar names are reconciled explicitly.

## 6. Offline-first flow

1. The teacher edits locally. The workspace is saved in IndexedDB.
2. `SyncEngine.enqueueWorkspace` diffs the previous and next workspace and stores an outbox operation with a stable operation ID and base revision.
3. When online, the Convex gateway pushes the workspace snapshot for the owning teacher.
4. Shared classes use `convex/collab.ts` single-record operations instead of snapshot replacement. Each operation is re-authorised, idempotent by operation ID and checked against the value the caller last saw.
5. `sync.pushWorkspace` checks the operation ID for a replay, checks the base revision, parses and validates the payload, applies it to normalized tables, recomputes results and advances the revision.
6. On success the outbox entry is deleted. On conflict the teacher must choose. On transient failure the operation stays queued with backoff.
7. A pull projects normalized tables back into the workspace shape and writes it to local storage.

See `docs/operations/OFFLINE_AND_SYNC.md` for the full contract.

## 7. PWA

- `vite-plugin-pwa` injectManifest with a custom `src/sw.ts`.
- Workbox precaches static assets. No learner data is cached by the service worker.
- Prompt-based updates. The user chooses when to reload.
- Background Sync only notifies open clients, because tokens stay in memory.
- Manifest icons: 192, 512, maskable 512 and SVG.

## 8. Routing and GitHub Pages

- HashRouter (`/#/marks`) avoids SPA 404s on GitHub Pages.
- Vite base is `VITE_BASE_PATH` (`/<repository>/` in CI).
- Public assets use `%BASE_URL%`.
- `.nojekyll` is included.
- The production build injects a restrictive CSP meta tag. GitHub Pages cannot set response headers, so an external frame-buster script covers clickjacking.

## 9. Deployment

| State       | Fact                                                                        |
| ----------- | --------------------------------------------------------------------------- |
| Proposed    | GitHub Pages frontend, Convex cloud backend, manual approval for deployment |
| Implemented | CI and manual Pages workflow, Convex functions, PWA build                   |
| Deployed    | Nothing. No Convex production deployment, no Pages deployment.              |
| Billing     | Not activated.                                                              |

## 10. Known limitations

- Live Convex authentication and sync are unverified until the owner deploys.
- Shared editing is implemented in the backend through incremental operations. The frontend still synchronises the owner's workspace as a snapshot; the incremental collaboration UI wiring remains outstanding.
- IndexedDB is encrypted at rest with AES-GCM-256 when the data vault is enabled. The workspace, pending snapshot, recovery copy, outbox payloads, conflicts and raw drafts are sealed with a key wrapped by the recovery passphrase (PBKDF2-SHA-256, 310,000 iterations). The PIN lock is separate and stores only a one-way verifier; it does not encrypt data. Data is readable while the app is unlocked.
- Workbook parsing runs on the main thread, bounded by file and row limits.
- No DAST, independent penetration test or physical-device matrix has been completed.
- Sentry browser SDK is implemented but disabled until a DSN is supplied. Prometheus/Grafana are not applicable to a managed backend we do not operate; Convex logs and dashboard are the substitute.

## Shared-record protection (Phase 5)

The owner snapshot path remains for structural changes only. During apply, subjects taught by another teacher are preserved together with their assessment schemes, components and marks. A snapshot can no longer delete a shared subject's scheme indirectly. Ordinary marks and learner edits use `convex/collab.ts` single-record operations.

Neon is not part of the architecture. The existing `NEON_API_KEY` in the local environment file is unused, Git-ignored and never sent to the browser or Convex.
