# Offline and Synchronisation

## 1. Design

- **Local first:** the existing workspace is stored in IndexedDB through `LocalRepository`.
- **Outbox:** `src/offline/offlineDb.ts` stores every local change as an operation with a stable `operationId`, `baseRevision`, workspace snapshot and a tracked change list.
- **Authority:** Convex validates and recomputes results. The browser never declares a cloud save before Convex acknowledges it.
- **Transport:** `src/cloud/convexGateway.ts` calls `sync:pushWorkspace` and `sync:pullWorkspace`.
- **Idempotency:** the backend stores `operationId` per user and returns the original acknowledgement on replay. A duplicate never applies twice.
- **Revision check:** a push must match the server revision. A mismatch becomes a visible conflict, not last-write-wins.
- **Projection:** a pull replaces the local workspace with the server projection and preserves the active year, term and class where possible.

## 2. Local storage

| Store                         | Contents                                               |
| ----------------------------- | ------------------------------------------------------ |
| `masba` / `kv`                | Workspace, pending snapshot, pre-restore recovery copy |
| `masba-offline` / `outbox`    | Queued operations and their status                     |
| `masba-offline` / `meta`      | Client ID and last known server revision               |
| `masba-offline` / `conflicts` | Conflicting operations awaiting a decision             |
| `masba-offline` / `security`  | Salted PBKDF2 verifier for the device lock             |

**Never stored:** Google access tokens, Google ID tokens, client secrets or deployment keys.

## 3. Sync lifecycle

1. A local mutation updates the workspace and is saved locally.
2. The change listener calls `SyncEngine.enqueueWorkspace`.
3. A debounced push sends the snapshot when online.
4. On success, the operation is deleted and the server revision is stored.
5. On a transient failure, the operation stays queued with exponential backoff.
6. On expiry, the status becomes `auth-required`. Sign in again.
7. On a revision conflict, the operation becomes `conflict`. The teacher chooses **Keep my copy** or **Use cloud copy**.
8. On startup, pending operations sync automatically. **Sync now** and **Retry failed** are always available.

Background Sync is registered where supported. It only wakes open clients, because tokens are intentionally not stored for a service worker to use. Startup and manual sync remain the primary mechanisms.

## 4. What works offline

After the app and class data have loaded once:

| Capability                                                     | Status                                                         |
| -------------------------------------------------------------- | -------------------------------------------------------------- |
| Open the app shell                                             | **VERIFIED** in Playwright with the network offline            |
| Open an existing class                                         | **VERIFIED**                                                   |
| View learners                                                  | **VERIFIED**                                                   |
| Add or edit learners                                           | **IMPLEMENTED** locally; not separately browser-tested offline |
| Add/configure subjects                                         | **IMPLEMENTED** locally                                        |
| Enter, correct and paste marks                                 | **VERIFIED** offline for entry; paste covered online           |
| Validate marks                                                 | **VERIFIED**                                                   |
| Calculate CA, exam and totals                                  | **VERIFIED**                                                   |
| Provisional subject positions                                  | **VERIFIED**                                                   |
| Provisional overall positions when at least two subjects exist | **VERIFIED** by unit tests                                     |
| Learner strengths and weaknesses                               | **VERIFIED** by domain tests                                   |
| Cached analytics                                               | **IMPLEMENTED** from local workspace                           |
| CSV exports                                                    | **VERIFIED**                                                   |
| Local full backup                                              | **VERIFIED**                                                   |

Results calculated on the device are labelled provisional. Final positions come from the authoritative Concurrency-controlled backend once synced and finalized.

## 5. Conflict policy

- Conflicts are per sync operation, which contains the whole local workspace snapshot.
- The UI shows the conflicting operation and the cloud revision.
- **Keep my copy** rebases the operation onto the server revision and retries.
- **Use cloud copy** discards the local operation after pulling the server projection.
- No path silently overwrites a newer confirmed record.
- Two teachers editing the same class is **not supported**. The snapshot push requires class Class Teachership.

## 6. Recovery

- Close or crash before a confirmed save: the pending snapshot is offered on restart.
- If a save completed but the cache was not cleared, the app detects identical content and clears it instead of raising a false conflict.
- Browser storage cleared: reconnect and pull from Convex, or restore a JSON backup.
- Storage unavailable: the app shows an error; do not continue entering marks in a private window without a backup.

## 7. Privacy and residual risk

- IndexedDB holds learner data encrypted at rest with AES-GCM-256 once the data vault is enabled. The recovery passphrase unlocks it; the PIN lock is a separate convenience lock and does not encrypt data. Data is readable while the app is unlocked, so also use a device lock and full-disk encryption. A forgotten recovery passphrase makes local records unreadable; restore from a JSON, Drive or Convex backup.
- Sign-out clears the local workspace, outbox and conflict records after confirmation.
- A malicious extension or compromised device can read local data. The app cannot prevent that.
- Service-worker caches hold only static assets, never learner records.

## 8. Verification

- `src/offline/syncEngine.test.ts`: queue once, replay, conflict and rebase, transient retry, auth expiry.
- `convex/masba.test.ts`: server-side idempotency, stale revision rejection, malformed payload rejection.
- Playwright: offline restart, offline mark entry, backup restore, device lock, PWA shell.
- Live Convex sync: **BLOCKED** until the Class Teacher deploys.
