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

export interface PullResult {
  revision: number;
  workspace: Workspace;
}

export interface CloudGateway {
  push(input: PushInput): Promise<PushResult>;
  pull(clientId: string): Promise<PullResult>;
}

export interface SyncEngineOptions {
  gateway?: CloudGateway | null;
  gatewayFactory?: () => Promise<CloudGateway | null>;
  onRemoteWorkspace?: (workspace: Workspace) => Promise<void> | void;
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
  };
  private listeners = new Set<Listener>();
  private gateway: CloudGateway | null = null;
  private inFlight: Promise<void> | null = null;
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
    const [pending, conflicts] = await Promise.all([countPending(), listConflicts()]);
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
    this.setState({ status: 'syncing', error: null });
    const operations = (await listOperations()).filter(
      (operation) =>
        operation.status !== 'conflict' &&
        (!operation.nextAttemptAt || operation.nextAttemptAt <= Date.now()),
    );
    if (operations.length === 0) {
      this.setState({
        pendingCount: await countPending(),
        conflictCount: (await listConflicts()).length,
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
        });
        this.setState({ serverRevision: result.serverRevision, lastSyncedAt: syncedAt });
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
            error: error.message,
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
        });
        this.schedule(Math.max(1000, nextAttemptAt - Date.now()));
        return;
      }
    }

    this.setState({
      pendingCount: await countPending(),
      conflictCount: (await listConflicts()).length,
      status: this.state.conflictCount ? 'conflict' : 'synced',
    });
  }

  async retryNow(): Promise<void> {
    for (const operation of await listOperations('failed')) {
      await updateOperation(operation.operationId, { nextAttemptAt: 0 });
    }
    await this.syncNow();
  }

  async pullNow(options: { force?: boolean } = {}): Promise<void> {
    if (!this.gateway) {
      this.setState({ status: 'local-only' });
      return;
    }
    if (!options.force && (await countPending()) > 0) {
      throw new Error('Sync or discard local changes before pulling from the cloud.');
    }
    this.setState({ status: 'syncing', error: null });
    try {
      const meta = await getSyncMetadata();
      const result = await this.gateway.pull(meta.clientId);
      await this.options.onRemoteWorkspace?.(result.workspace);
      const syncedAt = new Date().toISOString();
      await setSyncMetadata({
        ...meta,
        serverRevision: result.revision,
        lastSyncedAt: syncedAt,
      });
      this.setState({
        serverRevision: result.revision,
        lastSyncedAt: syncedAt,
        status: 'synced',
      });
    } catch (error) {
      this.setState({
        status: error instanceof CloudAuthError ? 'auth-required' : 'error',
        error: error instanceof Error ? error.message : 'Could not pull from the cloud.',
      });
    }
  }

  async resolveConflict(
    operationId: string,
    resolution: 'keep-local' | 'use-server',
  ): Promise<void> {
    const conflict = await getConflict(operationId);
    if (!conflict) return;
    await resolveConflictRecord(operationId, resolution);
    if (resolution === 'use-server') {
      await deleteOperation(operationId);
      this.setState({
        conflictCount: (await listConflicts()).length,
        pendingCount: await countPending(),
        status: 'pending',
      });
      await this.pullNow({ force: true });
      return;
    }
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
