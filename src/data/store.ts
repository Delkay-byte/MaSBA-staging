import type { Workspace } from '../domain/types';
import type { OutboxOperation } from '../offline/types';
import { mergeRemoteWorkspace } from '../offline/pullProtocol';
import {
  purgeStaleSyntheticLocalData,
  stripRemovedSyntheticClasses,
} from '../offline/staleSyntheticCleanup';
import { createEmptyWorkspace } from './seed';
import { LocalRepository } from './localRepository';
import {
  AuthExpiredError,
  ConflictError,
  isRetryable,
  type WorkspaceRepository,
} from './repository';

export type SyncStatus =
  | 'loading'
  | 'ready'
  | 'pending'
  | 'saving'
  | 'saved'
  | 'offline'
  | 'error'
  | 'conflict'
  | 'auth-required';

export interface StoreState {
  workspace: Workspace;
  status: SyncStatus;
  lastSavedAt: string | null;
  message: string | null;
  baseRevision: number;
  canUndo: boolean;
  mode: 'local' | 'google';
  loaded: boolean;
}

type Listener = () => void;

const MAX_UNDO = 50;
const DEBOUNCE_MS = 700;

/** Compare content while ignoring the top-level save metadata. */
function sameWorkspaceContent(a: Workspace, b: Workspace): boolean {
  const strip = (workspace: Workspace) =>
    JSON.stringify({ ...workspace, revision: 0, updatedAt: '' });
  return strip(a) === strip(b);
}

export class WorkspaceStore {
  private state: StoreState;
  private listeners = new Set<Listener>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryAttempt = 0;
  private inFlight: Promise<void> | null = null;
  private queued = false;
  private undoStack: Workspace[] = [];
  private changeListener:
    ((previous: Workspace, next: Workspace, meta?: { skipPlanning?: boolean }) => void) | null =
    null;

  constructor(
    private repo: WorkspaceRepository,
    private readonly localCache: LocalRepository,
  ) {
    this.state = {
      workspace: createEmptyWorkspace(),
      status: 'loading',
      lastSavedAt: null,
      message: null,
      baseRevision: 0,
      canUndo: false,
      mode: repo.kind === 'google' ? 'google' : 'local',
      loaded: false,
    };
  }

  getState = (): StoreState => this.state;

  setChangeListener(
    listener:
      ((previous: Workspace, next: Workspace, meta?: { skipPlanning?: boolean }) => void) | null,
  ): void {
    this.changeListener = listener;
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private setState(
    patch: Partial<StoreState> | ((state: StoreState) => Partial<StoreState>),
  ): void {
    const next = typeof patch === 'function' ? patch(this.state) : patch;
    this.state = { ...this.state, ...next };
    this.listeners.forEach((listener) => listener());
  }

  async init(): Promise<void> {
    try {
      const loaded = await this.repo.load();
      let workspace = loaded ?? createEmptyWorkspace();
      let cleanedStoredCopy = false;
      if (loaded) {
        const stripped = stripRemovedSyntheticClasses(loaded);
        if (stripped.changed) {
          workspace = stripped.workspace;
          cleanedStoredCopy = true;
        }
      }
      if (cleanedStoredCopy) {
        await this.localCache.replace?.(workspace);
      }
      await purgeStaleSyntheticLocalData();
      this.setState({
        workspace,
        baseRevision: workspace.revision,
        mode: this.repo.kind === 'google' ? 'google' : 'local',
        loaded: true,
      });

      let pending = await this.localCache.readPending();
      if (pending) {
        const strippedPending = stripRemovedSyntheticClasses(pending.workspace);
        if (strippedPending.changed) {
          pending = { ...pending, workspace: strippedPending.workspace };
          if (sameWorkspaceContent(pending.workspace, workspace)) {
            await this.localCache.clearPending();
            pending = undefined;
          } else {
            await this.localCache.cachePending(pending);
          }
        }
      }
      if (pending) {
        if (pending.baseRevision === workspace.revision) {
          this.setState({
            workspace: pending.workspace,
            status: 'pending',
            message: 'Recovered unsaved changes from this device. Saving them now.',
          });
          this.schedule(0);
        } else if (
          pending.baseRevision < workspace.revision &&
          sameWorkspaceContent(pending.workspace, workspace)
        ) {
          // The pending edit was already saved, but the page closed before the
          // cache was cleared. It is not a conflict.
          await this.localCache.clearPending();
          this.setState({ status: 'ready' });
        } else {
          this.setState({
            status: 'conflict',
            message:
              'This device has unsaved changes, but the stored workspace changed elsewhere. Choose which copy to keep.',
          });
        }
      } else {
        this.setState({ status: 'ready' });
      }
    } catch (error) {
      this.setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'Could not load the workspace.',
        loaded: true,
      });
    }
  }

  /** Switch to another repository (for example after connecting Google Drive). */
  async connect(repo: WorkspaceRepository, mode: 'local' | 'google'): Promise<void> {
    await this.flush();
    // Keep a recovery copy before replacing the visible workspace.
    await this.localCache.cacheRecovery(this.state.workspace);
    this.repo = repo;
    const remote = await repo.load();
    if (remote) {
      this.setState({
        workspace: remote,
        baseRevision: remote.revision,
        mode,
        status: 'ready',
        message:
          'Loaded the workspace from its storage. A recovery copy of the previous workspace is kept on this device.',
      });
    } else {
      this.setState({ mode, baseRevision: 0 });
      const result = await repo.save(this.state.workspace, 0);
      this.setState({
        baseRevision: result.revision,
        workspace: { ...this.state.workspace, revision: result.revision },
        lastSavedAt: result.savedAt,
        status: 'saved',
        message: 'Created the MaSBA data file in your storage.',
      });
    }
  }

  update(
    updater: (workspace: Workspace) => Workspace,
    options: { undoable?: boolean; skipSyncPlanning?: boolean } = {},
  ): void {
    const previous = this.state.workspace;
    const next = updater(previous);
    if (next === previous) return;
    if (options.undoable) {
      this.undoStack.push(previous);
      if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    }
    const status =
      this.state.status === 'conflict' || this.state.status === 'auth-required'
        ? this.state.status
        : 'pending';
    this.setState({
      workspace: next,
      status,
      canUndo: this.undoStack.length > 0,
      message: null,
    });
    this.changeListener?.(previous, next, { skipPlanning: options.skipSyncPlanning });
    this.schedule();
  }

  undo(): void {
    const previous = this.undoStack.pop();
    if (!previous) return;
    this.setState({
      workspace: previous,
      status: 'pending',
      canUndo: this.undoStack.length > 0,
    });
    this.schedule(0);
  }

  private schedule(delay = DEBOUNCE_MS): void {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      void this.flush();
    }, delay);
  }

  private scheduleRetry(): void {
    const delay = Math.min(60_000, 1000 * 2 ** this.retryAttempt);
    this.retryAttempt += 1;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      void this.flush();
    }, delay);
  }

  async flush(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.inFlight) {
      this.queued = true;
      return this.inFlight;
    }
    if (this.state.status === 'conflict' || this.state.status === 'auth-required') return;
    if (!this.state.loaded) return;

    const snapshot = this.state.workspace;
    const base = this.state.baseRevision;
    this.setState({ status: 'saving', message: null });

    this.inFlight = (async () => {
      try {
        await this.localCache.cachePending({
          workspace: snapshot,
          baseRevision: base,
          savedAt: new Date().toISOString(),
        });
        const result = await this.repo.save(snapshot, base);
        const hasNewerChanges = this.state.workspace !== snapshot;
        if (hasNewerChanges) {
          await this.localCache.cachePending({
            workspace: this.state.workspace,
            baseRevision: result.revision,
            savedAt: new Date().toISOString(),
          });
        } else {
          await this.localCache.clearPending();
        }
        this.setState((state) => ({
          workspace: hasNewerChanges
            ? state.workspace
            : { ...state.workspace, revision: result.revision },
          baseRevision: result.revision,
          lastSavedAt: result.savedAt,
          status: hasNewerChanges ? 'pending' : 'saved',
          message: null,
        }));
        this.retryAttempt = 0;
        if (hasNewerChanges) {
          this.schedule(0);
        }
      } catch (error) {
        if (error instanceof ConflictError) {
          this.setState({
            status: 'conflict',
            message: `${error.message} Stored revision ${error.serverRevision}, this session started from ${error.localRevision}.`,
          });
        } else if (error instanceof AuthExpiredError) {
          this.setState({
            status: 'auth-required',
            message: error.message,
          });
        } else if (isRetryable(error)) {
          this.setState({
            status: 'offline',
            message:
              'Could not reach storage. Your changes are kept on this device and will retry.',
          });
          this.scheduleRetry();
        } else {
          this.setState({
            status: 'error',
            message: error instanceof Error ? error.message : 'Could not save your changes.',
          });
        }
      } finally {
        this.inFlight = null;
        if (this.queued) {
          this.queued = false;
          this.schedule(0);
        }
      }
    })();

    return this.inFlight;
  }

  async reloadFromStorage(): Promise<void> {
    const remote = await this.repo.load();
    if (!remote) return;
    this.undoStack = [];
    this.setState({
      workspace: remote,
      baseRevision: remote.revision,
      status: 'ready',
      canUndo: false,
      message: 'Reloaded from storage.',
    });
    await this.localCache.clearPending();
  }

  /** Swap in a repository with a fresh token without discarding this session's edits. */
  async reauthenticate(repo: WorkspaceRepository, mode: 'local' | 'google'): Promise<void> {
    this.repo = repo;
    this.setState({ mode, status: 'pending', message: 'Reconnected. Saving your changes.' });
    await this.flush();
  }

  /** Explicit, confirmed overwrite of the stored copy with this session's copy. */
  async overwriteStorage(): Promise<void> {
    const remote = await this.repo.load();
    const serverRevision = remote?.revision ?? 0;
    this.setState({ baseRevision: serverRevision, status: 'pending' });
    await this.flush();
  }

  async discardPending(): Promise<void> {
    await this.localCache.clearPending();
    this.setState({ status: 'ready', message: 'Unsaved recovery copy discarded.' });
  }

  /** Keeps a recovery copy of the current workspace, then replaces it and saves. */
  async restoreWorkspace(restored: Workspace): Promise<void> {
    await this.localCache.cacheRecovery(this.state.workspace);
    this.undoStack = [];
    this.setState({
      workspace: { ...restored, revision: this.state.baseRevision },
      status: 'pending',
      canUndo: false,
      message: 'Backup restored. The previous workspace is kept as a recovery copy.',
    });
    await this.flush();
  }

  async readRecovery(): Promise<Workspace | undefined> {
    return this.localCache.readRecovery();
  }

  /**
   * Promotes a completed cloud pull.
   *
   * The previous workspace is kept as a recovery copy, pending outbox
   * operations are never cleared, and records named by pending operations keep
   * their local value until the server acknowledges or resolves them.
   */
  async applyRemoteWorkspace(
    remote: Workspace,
    operations: OutboxOperation[] = [],
    forceCloud: Set<string> = new Set(),
    options: { preserveLocalOnly?: boolean } = {},
  ): Promise<void> {
    const merged = mergeRemoteWorkspace(
      this.state.workspace,
      remote,
      operations,
      forceCloud,
      options,
    );
    const activeClass =
      merged.classes.find((cls) => cls.id === this.state.workspace.settings.activeClassId) ??
      merged.classes[0] ??
      null;
    const activeTerm =
      merged.terms.find((term) => term.id === this.state.workspace.settings.activeTermId) ??
      (activeClass ? merged.terms.find((term) => term.id === activeClass.termId) : null) ??
      merged.terms[0] ??
      null;
    const activeYear =
      merged.academicYears.find(
        (year) => year.id === this.state.workspace.settings.activeAcademicYearId,
      ) ??
      (activeTerm
        ? merged.academicYears.find((year) => year.id === activeTerm.academicYearId)
        : null) ??
      merged.academicYears[0] ??
      null;
    const next: Workspace = {
      ...merged,
      settings: {
        ...merged.settings,
        activeClassId: activeClass?.id ?? null,
        activeTermId: activeTerm?.id ?? null,
        activeAcademicYearId: activeYear?.id ?? null,
      },
    };
    await this.localCache.cacheRecovery(this.state.workspace);
    await this.repo.replace?.(next);
    this.undoStack = [];
    this.setState({
      workspace: next,
      baseRevision: next.revision,
      status: operations.length ? 'pending' : 'ready',
      canUndo: false,
      message: 'Downloaded the school records. Your unsaved changes remain queued on this device.',
    });
  }
}
