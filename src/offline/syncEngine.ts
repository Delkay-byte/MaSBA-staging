import type { Workspace } from '../domain/types';
import {
  countPending,
  countPermissionRequired,
  deleteOperation,
  enqueueOperation,
  getConflict,
  getSyncMetadata,
  listAllConflicts,
  listOperations,
  resolveConflictRecord,
  saveConflict,
  setSyncMetadata,
  updateOperation,
} from './offlineDb';
import {
  buildConflictReview,
  fingerprintText,
  parseWorkspaceJson,
  type ConflictReview,
} from './conflictReview';
import { diffWorkspace } from './diff';
import type { OutboxOperation, SyncChange, SyncState } from './types';
import { assembleWorkspace, validatePage, type PullPage } from './pullProtocol';
import {
  deletePullSession,
  failPullSession,
  getPullSession,
  listPullPages,
  savePullPage,
  startPullSession,
  type StagedSession,
} from './pullStaging';

export class CloudConflictError extends Error {
  constructor(
    message: string,
    public readonly serverRevision: number,
  ) {
    super(message);
    this.name = 'CloudConflictError';
  }
}

export class CloudAuthError extends Error {
  constructor(message = 'Cloud authorization expired. Sign in again.') {
    super(message);
    this.name = 'CloudAuthError';
  }
}

/** The reviewed local or cloud version changed before a decision was applied. */
export class StaleConflictError extends Error {
  constructor(
    message = 'This conflict changed since you opened it. Compare the latest versions again before choosing.',
  ) {
    super(message);
    this.name = 'StaleConflictError';
  }
}

export interface ConflictResolutionExpectation {
  localFingerprint?: string;
  serverSnapshotRevision?: number;
}

export class CloudTransientError extends Error {
  constructor(message = 'Cloud is temporarily unavailable.') {
    super(message);
    this.name = 'CloudTransientError';
  }
}

export interface PushInput {
  clientId: string;
  operationId: string;
  baseRevision: number;
  workspaceJson: string;
  changes: SyncChange[];
}

export interface PushResult {
  duplicate: boolean;
  status: string;
  serverRevision: number;
}

export interface PullResolution {
  operationId: string;
  /** Entity keys the teacher explicitly chose to take from the cloud. */
  cloudKeys: Set<string>;
}

export interface PullPageInput {
  clientId: string;
  token: string | null;
  snapshot: string | null;
}

export interface CloudGateway {
  push(input: PushInput): Promise<PushResult>;
  pullPage(input: PullPageInput): Promise<PullPage>;
}

export type SharedRole = 'class_teacher' | 'subject_teacher' | 'viewer';

export interface SyncEngineOptions {
  gateway?: CloudGateway | null;
  gatewayFactory?: () => Promise<CloudGateway | null>;
  /**
   * Authoritative class roles from the backend, keyed by class client ID.
   * Used to park whole-workspace snapshots before calling the server when this
   * account is not the Class Teacher of a class in the snapshot.
   */
  classRoles?: () => Promise<Record<string, SharedRole> | null>;
  onRemoteWorkspace?: (
    workspace: Workspace,
    operations: OutboxOperation[],
    forceCloud?: Set<string>,
    options?: { preserveLocalOnly?: boolean },
  ) => Promise<void> | void;
  onWorkspaceEnqueued?: (operation: OutboxOperation) => void;
  autoSchedule?: boolean;
}

type Listener = () => void;

const DEBOUNCE_MS = 900;

export class SyncEngine {
  private state: SyncState = {
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    status: 'idle',
    pendingCount: 0,
    permissionRequiredCount: 0,
    conflictCount: 0,
    resolvedConflictCount: 0,
    lastSyncedAt: null,
    serverRevision: 0,
    error: null,
    pullStatus: 'idle',
    pushStatus: 'idle',
    lastPulledAt: null,
    lastPushedAt: null,
    lastFullySyncedAt: null,
    pullSessionId: null,
    cloudSignedIn: false,
    retryable: true,
  };
  private listeners = new Set<Listener>();
  private gateway: CloudGateway | null = null;
  private inFlight: Promise<void> | null = null;
  private pullInFlight: Promise<number> | null = null;
  private resolvingConflicts = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private readonly autoSchedule: boolean;
  /** Snapshot operations created during this app session (eligible for automatic push). */
  private readonly sessionOperations = new Set<string>();

  constructor(private readonly options: SyncEngineOptions = {}) {
    this.gateway = options.gateway ?? null;
    this.autoSchedule = options.autoSchedule !== false;
  }

  getState = (): SyncState => this.state;
  subscribe = (listener: Listener) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private setState(patch: Partial<SyncState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  private async conflictCounts(): Promise<{
    conflictCount: number;
    resolvedConflictCount: number;
  }> {
    const all = await listAllConflicts();
    const unresolved = all.filter((row) => !row.resolvedAt).length;
    return { conflictCount: unresolved, resolvedConflictCount: all.length - unresolved };
  }

  async initialize(): Promise<void> {
    this.disposed = false;
    const meta = await getSyncMetadata();
    const [pending, permissionRequired, allConflicts, staged] = await Promise.all([
      countPending(),
      countPermissionRequired(),
      listAllConflicts(),
      getPullSession(meta.clientId),
    ]);
    const conflicts = allConflicts.filter((row) => !row.resolvedAt);
    if (!this.gateway && this.options.gatewayFactory) {
      try {
        this.gateway = await this.options.gatewayFactory();
      } catch {
        this.gateway = null;
      }
    }
    this.setState({
      pendingCount: pending,
      permissionRequiredCount: permissionRequired,
      conflictCount: conflicts.length,
      resolvedConflictCount: allConflicts.length - conflicts.length,
      serverRevision: meta.serverRevision,
      lastSyncedAt: meta.lastSyncedAt,
      lastPulledAt: meta.lastPulledAt ?? null,
      lastPushedAt: meta.lastPushedAt ?? null,
      lastFullySyncedAt: meta.lastFullySyncedAt ?? null,
      pullSessionId: staged?.sessionId ?? null,
      pullStatus: staged ? 'failed' : 'idle',
      error: staged?.lastError ?? null,
      retryable: true,
      status: !this.gateway
        ? 'local-only'
        : conflicts.length
          ? 'conflict'
          : pending
            ? 'pending'
            : permissionRequired
              ? 'permission-required'
              : 'idle',
    });
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnline);
      window.addEventListener('offline', this.onOffline);
    }
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', this.onServiceWorkerMessage);
    }
    // A whole-workspace snapshot stored by an earlier session is never pushed
    // automatically after refresh, sign-in or reconnect. The teacher reviews
    // the pending snapshot and chooses "Sync now" explicitly.
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onOnline);
      window.removeEventListener('offline', this.onOffline);
    }
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.removeEventListener('message', this.onServiceWorkerMessage);
    }
  }

  private onOnline = () => {
    this.setState({
      online: true,
      status: this.state.conflictCount
        ? 'conflict'
        : this.state.pendingCount
          ? 'pending'
          : this.state.permissionRequiredCount
            ? 'permission-required'
            : 'idle',
    });
    // Only snapshots created in this live session continue automatically.
    // Pre-existing snapshots wait for the teacher's explicit Sync now.
    if (this.sessionOperations.size > 0) void this.syncNow();
  };
  private onOffline = () => this.setState({ online: false, status: 'offline' });
  private onServiceWorkerMessage = (event: MessageEvent) => {
    if (
      (event.data as { type?: string })?.type === 'MASBA_SYNC' &&
      this.sessionOperations.size > 0
    ) {
      void this.syncNow();
    }
  };

  /** Records a local change. The operation ID is stable and stored before any network call. */
  async enqueueWorkspace(previous: Workspace, next: Workspace): Promise<OutboxOperation | null> {
    const changes = diffWorkspace(previous, next);
    if (changes.length === 0) return null;
    const meta = await getSyncMetadata();
    const now = new Date().toISOString();
    const operation: OutboxOperation = {
      operationId: crypto.randomUUID(),
      clientId: meta.clientId,
      baseRevision: meta.serverRevision,
      workspaceJson: JSON.stringify(next),
      baseWorkspaceJson: JSON.stringify(previous),
      changes,
      status: 'pending',
      retryCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    await enqueueOperation(operation);
    this.sessionOperations.add(operation.operationId);
    this.setState({
      pendingCount: await countPending(),
      status: this.state.conflictCount ? 'conflict' : 'pending',
      error: null,
    });
    this.options.onWorkspaceEnqueued?.(operation);
    this.schedule(DEBOUNCE_MS);
    return operation;
  }

  private schedule(delay: number) {
    if (!this.autoSchedule || this.disposed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.syncNow();
    }, delay);
  }

  async syncNow(): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (!this.gateway) {
      this.setState({ status: 'local-only' });
      return;
    }
    if (!this.state.online) {
      this.setState({ status: 'offline' });
      return;
    }
    this.inFlight = this.runSync();
    try {
      await this.inFlight;
    } finally {
      this.inFlight = null;
    }
  }

  private async runSync(): Promise<void> {
    this.setState({ status: 'syncing', error: null, pushStatus: 'running', retryable: true });
    const operations = (await listOperations()).filter(
      (operation) =>
        operation.status !== 'conflict' &&
        operation.status !== 'permission-required' &&
        (!operation.nextAttemptAt || operation.nextAttemptAt <= Date.now()),
    );
    if (operations.length === 0) {
      const counts = await this.conflictCounts();
      const pendingNow = await countPending();
      const permissionNow = await countPermissionRequired();
      this.setState({
        pendingCount: pendingNow,
        permissionRequiredCount: permissionNow,
        ...counts,
        pushStatus: 'idle',
        status: counts.conflictCount
          ? 'conflict'
          : pendingNow
            ? 'pending'
            : permissionNow
              ? 'permission-required'
              : 'synced',
      });
      return;
    }
    const roles = await this.resolveRoles();

    for (const operation of operations) {
      // Derive the role from backend state before attempting a whole-workspace
      // upload. A Subject Teacher or Viewer must never trigger a forbidden
      // replacement, and the snapshot stays safely on this device.
      const blockedClass = SyncEngine.blockedClassFor(operation, roles);
      if (blockedClass) {
        await this.parkForbidden(operation, blockedClass);
        continue;
      }
      await updateOperation(operation.operationId, { status: 'sending' });
      try {
        const result = await this.gateway!.push({
          clientId: operation.clientId,
          operationId: operation.operationId,
          baseRevision: operation.baseRevision,
          workspaceJson: operation.workspaceJson,
          changes: operation.changes,
        });
        await deleteOperation(operation.operationId);
        this.sessionOperations.delete(operation.operationId);
        const meta = await getSyncMetadata();
        const syncedAt = new Date().toISOString();
        await setSyncMetadata({
          ...meta,
          serverRevision: result.serverRevision,
          lastSyncedAt: syncedAt,
          lastAttemptAt: syncedAt,
          lastPushedAt: syncedAt,
        });
        this.setState({
          serverRevision: result.serverRevision,
          lastSyncedAt: syncedAt,
          lastPushedAt: syncedAt,
          cloudSignedIn: true,
          pushStatus: 'complete',
        });
        // Later queued snapshots now build on the acknowledged revision.
        for (const queued of await listOperations()) {
          if (
            queued.operationId === operation.operationId ||
            queued.status === 'sending' ||
            queued.status === 'conflict'
          ) {
            continue;
          }
          if (queued.baseRevision < result.serverRevision) {
            await updateOperation(queued.operationId, { baseRevision: result.serverRevision });
          }
        }
      } catch (error) {
        if (SyncEngine.isForbidden(error)) {
          await this.parkForbidden(
            operation,
            null,
            error instanceof Error ? error.message : undefined,
          );
          continue;
        }
        if (error instanceof CloudConflictError) {
          await saveConflict({
            operationId: operation.operationId,
            localWorkspaceJson: operation.workspaceJson,
            serverRevision: error.serverRevision,
            baseRevision: operation.baseRevision,
            baseWorkspaceJson: operation.baseWorkspaceJson,
            changes: operation.changes,
            detectedAt: new Date().toISOString(),
          });
          await updateOperation(operation.operationId, {
            status: 'conflict',
            lastError: error.message,
          });
          this.setState({
            status: 'conflict',
            ...(await this.conflictCounts()),
            pendingCount: await countPending(),
            permissionRequiredCount: await countPermissionRequired(),
            pushStatus: 'failed',
            error: error.message,
            retryable: false,
          });
          return;
        }
        if (error instanceof CloudAuthError) {
          await updateOperation(operation.operationId, {
            status: 'failed',
            lastError: error.message,
          });
          this.setState({
            status: 'auth-required',
            error: error.message,
            pendingCount: await countPending(),
            permissionRequiredCount: await countPermissionRequired(),
            pushStatus: 'failed',
            cloudSignedIn: false,
            retryable: true,
          });
          return;
        }
        const retryCount = operation.retryCount + 1;
        const nextAttemptAt = Date.now() + Math.min(60_000, 1000 * 2 ** retryCount);
        const message = error instanceof Error ? error.message : 'Cloud sync failed. Try again.';
        await updateOperation(operation.operationId, {
          status: 'failed',
          retryCount,
          nextAttemptAt,
          lastError: message,
        });
        this.setState({
          status: 'error',
          error: message,
          pendingCount: await countPending(),
          permissionRequiredCount: await countPermissionRequired(),
          pushStatus: 'failed',
          retryable: true,
        });
        this.schedule(Math.max(1000, nextAttemptAt - Date.now()));
        return;
      }
    }

    const pendingCount = await countPending();
    const permissionRequiredCount = await countPermissionRequired();
    const counts = await this.conflictCounts();
    let lastFullySyncedAt = this.state.lastFullySyncedAt;
    if (pendingCount === 0 && permissionRequiredCount === 0 && counts.conflictCount === 0) {
      lastFullySyncedAt = new Date().toISOString();
      const meta = await getSyncMetadata();
      await setSyncMetadata({ ...meta, lastFullySyncedAt });
    }
    this.setState({
      pendingCount,
      permissionRequiredCount,
      ...counts,
      lastFullySyncedAt,
      status: counts.conflictCount
        ? 'conflict'
        : pendingCount
          ? 'pending'
          : permissionRequiredCount
            ? 'permission-required'
            : 'synced',
      error: permissionRequiredCount && !pendingCount ? this.state.error : this.state.error,
    });
  }

  /** True when an error means the server refused because of role/authority. */
  private static isForbidden(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return /FORBIDDEN|only the Class Teacher can replace this workspace/i.test(message);
  }

  private static classIdsIn(operation: OutboxOperation): string[] {
    try {
      const parsed = JSON.parse(operation.workspaceJson) as { classes?: { id?: string }[] };
      return (parsed.classes ?? [])
        .map((cls) => cls.id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0);
    } catch {
      return [];
    }
  }

  private static blockedClassFor(
    operation: OutboxOperation,
    roles: Record<string, SharedRole> | null,
  ): string | null {
    if (!roles) return null;
    for (const classId of SyncEngine.classIdsIn(operation)) {
      const role = roles[classId];
      if (role && role !== 'class_teacher') return classId;
    }
    return null;
  }

  private async resolveRoles(): Promise<Record<string, SharedRole> | null> {
    if (!this.options.classRoles) return null;
    try {
      return await this.options.classRoles();
    } catch {
      return null;
    }
  }

  /**
   * Parks a snapshot that this account may not upload. Local records stay
   * intact and single-record collaboration sync continues independently.
   */
  private async parkForbidden(
    operation: OutboxOperation,
    blockedClassId: string | null,
    serverMessage?: string,
  ): Promise<void> {
    const message =
      serverMessage ??
      'Only the Class Teacher can upload whole-workspace changes. Your local records are kept on this device.';
    await updateOperation(operation.operationId, {
      status: 'permission-required',
      blockedReason: 'class-teacher-required',
      lastError: message,
    });
    this.sessionOperations.delete(operation.operationId);
    this.setState({
      status: 'permission-required',
      error: message,
      pendingCount: await countPending(),
      permissionRequiredCount: await countPermissionRequired(),
      pushStatus: 'failed',
      retryable: false,
    });
    void blockedClassId;
  }

  /**
   * Explicit teacher action: re-checks backend roles and releases parked
   * snapshots only when this account is now the Class Teacher of every class
   * in the snapshot. Never runs automatically.
   */
  async recheckPermissionRequired(): Promise<number> {
    const roles = await this.resolveRoles();
    if (!roles) return 0;
    let released = 0;
    for (const operation of await listOperations('permission-required')) {
      if (SyncEngine.blockedClassFor(operation, roles)) continue;
      await updateOperation(operation.operationId, {
        status: 'pending',
        blockedReason: undefined,
        lastError: undefined,
        nextAttemptAt: 0,
      });
      released += 1;
    }
    this.setState({
      pendingCount: await countPending(),
      permissionRequiredCount: await countPermissionRequired(),
      status: released ? 'pending' : this.state.status,
    });
    if (released) await this.syncNow();
    return released;
  }

  async retryNow(): Promise<void> {
    for (const operation of await listOperations('failed')) {
      await updateOperation(operation.operationId, { nextAttemptAt: 0 });
    }
    await this.syncNow();
  }

  private static readonly PULL_MESSAGE =
    'MaSBA could not download the complete school records. Your device data and pending changes have been preserved. Try again after the problem is corrected.';

  private static isStale(error: unknown): boolean {
    return /SNAPSHOT_STALE|changed while downloading/i.test(
      error instanceof Error ? error.message : String(error),
    );
  }

  private static isInvalidCursor(error: unknown): boolean {
    return /INVALID_CURSOR|cursor/i.test(error instanceof Error ? error.message : String(error));
  }

  private static isRetryable(error: unknown): boolean {
    if (error instanceof CloudAuthError) return true;
    if (error instanceof CloudTransientError) return true;
    const message = error instanceof Error ? error.message : String(error);
    return /network|fetch|timeout|503|500|502|504|unavailable/i.test(message);
  }

  private async pullPageWithRetry(input: PullPageInput): Promise<PullPage> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await this.gateway!.pullPage(input);
      } catch (error) {
        lastError = error;
        if (!SyncEngine.isRetryable(error) || attempt === 2) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
      }
    }
    throw lastError;
  }

  /**
   * Downloads the cloud workspace page by page into durable staging, then
   * promotes it. Pending outbox operations are never deleted here.
   */
  async pullNow(
    options: { force?: boolean; resolution?: PullResolution; preserveLocalOnly?: boolean } = {},
  ): Promise<number> {
    if (!this.gateway) {
      this.setState({ status: 'local-only' });
      return 0;
    }
    if (!options.force && (await countPending()) > 0) {
      throw new Error('Sync or discard local changes before pulling from the cloud.');
    }
    if (this.pullInFlight) return this.pullInFlight;
    this.pullInFlight = this.runPull(options.resolution, options.preserveLocalOnly === true);
    try {
      return await this.pullInFlight;
    } finally {
      this.pullInFlight = null;
    }
  }

  private async runPull(resolution?: PullResolution, preserveLocalOnly = false): Promise<number> {
    try {
      const downloaded = await this.downloadStagedPull();
      await this.promotePull(
        downloaded.workspace,
        downloaded.revision,
        downloaded.session,
        resolution,
        preserveLocalOnly,
      );
      return downloaded.revision;
    } catch (error) {
      const sessionId = (error as { pullSessionId?: string }).pullSessionId;
      const message = error instanceof Error ? error.message : 'Could not pull from the cloud.';
      this.setState({
        status: error instanceof CloudAuthError ? 'auth-required' : 'error',
        pullStatus: 'failed',
        error: `${SyncEngine.PULL_MESSAGE} Reference: ${sessionId?.slice(0, 8) ?? 'unknown'}. ${message}`,
        retryable: SyncEngine.isRetryable(error),
        cloudSignedIn: error instanceof CloudAuthError ? false : this.state.cloudSignedIn,
      });
      throw error;
    }
  }

  /** Downloads all pages into staging without promoting the workspace. */
  private async downloadStagedPull(): Promise<{
    workspace: Workspace;
    revision: number;
    session: StagedSession;
  }> {
    const meta = await getSyncMetadata();
    let session = await getPullSession(meta.clientId);
    if (!session) session = await startPullSession(meta.clientId);
    this.setState({
      pullStatus: 'running',
      pullSessionId: session.sessionId,
      status: 'syncing',
      error: null,
      retryable: true,
    });
    let restarts = 0;
    try {
      // A session whose last page was already stored is complete; resume at
      // promotion instead of requesting a page that does not exist.
      while (session.nextToken !== null || session.pageIndex === 0) {
        let page: PullPage;
        try {
          page = await this.pullPageWithRetry({
            clientId: meta.clientId,
            token: session.nextToken,
            snapshot: session.snapshot || null,
          });
        } catch (error) {
          const stale = SyncEngine.isStale(error) || SyncEngine.isInvalidCursor(error);
          if (stale && restarts < 1) {
            await deletePullSession(session.sessionId);
            session = await startPullSession(meta.clientId);
            restarts += 1;
            continue;
          }
          throw error;
        }
        validatePage(page, session.pageIndex);
        session = await savePullPage(session, page);
        if (page.done) break;
      }
      const pages = await listPullPages(session.sessionId);
      if (
        pages.length !== session.pageIndex ||
        pages.some((page, index) => page.pageIndex !== index) ||
        !pages[pages.length - 1]?.done
      ) {
        throw new Error('The download manifest is incomplete. It will restart safely.');
      }
      const assembled = assembleWorkspace(pages);
      if (assembled.revision !== session.revision || assembled.snapshot !== session.snapshot) {
        throw new Error('The download does not match its snapshot. It will restart safely.');
      }
      return { workspace: assembled.workspace, revision: assembled.revision, session };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not pull from the cloud.';
      await failPullSession(session, message);
      Object.assign(error as object, { pullSessionId: session.sessionId });
      throw error;
    }
  }

  private async promotePull(
    workspace: Workspace,
    revision: number,
    session: StagedSession,
    resolution?: PullResolution,
    preserveLocalOnly = false,
  ): Promise<void> {
    const operations = await listOperations();
    await this.options.onRemoteWorkspace?.(
      workspace,
      operations.filter((operation) => operation.operationId !== resolution?.operationId),
      resolution?.cloudKeys,
      { preserveLocalOnly },
    );
    const meta = await getSyncMetadata();
    const syncedAt = new Date().toISOString();
    const pending = await countPending();
    const counts = await this.conflictCounts();
    const fullySynced = pending === 0 && counts.conflictCount === 0;
    await setSyncMetadata({
      ...meta,
      serverRevision: revision,
      lastSyncedAt: syncedAt,
      lastPulledAt: syncedAt,
      lastFullySyncedAt: fullySynced ? syncedAt : meta.lastFullySyncedAt,
    });
    await deletePullSession(session.sessionId);
    this.setState({
      serverRevision: revision,
      lastSyncedAt: syncedAt,
      lastPulledAt: syncedAt,
      lastFullySyncedAt: fullySynced ? syncedAt : this.state.lastFullySyncedAt,
      ...counts,
      pullStatus: 'complete',
      pullSessionId: null,
      retryable: true,
      cloudSignedIn: true,
      status: counts.conflictCount ? 'conflict' : pending ? 'pending' : 'synced',
    });
  }

  /**
   * Loads the comparison for one unresolved conflict. Fetches a fresh cloud
   * copy into staging without promoting it, stores that snapshot on the
   * conflict record for the stale-version check, and never touches the
   * visible workspace or outbox.
   */
  async loadConflictReview(operationId: string): Promise<ConflictReview> {
    const conflict = await getConflict(operationId);
    if (!conflict || conflict.resolvedAt) {
      throw new StaleConflictError('This conflict is no longer unresolved. Refresh the list.');
    }
    const operation = (await listOperations()).find((row) => row.operationId === operationId);
    let cloudWorkspace: Workspace | null = parseWorkspaceJson(conflict.serverWorkspaceJson);
    let snapshotRevision = conflict.serverSnapshotRevision;
    let cloudUnavailableReason: 'auth-required' | 'unavailable' | undefined;
    if (this.gateway) {
      try {
        const downloaded = await this.downloadStagedPull();
        await deletePullSession(downloaded.session.sessionId);
        cloudWorkspace = downloaded.workspace;
        snapshotRevision = downloaded.revision;
        const refreshed = {
          ...conflict,
          serverWorkspaceJson: JSON.stringify(downloaded.workspace),
          serverSnapshotRevision: downloaded.revision,
        };
        await saveConflict(refreshed);
        this.setState({ pullStatus: 'idle', pullSessionId: null, cloudSignedIn: true });
        return buildConflictReview({ conflict: refreshed, operation, cloudWorkspace });
      } catch (error) {
        cloudUnavailableReason =
          error instanceof CloudAuthError ||
          /unauthenticated|sign in/i.test(error instanceof Error ? error.message : '')
            ? 'auth-required'
            : 'unavailable';
        this.setState({
          pullStatus: 'failed',
          ...(cloudUnavailableReason === 'auth-required' ? { cloudSignedIn: false } : {}),
        });
        // A stored snapshot from an earlier successful check may still be
        // shown, but only as checked at its own revision; the UI labels the
        // current cloud version as not freshly loaded in the explanation.
        if (!cloudWorkspace) {
          return buildConflictReview({
            conflict: { ...conflict, serverSnapshotRevision: snapshotRevision },
            operation,
            cloudWorkspace: null,
            cloudUnavailableReason,
          });
        }
        return buildConflictReview({
          conflict: { ...conflict, serverSnapshotRevision: snapshotRevision },
          operation,
          cloudWorkspace,
        });
      }
    }
    return buildConflictReview({
      conflict: { ...conflict, serverSnapshotRevision: snapshotRevision },
      operation,
      cloudWorkspace,
      cloudUnavailableReason: cloudWorkspace ? undefined : 'unavailable',
    });
  }

  private assertReviewedVersionsCurrent(
    conflict: Awaited<ReturnType<typeof getConflict>>,
    expected?: ConflictResolutionExpectation,
  ): NonNullable<typeof conflict> {
    if (!conflict || conflict.resolvedAt) {
      throw new StaleConflictError('This conflict is no longer unresolved. Refresh the list.');
    }
    if (
      expected?.localFingerprint &&
      expected.localFingerprint !== fingerprintText(conflict.localWorkspaceJson ?? '')
    ) {
      throw new StaleConflictError();
    }
    if (
      expected?.serverSnapshotRevision !== undefined &&
      conflict.serverSnapshotRevision !== undefined &&
      expected.serverSnapshotRevision !== conflict.serverSnapshotRevision
    ) {
      throw new StaleConflictError();
    }
    return conflict;
  }

  async resolveConflict(
    operationId: string,
    resolution: 'keep-local' | 'use-server',
    expected?: ConflictResolutionExpectation,
  ): Promise<void> {
    if (this.resolvingConflicts.has(operationId)) {
      throw new Error('This choice is already being applied. Wait for it to finish.');
    }
    const conflict = this.assertReviewedVersionsCurrent(await getConflict(operationId), expected);
    this.resolvingConflicts.add(operationId);
    try {
      const meta = await getSyncMetadata();
      if (resolution === 'use-server') {
        // Download first and verify it is still the version reviewed. The
        // operation and conflict record are touched only after promotion.
        const operation = (await listOperations()).find((row) => row.operationId === operationId);
        const changes = operation?.changes ?? conflict.changes ?? [];
        const cloudKeys = new Set(
          changes.map((change) => `${change.entityType}:${change.entityId}`),
        );
        const downloaded = await this.downloadStagedPull();
        if (
          expected?.serverSnapshotRevision !== undefined &&
          downloaded.revision !== expected.serverSnapshotRevision
        ) {
          await saveConflict({
            ...conflict,
            serverWorkspaceJson: JSON.stringify(downloaded.workspace),
            serverSnapshotRevision: downloaded.revision,
          });
          await deletePullSession(downloaded.session.sessionId);
          this.setState({ pullStatus: 'idle', pullSessionId: null });
          throw new StaleConflictError();
        }
        await this.promotePull(downloaded.workspace, downloaded.revision, downloaded.session, {
          operationId,
          cloudKeys,
        });
        await deleteOperation(operationId);
        await resolveConflictRecord(operationId, resolution, {
          serverRevision: downloaded.revision,
          resolvedByClientId: meta.clientId,
        });
        const counts = await this.conflictCounts();
        const pending = await countPending();
        this.setState({
          ...counts,
          pendingCount: pending,
          status: counts.conflictCount ? 'conflict' : pending ? 'pending' : 'synced',
        });
        return;
      }

      // Keep-local: rebase and push first. The conflict record is marked
      // resolved only after the server acknowledges this operation (it is
      // then deleted by a successful push). A failed or re-conflicted push
      // leaves the conflict visible and the local copy intact.
      const operation = (await listOperations()).find((row) => row.operationId === operationId);
      if (!operation) {
        throw new StaleConflictError(
          'The local change for this conflict is no longer stored. Refresh the comparison before choosing.',
        );
      }
      await updateOperation(operationId, {
        status: 'pending',
        baseRevision: conflict.serverRevision,
        lastError: undefined,
        nextAttemptAt: undefined,
      });
      for (const queued of await listOperations()) {
        if (queued.operationId === operationId || queued.status === 'conflict') continue;
        if (queued.baseRevision < conflict.serverRevision) {
          await updateOperation(queued.operationId, { baseRevision: conflict.serverRevision });
        }
      }
      this.setState({ pendingCount: await countPending(), status: 'pending' });
      await this.syncNow();
      const remaining = (await listOperations()).find((row) => row.operationId === operationId);
      if (remaining) {
        const counts = await this.conflictCounts();
        this.setState({
          ...counts,
          pendingCount: await countPending(),
          status: counts.conflictCount ? 'conflict' : 'pending',
        });
        throw new Error(
          remaining.lastError ??
            'Your copy was not confirmed by the cloud yet, so the conflict is kept. Check the connection and try again.',
        );
      }
      const after = await getSyncMetadata();
      await resolveConflictRecord(operationId, resolution, {
        serverRevision: after.serverRevision,
        resolvedByClientId: meta.clientId,
      });
      const counts = await this.conflictCounts();
      const pending = await countPending();
      if (pending === 0 && counts.conflictCount === 0) {
        const syncedAt = new Date().toISOString();
        await setSyncMetadata({ ...after, lastFullySyncedAt: syncedAt });
        this.setState({ lastFullySyncedAt: syncedAt });
      }
      this.setState({
        ...counts,
        pendingCount: pending,
        status: counts.conflictCount ? 'conflict' : pending ? 'pending' : 'synced',
      });
    } finally {
      this.resolvingConflicts.delete(operationId);
    }
  }

  async registerBackgroundSync(): Promise<boolean> {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
    try {
      const registration = await navigator.serviceWorker.ready;
      const sync = (
        registration as ServiceWorkerRegistration & {
          sync?: { register(tag: string): Promise<void> };
        }
      ).sync;
      if (!sync) return false;
      await sync.register('masba-sync');
      return true;
    } catch {
      return false;
    }
  }
}
