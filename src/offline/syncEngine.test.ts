import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorkspace, makeLearner } from '../test/factories';
import { diffWorkspace } from './diff';
import {
  CloudAuthError,
  CloudConflictError,
  CloudTransientError,
  SyncEngine,
  type CloudGateway,
  type PullPageInput,
  type PushInput,
  type PushResult,
} from './syncEngine';
import { clearOfflineData, listConflicts, listOperations } from './offlineDb';
import { CollabEngine } from './collabEngine';
import type { CollabGateway } from '../cloud/collabGateway';
import type { PullPage } from './pullProtocol';

class FakeGateway implements CloudGateway {
  serverRevision = 0;
  applied: string[] = [];
  pushCalls = 0;
  failNext: Error | null = null;

  async push(input: PushInput): Promise<PushResult> {
    this.pushCalls += 1;
    if (this.failNext) {
      const error = this.failNext;
      this.failNext = null;
      throw error;
    }
    if (this.applied.includes(input.operationId)) {
      return { duplicate: true, status: 'applied', serverRevision: this.serverRevision };
    }
    if (input.baseRevision !== this.serverRevision) {
      throw new CloudConflictError('Cloud changed.', this.serverRevision);
    }
    this.applied.push(input.operationId);
    this.serverRevision += 1;
    return { duplicate: false, status: 'applied', serverRevision: this.serverRevision };
  }

  async pullPage(input: PullPageInput): Promise<PullPage> {
    this.lastPull = input;
    return {
      snapshot: 'snapshot',
      revision: this.serverRevision,
      group: 'meta',
      pageIndex: 0,
      next: null,
      done: true,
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
    };
  }

  lastPull: PullPageInput | null = null;
}

async function newEngine(gateway: CloudGateway | null = new FakeGateway()) {
  const engine = new SyncEngine({ gateway, autoSchedule: false });
  await engine.initialize();
  return engine;
}

beforeEach(async () => {
  await clearOfflineData();
});

describe('workspace diff tracking', () => {
  it('records creates, updates and deletes without embedding learner names', () => {
    const previous = makeWorkspace({ learnerNames: ['A'] });
    const next = structuredClone(previous);
    next.learners.push(makeLearner('learner_2', 'B'));
    next.learners[0].fullName = 'A renamed';
    const changes = diffWorkspace(previous, next);
    expect(changes).toContainEqual({
      entityType: 'learner',
      entityId: 'learner_2',
      action: 'create',
    });
    expect(changes).toContainEqual({
      entityType: 'learner',
      entityId: 'learner_1',
      action: 'update',
    });
    expect(JSON.stringify(changes)).not.toContain('A renamed');

    const deleted = structuredClone(next);
    deleted.learners = deleted.learners.filter((learner) => learner.id !== 'learner_2');
    expect(diffWorkspace(next, deleted)).toContainEqual({
      entityType: 'learner',
      entityId: 'learner_2',
      action: 'delete',
    });
  });
});

describe('offline sync engine', () => {
  it('reports local-only when no cloud gateway is configured', async () => {
    const engine = await newEngine(null);
    expect(engine.getState().status).toBe('local-only');
    engine.dispose();
  });

  it('queues once, pushes once, and does not duplicate on replay', async () => {
    const gateway = new FakeGateway();
    const engine = await newEngine(gateway);
    const previous = makeWorkspace({ learnerNames: ['A'] });
    const next = structuredClone(previous);
    next.learners.push(makeLearner('learner_2', 'B'));

    const operation = await engine.enqueueWorkspace(previous, next);
    expect(operation).not.toBeNull();
    expect(engine.getState().pendingCount).toBe(1);
    await engine.syncNow();
    expect(gateway.applied).toEqual([operation!.operationId]);
    expect(engine.getState().serverRevision).toBe(1);
    expect(engine.getState().pendingCount).toBe(0);

    await engine.syncNow();
    expect(gateway.applied).toHaveLength(1);
    engine.dispose();
  });

  it('detects a revision conflict and resolves it without silent overwrite', async () => {
    const gateway = new FakeGateway();
    const engine = await newEngine(gateway);
    const previous = makeWorkspace({ learnerNames: ['A'] });
    const next = structuredClone(previous);
    next.learners[0].fullName = 'Changed locally';
    const operation = await engine.enqueueWorkspace(previous, next);

    gateway.serverRevision = 5;
    await engine.syncNow();
    expect(engine.getState().status).toBe('conflict');
    const conflicts = await listConflicts();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].serverRevision).toBe(5);

    await engine.resolveConflict(operation!.operationId, 'keep-local');
    expect(gateway.applied).toContain(operation!.operationId);
    expect(engine.getState().serverRevision).toBe(6);
    engine.dispose();
  });

  it('keeps a failed operation queued and retries after a transient error', async () => {
    const gateway = new FakeGateway();
    const engine = await newEngine(gateway);
    const previous = makeWorkspace({ learnerNames: ['A'] });
    const next = structuredClone(previous);
    next.learners[0].fullName = 'Changed locally';
    await engine.enqueueWorkspace(previous, next);

    gateway.failNext = new CloudTransientError('Network unavailable.');
    await engine.syncNow();
    expect(engine.getState().status).toBe('error');
    expect(engine.getState().pendingCount).toBe(1);

    await engine.retryNow();
    expect(engine.getState().pendingCount).toBe(0);
    expect(gateway.applied).toHaveLength(1);
    engine.dispose();
  });

  it('surfaces an expired authorization instead of retrying blindly', async () => {
    const gateway = new FakeGateway();
    const engine = await newEngine(gateway);
    const previous = makeWorkspace({ learnerNames: ['A'] });
    const next = structuredClone(previous);
    next.learners[0].fullName = 'Changed locally';
    await engine.enqueueWorkspace(previous, next);

    gateway.failNext = new CloudAuthError();
    await engine.syncNow();
    expect(engine.getState().status).toBe('auth-required');
    expect(engine.getState().pendingCount).toBe(1);
    engine.dispose();
  });
});

describe('role-aware whole-workspace snapshot protection', () => {
  it('parks a Subject Teacher snapshot locally without calling the server', async () => {
    const gateway = new FakeGateway();
    const engine = new SyncEngine({
      gateway,
      autoSchedule: false,
      classRoles: async () => ({ class_1: 'subject_teacher' }),
    });
    await engine.initialize();
    const previous = makeWorkspace({ learnerNames: ['A'] });
    const next = structuredClone(previous);
    next.learners[0].fullName = 'Changed locally';
    await engine.enqueueWorkspace(previous, next);
    await engine.syncNow();
    expect(gateway.pushCalls).toBe(0);
    expect(gateway.applied).toHaveLength(0);
    expect(engine.getState().status).toBe('permission-required');
    expect(engine.getState().permissionRequiredCount).toBe(1);
    expect(engine.getState().pendingCount).toBe(0);
    const rows = await listOperations();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe('permission-required');
    expect(rows[0]!.blockedReason).toBe('class-teacher-required');
    // The snapshot content is untouched on this device.
    expect(rows[0]!.workspaceJson).toContain('Changed locally');
    engine.dispose();
  });

  it('parks a server-forbidden snapshot once and never retries it automatically', async () => {
    const gateway = new FakeGateway();
    const engine = new SyncEngine({ gateway, autoSchedule: false });
    await engine.initialize();
    const previous = makeWorkspace({ learnerNames: ['A'] });
    const next = structuredClone(previous);
    next.learners[0].fullName = 'Changed locally';
    await engine.enqueueWorkspace(previous, next);
    gateway.failNext = new Error('FORBIDDEN: only the Class Teacher can replace this workspace.');
    await engine.syncNow();
    expect(gateway.pushCalls).toBe(1);
    expect(engine.getState().status).toBe('permission-required');
    expect(engine.getState().permissionRequiredCount).toBe(1);
    await engine.syncNow();
    await engine.retryNow();
    expect(gateway.pushCalls).toBe(1);
    expect(engine.getState().permissionRequiredCount).toBe(1);
    engine.dispose();
  });

  it('allows an authorised Class Teacher snapshot and blocks a Viewer', async () => {
    const gateway = new FakeGateway();
    const teacherEngine = new SyncEngine({
      gateway,
      autoSchedule: false,
      classRoles: async () => ({ class_1: 'class_teacher' }),
    });
    await teacherEngine.initialize();
    const previous = makeWorkspace({ learnerNames: ['A'] });
    const next = structuredClone(previous);
    next.learners[0].fullName = 'Changed locally';
    await teacherEngine.enqueueWorkspace(previous, next);
    await teacherEngine.syncNow();
    expect(gateway.pushCalls).toBe(1);
    expect(teacherEngine.getState().pendingCount).toBe(0);
    teacherEngine.dispose();
    await clearOfflineData();

    const viewerGateway = new FakeGateway();
    const viewerEngine = new SyncEngine({
      gateway: viewerGateway,
      autoSchedule: false,
      classRoles: async () => ({ class_1: 'viewer' }),
    });
    await viewerEngine.initialize();
    await viewerEngine.enqueueWorkspace(previous, next);
    await viewerEngine.syncNow();
    expect(viewerGateway.pushCalls).toBe(0);
    expect(viewerEngine.getState().permissionRequiredCount).toBe(1);
    viewerEngine.dispose();
  });

  it('does not replace the workspace automatically after refresh or reconnect', async () => {
    const gateway = new FakeGateway();
    const first = new SyncEngine({ gateway, autoSchedule: false });
    await first.initialize();
    const previous = makeWorkspace({ learnerNames: ['A'] });
    const next = structuredClone(previous);
    next.learners[0].fullName = 'Changed locally';
    await first.enqueueWorkspace(previous, next);
    first.dispose();

    const reopened = new SyncEngine({
      gateway,
      autoSchedule: false,
      classRoles: async () => ({ class_1: 'class_teacher' }),
    });
    await reopened.initialize();
    await Promise.resolve();
    expect(gateway.pushCalls).toBe(0);
    expect(reopened.getState().status).toBe('pending');
    window.dispatchEvent(new Event('online'));
    await Promise.resolve();
    expect(gateway.pushCalls).toBe(0);
    // An explicit teacher action still uploads an authorised snapshot.
    await reopened.syncNow();
    expect(gateway.pushCalls).toBe(1);
    reopened.dispose();
  });

  it('releases a parked snapshot only after an explicit permission recheck', async () => {
    const gateway = new FakeGateway();
    let role: 'subject_teacher' | 'class_teacher' = 'subject_teacher';
    const engine = new SyncEngine({
      gateway,
      autoSchedule: false,
      classRoles: async () => ({ class_1: role }),
    });
    await engine.initialize();
    const previous = makeWorkspace({ learnerNames: ['A'] });
    const next = structuredClone(previous);
    next.learners[0].fullName = 'Changed locally';
    await engine.enqueueWorkspace(previous, next);
    await engine.syncNow();
    expect(engine.getState().permissionRequiredCount).toBe(1);
    role = 'class_teacher';
    const released = await engine.recheckPermissionRequired();
    expect(released).toBe(1);
    expect(gateway.pushCalls).toBe(1);
    expect(engine.getState().permissionRequiredCount).toBe(0);
    engine.dispose();
  });

  it('keeps single-record collaboration sync working while a snapshot is blocked', async () => {
    const gateway = new FakeGateway();
    const engine = new SyncEngine({
      gateway,
      autoSchedule: false,
      classRoles: async () => ({ class_1: 'subject_teacher' }),
    });
    await engine.initialize();
    const previous = makeWorkspace({ learnerNames: ['A'] });
    const next = structuredClone(previous);
    next.learners[0].fullName = 'Changed locally';
    await engine.enqueueWorkspace(previous, next);
    await engine.syncNow();
    expect(engine.getState().permissionRequiredCount).toBe(1);

    const applied: string[] = [];
    const collabGateway = {
      async apply(operations: { operationId: string }[]) {
        return operations.map((operation) => {
          applied.push(operation.operationId);
          return {
            operationId: operation.operationId,
            entityType: 'mark',
            entityId: 'subject_1::learner_1::c1',
            status: 'applied' as const,
            serverRevision: 1,
            changed: true,
          };
        });
      },
    } as unknown as CollabGateway;
    const collab = new CollabEngine({ gateway: collabGateway, autoSchedule: false });
    await collab.initialize();
    await collab.enqueue([
      {
        entityType: 'mark',
        operationId: 'mark-op-1',
        classId: 'class_1',
        entityId: 'subject_1::learner_1::c1',
        action: 'upsert',
        subjectClientId: 'subject_1',
        learnerClientId: 'learner_1',
        componentClientId: 'c1',
        value: 12,
        baseValue: null,
      },
    ]);
    await collab.syncNow();
    expect(applied).toEqual(['mark-op-1']);
    expect(collab.getState().pendingCount).toBe(0);
    expect(engine.getState().permissionRequiredCount).toBe(1);
    collab.dispose();
    engine.dispose();
  });
});
