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
import { clearOfflineData, listConflicts } from './offlineDb';
import type { PullPage } from './pullProtocol';

class FakeGateway implements CloudGateway {
  serverRevision = 0;
  applied: string[] = [];
  failNext: Error | null = null;

  async push(input: PushInput): Promise<PushResult> {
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
