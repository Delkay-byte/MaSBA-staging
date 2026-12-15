import type { Workspace } from '../domain/types';
import {
  countPending,
  deleteOperation,
  enqueueOperation,
  getConflict,
  getSyncMetadata,
  listConflicts,
  listOperations,
  resolveConflictRecord,
  saveConflict,
  setSyncMetadata,
  updateOperation,
} from './offlineDb';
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

export interface SyncEngineOptions {
  gateway?: CloudGateway | null;
  gatewayFactory?: () => Promise<CloudGateway | null>;
  onRemoteWorkspace?: (
    workspace: Workspace,
    operations: OutboxOperation[],
    forceCloud?: Set<string>,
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
    conflictCount: 0,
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
  private pullInFlight: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private readonly autoSchedule: boolean;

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

  async initialize(): Promise<void> {
    this.disposed = false;
    const meta = await getSyncMetadata();
    const [pending, conflicts, staged] = await Promise.all([
      countPending(),
      listConflicts(),
      getPullSession(meta.clientId),
    ]);
    if (!this.gateway && this.options.gatewayFactory) {
      try {
        this.gateway = await this.options.gatewayFactory();
      } catch {
        this.gateway = null;
      }
    }
    this.setState({
      pendingCount: pending,
      conflictCount: conflicts.length,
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
            : 'idle',
    });
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnline);
      window.addEventListener('offline', this.onOffline);
    }
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', this.onServiceWorkerMessage);
    }
    if (this.gateway && pending > 0 && this.state.online) {
      void this.syncNow();
    }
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
    this.setState({ online: true, status: this.state.pendingCount ? 'pending' : 'idle' });
    void this.syncNow();
  };
  private onOffline = () => this.setState({ online: false, status: 'offline' });
  private onServiceWorkerMessage = (event: MessageEvent) => {
    if ((event.data as { type?: string })?.type === 'MASBA_SYNC') void this.syncNow();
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
      changes,
      status: 'pending',
      retryCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    await enqueueOperation(operation);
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
        (!operation.nextAttemptAt || operation.nextAttemptAt <= Date.now()),
    );
    if (operations.length === 0) {
      this.setState({
        pendingCount: await countPending(),
        conflictCount: (await listConflicts()).length,
        pushStatus: 'idle',
        status: this.state.conflictCount
          ? 'conflict'
          : this.state.pendingCount
            ? 'pending'
            : 'synced',
      });
      return;
    }

    for (const operation of operations) {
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
        if (error instanceof CloudConflictError) {
          await saveConflict({
            operationId: operation.operationId,
            localWorkspaceJson: operation.workspaceJson,
            serverRevision: error.serverRevision,
            detectedAt: new Date().toISOString(),
          });
          await updateOperation(operation.operationId, {
            status: 'conflict',
            lastError: error.message,
          });
          this.setState({
            status: 'conflict',
            conflictCount: (await listConflicts()).length,
            pendingCount: await countPending(),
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
          pushStatus: 'failed',
          retryable: true,
        });
        this.schedule(Math.max(1000, nextAttemptAt - Date.now()));
        return;
      }
    }

    const pendingCount = await countPending();
    const conflictCount = (await listConflicts()).length;
    let lastFullySyncedAt = this.state.lastFullySyncedAt;
    if (pendingCount === 0 && conflictCount === 0) {
      lastFullySyncedAt = new Date().toISOString();
      const meta = await getSyncMetadata();
      await setSyncMetadata({ ...meta, lastFullySyncedAt });
    }
    this.setState({
      pendingCount,
      conflictCount,
      lastFullySyncedAt,
      status: conflictCount ? 'conflict' : 'synced',
    });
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
  async pullNow(options: { force?: boolean; resolution?: PullResolution } = {}): Promise<void> {
    if (!this.gateway) {
      this.setState({ status: 'local-only' });
      return;
    }
    if (!options.force && (await countPending()) > 0) {
      throw new Error('Sync or discard local changes before pulling from the cloud.');
    }
    if (this.pullInFlight) return this.pullInFlight;
    this.pullInFlight = this.runPull(options.resolution);
    try {
      await this.pullInFlight;
    } finally {
      this.pullInFlight = null;
    }
  }

  private async runPull(resolution?: PullResolution): Promise<void> {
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
      await this.promotePull(assembled.workspace, assembled.revision, session, resolution);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not pull from the cloud.';
      await failPullSession(session, message);
      this.setState({
        status: error instanceof CloudAuthError ? 'auth-required' : 'error',
        pullStatus: 'failed',
        error: `${SyncEngine.PULL_MESSAGE} Reference: ${session.sessionId.slice(0, 8)}. ${message}`,
        retryable: SyncEngine.isRetryable(error),
        cloudSignedIn: error instanceof CloudAuthError ? false : this.state.cloudSignedIn,
      });
      throw error;
    }
  }

  private async promotePull(
    workspace: Workspace,
    revision: number,
    session: StagedSession,
    resolution?: PullResolution,
  ): Promise<void> {
    const operations = await listOperations();
    await this.options.onRemoteWorkspace?.(
      workspace,
      operations.filter((operation) => operation.operationId !== resolution?.operationId),
      resolution?.cloudKeys,
    );
    const meta = await getSyncMetadata();
    const syncedAt = new Date().toISOString();
    const pending = await countPending();
    await setSyncMetadata({
      ...meta,
      serverRevision: revision,
      lastSyncedAt: syncedAt,
      lastPulledAt: syncedAt,
      lastFullySyncedAt: pending === 0 ? syncedAt : meta.lastFullySyncedAt,
    });
    await deletePullSession(session.sessionId);
    this.setState({
      serverRevision: revision,
      lastSyncedAt: syncedAt,
      lastPulledAt: syncedAt,
      lastFullySyncedAt: pending === 0 ? syncedAt : this.state.lastFullySyncedAt,
      pullStatus: 'complete',
      pullSessionId: null,
      retryable: true,
      cloudSignedIn: true,
      status: pending ? 'pending' : 'synced',
    });
  }

  async resolveConflict(
    operationId: string,
    resolution: 'keep-local' | 'use-server',
  ): Promise<void> {
    const conflict = await getConflict(operationId);
    if (!conflict) return;
    if (resolution === 'use-server') {
      // Pull first. The operation is only removed after a complete, promoted
      // download, so a failed pull never consumes the teacher's pending work.
      const operation = (await listOperations()).find((row) => row.operationId === operationId);
      const cloudKeys = new Set(
        (operation?.changes ?? []).map((change) => `${change.entityType}:${change.entityId}`),
      );
      await this.pullNow({ force: true, resolution: { operationId, cloudKeys } });
      await deleteOperation(operationId);
      await resolveConflictRecord(operationId, resolution);
      this.setState({
        conflictCount: (await listConflicts()).length,
        pendingCount: await countPending(),
        status: 'pending',
      });
      return;
    }
    await resolveConflictRecord(operationId, resolution);
    await updateOperation(operationId, {
      status: 'pending',
      baseRevision: conflict.serverRevision,
      lastError: undefined,
      nextAttemptAt: undefined,
    });
    for (const queued of await listOperations()) {
      if (queued.operationId === operationId || queued.status === 'conflict') continue;
      await updateOperation(queued.operationId, { baseRevision: conflict.serverRevision });
    }
    this.setState({
      conflictCount: (await listConflicts()).length,
      pendingCount: await countPending(),
      status: 'pending',
    });
    await this.syncNow();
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
