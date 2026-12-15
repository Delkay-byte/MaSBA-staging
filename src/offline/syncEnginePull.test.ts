import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorkspace, setMark } from '../test/factories';
import type { Workspace } from '../domain/types';
import {
  CloudConflictError,
  StaleConflictError,
  SyncEngine,
  type CloudGateway,
  type PullPageInput,
  type PushInput,
  type PushResult,
} from './syncEngine';
import type { PullPage } from './pullProtocol';
import {
  clearOfflineData,
  countPending,
  getConflict,
  getSyncMetadata,
  listAllConflicts,
  listConflicts,
  listOperations,
  saveConflict,
  updateOperation,
} from './offlineDb';
import { clearPullStaging, getPullSession } from './pullStaging';

function toPages(
  workspace: Workspace,
  snapshot = 'snap-A',
): Omit<PullPage, 'pageIndex' | 'next' | 'done'>[] {
  return [
    {
      snapshot,
      revision: workspace.revision,
      group: 'meta',
      meta: {
        settings: {
          passThreshold: null,
          overallWeighting: 'equal',
          strengthThreshold: 70,
          supportThreshold: 40,
          targetThreshold: 60,
          lockTimeoutMinutes: 15,
        },
      },
    },
    {
      snapshot,
      revision: workspace.revision,
      group: 'structure',
      structure: {
        years: workspace.academicYears,
        terms: workspace.terms,
        classes: workspace.classes,
      },
    },
    { snapshot, revision: workspace.revision, group: 'learners', learners: workspace.learners },
    { snapshot, revision: workspace.revision, group: 'schemes', schemes: workspace.schemes },
    {
      snapshot,
      revision: workspace.revision,
      group: 'subjects',
      subjects: workspace.subjects.map((subject) => ({ ...subject, weight: null })),
    },
    {
      snapshot,
      revision: workspace.revision,
      group: 'marks',
      marks: Object.entries(workspace.marks).map(([id, mark]) => ({ id, ...mark })),
    },
    {
      snapshot,
      revision: workspace.revision,
      group: 'finalizations',
      finalizations: Object.values(workspace.finalizations),
    },
  ];
}

type Script = (input: PullPageInput, call: number) => PullPage | Error;

class ScriptedGateway implements CloudGateway {
  calls: PullPageInput[] = [];
  applied: string[] = [];
  handler: Script = () => new Error('no script');
  async push(input: PushInput): Promise<PushResult> {
    if (this.applied.includes(input.operationId)) {
      return { duplicate: true, status: 'applied', serverRevision: 1 };
    }
    this.applied.push(input.operationId);
    return { duplicate: false, status: 'applied', serverRevision: 1 };
  }
  async pullPage(input: PullPageInput): Promise<PullPage> {
    this.calls.push(input);
    const result = this.handler(input, this.calls.length - 1);
    if (result instanceof Error) throw result;
    return result;
  }
}

function pageAt(pages: Omit<PullPage, 'pageIndex' | 'next' | 'done'>[], index: number): PullPage {
  return {
    ...pages[index],
    pageIndex: index,
    next: index === pages.length - 1 ? null : `token-${index + 1}`,
    done: index === pages.length - 1,
  };
}

async function engineWith(
  gateway: CloudGateway,
  onRemote?: (workspace: Workspace, operations: unknown[], forceCloud?: Set<string>) => void,
) {
  const engine = new SyncEngine({
    gateway,
    autoSchedule: false,
    onRemoteWorkspace: (workspace, operations, forceCloud) =>
      onRemote?.(workspace, operations, forceCloud),
  });
  await engine.initialize();
  return engine;
}

async function queueThree(engine: SyncEngine) {
  let workspace = makeWorkspace({ learnerNames: ['A', 'B'] });
  for (let index = 0; index < 3; index += 1) {
    const next = structuredClone(workspace);
    next.settings.strengthThreshold += 1;
    await engine.enqueueWorkspace(workspace, next);
    workspace = next;
  }
  expect(await countPending()).toBe(3);
}

beforeEach(async () => {
  await clearOfflineData();
  await clearPullStaging();
});

describe('staged workspace pull', () => {
  it('keeps all three pending operations after a mid-pull failure and resumes', async () => {
    const remote = makeWorkspace({ learnerNames: ['A', 'B', 'Cloud Only'] });
    setMark(remote, 'learner_1', 'c_test1', 12);
    const pages = toPages(remote);
    const gateway = new ScriptedGateway();
    let failNext = true;
    gateway.handler = (_input, call) => {
      if (call === 0) return pageAt(pages, 0);
      if (failNext) {
        failNext = false;
        return new Error('return value invalid: Object has too many fields');
      }
      return pageAt(pages, call - 1);
    };
    let promoted: Workspace | null = null;
    let promotedOps = 0;
    const engine = await engineWith(gateway, (workspace, operations) => {
      promoted = workspace;
      promotedOps = operations.length;
    });
    await queueThree(engine);

    await expect(engine.pullNow({ force: true })).rejects.toThrow(/too many fields/);
    expect(await countPending()).toBe(3);
    expect(promoted).toBeNull();
    expect(engine.getState().pullStatus).toBe('failed');
    expect(engine.getState().pullSessionId).not.toBeNull();
    expect(engine.getState().error).toMatch(/pending changes have been preserved/);

    await engine.pullNow({ force: true });
    expect(promoted).not.toBeNull();
    expect(promotedOps).toBe(3);
    expect(await countPending()).toBe(3);
    expect(engine.getState().pullStatus).toBe('complete');
    expect(engine.getState().pendingCount).toBe(3);
    engine.dispose();
  });

  it('does not remove a conflicting operation when Use cloud copy fails', async () => {
    const gateway = new ScriptedGateway();
    gateway.handler = () => new Error('return value invalid: Object has too many fields');
    const engine = await engineWith(gateway);
    await queueThree(engine);
    const operation = (await listOperations())[0];
    await updateOperation(operation.operationId, { status: 'conflict' });
    await saveConflict({
      operationId: operation.operationId,
      localWorkspaceJson: operation.workspaceJson,
      serverRevision: 1,
      detectedAt: new Date().toISOString(),
    });

    await expect(engine.resolveConflict(operation.operationId, 'use-server')).rejects.toThrow(
      /too many fields/,
    );
    const after = await listOperations();
    expect(after.some((row) => row.operationId === operation.operationId)).toBe(true);
    expect(after.find((row) => row.operationId === operation.operationId)?.status).toBe('conflict');
    engine.dispose();
  });

  it('rejects a repeated page and never promotes a partial workspace', async () => {
    const remote = makeWorkspace({ learnerNames: ['A'] });
    const pages = toPages(remote);
    const gateway = new ScriptedGateway();
    gateway.handler = (_input, call) => pageAt(pages, call === 0 ? 0 : 0);
    let promoted = false;
    const engine = await engineWith(gateway, () => {
      promoted = true;
    });
    await expect(engine.pullNow()).rejects.toThrow(/page 0 but page 1 was expected/);
    expect(promoted).toBe(false);
    expect(engine.getState().pullStatus).toBe('failed');
    engine.dispose();
  });

  it('restarts once when the snapshot changed during pagination', async () => {
    const remote = makeWorkspace({ learnerNames: ['A'] });
    const pages = toPages(remote, 'snap-A');
    const fresh = toPages(remote, 'snap-B');
    const gateway = new ScriptedGateway();
    gateway.handler = (_input, call) => {
      if (call === 0) return pageAt(pages, 0);
      if (call === 1) return new Error('SNAPSHOT_STALE: The school records changed.');
      return pageAt(fresh, call - 2);
    };
    let promoted = false;
    const engine = await engineWith(gateway, () => {
      promoted = true;
    });
    await engine.pullNow();
    expect(promoted).toBe(true);
    expect(gateway.calls[2]).toMatchObject({ token: null, snapshot: null });
    expect(engine.getState().pullStatus).toBe('complete');
    engine.dispose();
  });

  it('resumes after a simulated browser restart without losing staged pages', async () => {
    const remote = makeWorkspace({ learnerNames: ['A', 'B'] });
    const pages = toPages(remote);
    const gateway = new ScriptedGateway();
    let firstRun = true;
    gateway.handler = (_input, call) => {
      if (firstRun && call >= 1) {
        firstRun = false;
        return new Error('return value invalid: Object has too many fields');
      }
      return pageAt(pages, firstRun ? call : call - 1);
    };
    const first = await engineWith(gateway);
    await queueThree(first);
    await expect(first.pullNow({ force: true })).rejects.toThrow(/too many fields/);
    first.dispose();

    let promotedOps = 0;
    // No initialize() here: it would start pushing pending work, which is
    // correct in the app but would race this preservation assertion.
    const second = new SyncEngine({
      gateway,
      autoSchedule: false,
      onRemoteWorkspace: (_workspace, operations) => {
        promotedOps = operations.length;
      },
    });
    const meta = await getSyncMetadata();
    expect(await getPullSession(meta.clientId)).toBeDefined();
    await second.pullNow({ force: true });
    expect(promotedOps).toBe(3);
    expect(await countPending()).toBe(3);
    expect(second.getState().pullStatus).toBe('complete');
    second.dispose();
  });

  it('keeps the staged download and pending work when promotion hits a quota failure', async () => {
    const remote = makeWorkspace({ learnerNames: ['A'] });
    const pages = toPages(remote);
    const gateway = new ScriptedGateway();
    gateway.handler = (_input, call) => pageAt(pages, call);
    let failPromotion = true;
    const engine = await engineWith(gateway, () => {
      if (failPromotion) {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
    });
    await queueThree(engine);
    await expect(engine.pullNow({ force: true })).rejects.toThrow(/Quota exceeded/);
    expect(await countPending()).toBe(3);
    expect(engine.getState().pullSessionId).not.toBeNull();
    expect(engine.getState().pullStatus).toBe('failed');

    failPromotion = false;
    await engine.pullNow({ force: true });
    expect(engine.getState().pullStatus).toBe('complete');
    expect(await countPending()).toBe(3);
    engine.dispose();
  });

  it('restarts safely on an expired cursor', async () => {
    const remote = makeWorkspace({ learnerNames: ['A'] });
    const pages = toPages(remote);
    const gateway = new ScriptedGateway();
    gateway.handler = (_input, call) => {
      if (call === 0) return pageAt(pages, 0);
      if (call === 1) return new Error('INVALID_CURSOR: The pull cursor is not valid.');
      return pageAt(pages, call - 2);
    };
    let promoted = false;
    const engine = await engineWith(gateway, () => {
      promoted = true;
    });
    await engine.pullNow();
    expect(promoted).toBe(true);
    expect(gateway.calls[2]).toMatchObject({ token: null, snapshot: null });
    engine.dispose();
  });

  it('applies the chosen cloud value and removes the operation only after a successful pull', async () => {
    const remote = makeWorkspace({ learnerNames: ['A'] });
    setMark(remote, 'learner_1', 'c_test1', 18);
    const pages = toPages(remote);
    const gateway = new ScriptedGateway();
    gateway.handler = (_input, call) => pageAt(pages, call);
    let forceCloud: Set<string> | undefined;
    const engine = await engineWith(gateway, (_workspace, _operations, keys) => {
      forceCloud = keys;
    });
    const local = makeWorkspace({ learnerNames: ['A'] });
    const changed = structuredClone(local);
    setMark(changed, 'learner_1', 'c_test1', 10);
    await engine.enqueueWorkspace(local, changed);
    const operation = (await listOperations())[0];
    await updateOperation(operation.operationId, { status: 'conflict' });
    await saveConflict({
      operationId: operation.operationId,
      localWorkspaceJson: operation.workspaceJson,
      serverRevision: 5,
      detectedAt: new Date().toISOString(),
    });

    await engine.resolveConflict(operation.operationId, 'use-server');
    expect(forceCloud?.has('mark:subject_1::learner_1::c_test1')).toBe(true);
    expect((await listOperations()).some((row) => row.operationId === operation.operationId)).toBe(
      false,
    );
    engine.dispose();
  });

  it('does not duplicate a push when the same sync is repeated', async () => {
    const gateway = new ScriptedGateway();
    gateway.handler = () => new Error('not used');
    const engine = await engineWith(gateway);
    await queueThree(engine);
    await engine.syncNow();
    await engine.syncNow();
    expect(gateway.applied).toHaveLength(3);
    expect(await countPending()).toBe(0);
    engine.dispose();
  });

  it('loads a conflict comparison from the cloud without promoting it', async () => {
    const base = makeWorkspace({ learnerNames: ['A'] });
    setMark(base, 'learner_1', 'c_test1', 5);
    const local = structuredClone(base);
    setMark(local, 'learner_1', 'c_test1', 10);
    const remote = structuredClone(base);
    setMark(remote, 'learner_1', 'c_test1', 18);
    remote.revision = 4;
    const pages = toPages(remote);
    const gateway = new ScriptedGateway();
    gateway.handler = (_input, call) => pageAt(pages, call);
    let promoted = false;
    const engine = await engineWith(gateway, () => {
      promoted = true;
    });
    await engine.enqueueWorkspace(base, local);
    const operation = (await listOperations())[0];
    await updateOperation(operation.operationId, { status: 'conflict' });
    await saveConflict({
      operationId: operation.operationId,
      localWorkspaceJson: operation.workspaceJson,
      ...(operation.baseWorkspaceJson ? { baseWorkspaceJson: operation.baseWorkspaceJson } : {}),
      serverRevision: 4,
      baseRevision: operation.baseRevision,
      changes: operation.changes,
      detectedAt: new Date().toISOString(),
    });

    const review = await engine.loadConflictReview(operation.operationId);
    expect(promoted).toBe(false);
    expect(review.baseAvailable).toBe(true);
    expect(review.serverSnapshotRevision).toBe(4);
    const value = review.records[0].fields.find((field) => field.key === 'value');
    expect(value).toMatchObject({ base: '5', local: '10', cloud: '18' });
    expect((await getConflict(operation.operationId))?.serverSnapshotRevision).toBe(4);
    engine.dispose();
  });

  it('reports an auth-caused cloud load failure in the conflict review', async () => {
    const { CloudAuthError: AuthError } = await import('./syncEngine');
    const gateway = new ScriptedGateway();
    gateway.handler = () => new AuthError('Sign in with Google to use cloud sync.');
    const engine = await engineWith(gateway);
    await queueThree(engine);
    const operation = (await listOperations())[0];
    await updateOperation(operation.operationId, { status: 'conflict' });
    await saveConflict({
      operationId: operation.operationId,
      localWorkspaceJson: operation.workspaceJson,
      serverRevision: 5,
      detectedAt: new Date().toISOString(),
    });
    const review = await engine.loadConflictReview(operation.operationId);
    expect(review.hasCloudVersion).toBe(false);
    expect(review.cloudUnavailableReason).toBe('auth-required');
    expect(review.explanation).toMatch(/not signed in/i);
    engine.dispose();
  });

  it('keep-local resolves only after the cloud acknowledges the push', async () => {
    const gateway = new ScriptedGateway();
    let pushes = 0;
    let conflictOperationId = '';
    gateway.push = async (input) => {
      pushes += 1;
      if (input.operationId !== conflictOperationId) throw new Error('network unavailable');
      return { duplicate: false, status: 'applied', serverRevision: 6 };
    };
    const engine = await engineWith(gateway);
    await queueThree(engine);
    const [first, second] = await listOperations();
    conflictOperationId = first.operationId;
    await updateOperation(first.operationId, { status: 'conflict' });
    await saveConflict({
      operationId: first.operationId,
      localWorkspaceJson: first.workspaceJson,
      serverRevision: 5,
      detectedAt: new Date().toISOString(),
    });

    await engine.resolveConflict(first.operationId, 'keep-local');
    expect((await listOperations()).some((row) => row.operationId === first.operationId)).toBe(
      false,
    );
    const kept = (await listAllConflicts()).find((row) => row.operationId === first.operationId);
    expect(kept?.resolution).toBe('keep-local');
    expect(kept?.resolvedServerRevision).toBe(6);
    // Unrelated queued operations survive (rebased, not deleted).
    expect((await listOperations()).some((row) => row.operationId === second.operationId)).toBe(
      true,
    );
    expect(pushes).toBeGreaterThan(0);

    await expect(engine.resolveConflict(first.operationId, 'keep-local')).rejects.toBeInstanceOf(
      StaleConflictError,
    );
    engine.dispose();
  });

  it('keep-local keeps the conflict visible when the push fails', async () => {
    const gateway = new ScriptedGateway();
    gateway.push = async () => {
      throw new Error('network unavailable');
    };
    const engine = await engineWith(gateway);
    await queueThree(engine);
    const operation = (await listOperations())[0];
    await updateOperation(operation.operationId, { status: 'conflict' });
    await saveConflict({
      operationId: operation.operationId,
      localWorkspaceJson: operation.workspaceJson,
      serverRevision: 5,
      detectedAt: new Date().toISOString(),
    });

    await expect(engine.resolveConflict(operation.operationId, 'keep-local')).rejects.toThrow(
      /network unavailable/,
    );
    expect(await listConflicts()).toHaveLength(1);
    expect((await getConflict(operation.operationId))?.resolvedAt).toBeUndefined();
    expect((await listOperations()).some((row) => row.operationId === operation.operationId)).toBe(
      true,
    );
    engine.dispose();
  });

  it('rejects a stale keep-local choice without touching the operation', async () => {
    const gateway = new ScriptedGateway();
    const engine = await engineWith(gateway);
    await queueThree(engine);
    const operation = (await listOperations())[0];
    await updateOperation(operation.operationId, { status: 'conflict' });
    await saveConflict({
      operationId: operation.operationId,
      localWorkspaceJson: operation.workspaceJson,
      serverRevision: 5,
      detectedAt: new Date().toISOString(),
    });

    await expect(
      engine.resolveConflict(operation.operationId, 'keep-local', {
        localFingerprint: 'stale-fingerprint',
      }),
    ).rejects.toBeInstanceOf(StaleConflictError);
    expect(await listConflicts()).toHaveLength(1);
    expect(
      (await listOperations()).find((row) => row.operationId === operation.operationId)?.status,
    ).toBe('conflict');
    engine.dispose();
  });

  it('use-server rejects when the cloud moved after the comparison loaded', async () => {
    const remote = makeWorkspace({ learnerNames: ['A'] });
    setMark(remote, 'learner_1', 'c_test1', 18);
    remote.revision = 7;
    const pages = toPages(remote);
    const gateway = new ScriptedGateway();
    gateway.handler = (_input, call) => pageAt(pages, call);
    let promoted = false;
    const engine = await engineWith(gateway, () => {
      promoted = true;
    });
    await queueThree(engine);
    const operation = (await listOperations())[0];
    await updateOperation(operation.operationId, { status: 'conflict' });
    await saveConflict({
      operationId: operation.operationId,
      localWorkspaceJson: operation.workspaceJson,
      serverRevision: 5,
      serverSnapshotRevision: 5,
      detectedAt: new Date().toISOString(),
    });

    await expect(
      engine.resolveConflict(operation.operationId, 'use-server', {
        serverSnapshotRevision: 5,
      }),
    ).rejects.toBeInstanceOf(StaleConflictError);
    expect(promoted).toBe(false);
    expect(await listConflicts()).toHaveLength(1);
    expect((await getConflict(operation.operationId))?.serverSnapshotRevision).toBe(7);
    expect((await listOperations()).some((row) => row.operationId === operation.operationId)).toBe(
      true,
    );
    engine.dispose();
  });

  it('does not claim a fully successful sync while a conflict is unresolved', async () => {
    const remote = makeWorkspace({ learnerNames: ['A'] });
    const pages = toPages(remote);
    const gateway = new ScriptedGateway();
    gateway.handler = (_input, call) => pageAt(pages, call);
    const engine = await engineWith(gateway);
    await queueThree(engine);
    const operation = (await listOperations())[0];
    await updateOperation(operation.operationId, { status: 'conflict' });
    await saveConflict({
      operationId: operation.operationId,
      localWorkspaceJson: operation.workspaceJson,
      serverRevision: 5,
      detectedAt: new Date().toISOString(),
    });

    await engine.pullNow({ force: true });
    expect(engine.getState().lastPulledAt).not.toBeNull();
    expect(engine.getState().lastFullySyncedAt).toBeNull();
    expect(engine.getState().conflictCount).toBe(1);
    expect(engine.getState().status).toBe('conflict');
    engine.dispose();
  });

  it('retains a conflict when another device changed the cloud copy', async () => {
    const gateway = new ScriptedGateway();
    gateway.handler = () => new Error('not used');
    gateway.push = async () => {
      throw new CloudConflictError('Cloud changed.', 9);
    };
    const engine = await engineWith(gateway);
    await queueThree(engine);
    await engine.syncNow();
    expect(engine.getState().conflictCount).toBe(1);
    expect(await countPending()).toBe(2);
    engine.dispose();
  });
});
