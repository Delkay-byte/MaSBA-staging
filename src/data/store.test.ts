import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Workspace } from '../domain/types';
import type { PendingSnapshot } from './localRepository';
import { createEmptyWorkspace } from './seed';
import {
  AuthExpiredError,
  ConflictError,
  type SaveResult,
  type WorkspaceRepository,
} from './repository';
import { WorkspaceStore } from './store';

function repo(overrides: Partial<WorkspaceRepository> = {}): WorkspaceRepository {
  return {
    kind: 'local',
    load: vi.fn(async () => null),
    save: vi.fn(async (_workspace: Workspace, base: number): Promise<SaveResult> => ({
      revision: base + 1,
      savedAt: '2026-12-14T12:00:00.000Z',
    })),
    ...overrides,
  };
}

function cache() {
  return {
    cachePending: vi.fn(async () => undefined),
    readPending: vi.fn(async (): Promise<PendingSnapshot | undefined> => undefined),
    clearPending: vi.fn(async () => undefined),
    cacheRecovery: vi.fn(async () => undefined),
    readRecovery: vi.fn(async () => undefined),
  };
}

const wait = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('zero-loss workspace store', () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  it('keeps entered data when IndexedDB cannot confirm the save', async () => {
    const local = cache();
    local.cachePending.mockRejectedValueOnce(new Error('Transaction failed'));
    const store = new WorkspaceStore(repo(), local as never);
    await store.init();
    const workspace = createEmptyWorkspace();
    workspace.settings.teacherName = 'Synthetic Name';
    store.update(() => workspace, { undoable: true });
    await store.flush();
    expect(store.getState().workspace.settings.teacherName).toBe('Synthetic Name');
    expect(store.getState().status).toBe('error');
    expect(store.getState().message).not.toMatch(/at async|Error:/);
  });

  it('keeps entered data on a storage quota failure', async () => {
    const remote = repo({
      save: vi.fn(async () => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }),
    });
    const store = new WorkspaceStore(remote, cache() as never);
    await store.init();
    const workspace = createEmptyWorkspace();
    workspace.settings.schoolName = 'Synthetic School';
    store.update(() => workspace);
    await store.flush();
    expect(store.getState().workspace.settings.schoolName).toBe('Synthetic School');
    expect(store.getState().status).toBe('error');
  });

  it('never claims a cloud save when authentication expired', async () => {
    const remote = repo({
      save: vi.fn(async () => {
        throw new AuthExpiredError('Sign in again to sync.');
      }),
    });
    const store = new WorkspaceStore(remote, cache() as never);
    await store.init();
    store.update((current) => ({ ...current, revision: current.revision + 1 }));
    await store.flush();
    expect(store.getState().status).toBe('auth-required');
    expect(remote.save).toHaveBeenCalled();
  });

  it('surfaces an honest conflict without changing local data', async () => {
    const remote = repo({
      save: vi.fn(async () => {
        throw new ConflictError('Another device saved first.', 8, 7);
      }),
    });
    const store = new WorkspaceStore(remote, cache() as never);
    await store.init();
    store.update((current) => ({ ...current, revision: current.revision + 1 }));
    await store.flush();
    expect(store.getState().status).toBe('conflict');
    expect(store.getState().message).toMatch(/Stored revision 8/);
  });

  it('recovers a pending snapshot after init and never treats it as cloud-synced', async () => {
    const workspace = createEmptyWorkspace();
    workspace.settings.teacherName = 'Recovered Teacher';
    const local = cache();
    local.readPending.mockResolvedValue({
      workspace,
      baseRevision: 0,
      savedAt: '2026-12-14T12:00:00.000Z',
    });
    const store = new WorkspaceStore(repo(), local as never);
    await store.init();
    await wait();
    expect(store.getState().workspace.settings.teacherName).toBe('Recovered Teacher');
    expect(['pending', 'saving', 'saved', 'ready']).toContain(store.getState().status);
  });
});
