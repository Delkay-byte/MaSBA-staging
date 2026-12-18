import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CollabGateway } from '../cloud/collabGateway';
import { CollabEngine } from './collabEngine';
import { clearOfflineData, listCollabOperations } from './offlineDb';
import { CloudAuthError } from './syncEngine';
import type { CollabApplyResult, CollabOperation, MarkCollabOperation } from './types';

function markOp(operationId: string, value: number, baseValue: number | null): MarkCollabOperation {
  return {
    entityType: 'mark',
    operationId,
    classId: 'class_1',
    entityId: 'subject_1::learner_1::c1',
    action: 'upsert',
    subjectClientId: 'subject_1',
    learnerClientId: 'learner_1',
    componentClientId: 'c1',
    value,
    baseValue,
  };
}

function gateway(
  apply: (operations: CollabOperation[]) => Promise<CollabApplyResult[]>,
): CollabGateway {
  return {
    bootstrap: vi.fn(async () => undefined),
    apply: vi.fn(apply),
    classes: vi.fn(async () => []),
    progress: vi.fn(async () => ({
      classId: 'class_1',
      learnerCount: 0,
      subjects: [],
      overallFinalized: false,
    })),
    revoke: vi.fn(async () => undefined),
    invitations: vi.fn(async () => []),
    accept: vi.fn(async () => 'class_1'),
    members: vi.fn(async () => []),
    invite: vi.fn(async () => 'invitation'),
    assignTeacher: vi.fn(async () => undefined),
    notifications: vi.fn(async () => []),
    me: vi.fn(async () => null),
    messages: vi.fn(async () => []),
    sendMessage: vi.fn(async () => 'message'),
    handovers: vi.fn(async () => []),
    initiateHandover: vi.fn(async () => 'handover'),
    acceptHandover: vi.fn(async () => 'class_1'),
    cancelHandover: vi.fn(async () => undefined),
    finalizeSubject: vi.fn(async () => undefined),
    finalizeOverall: vi.fn(async () => undefined),
    reopenFinalization: vi.fn(async () => undefined),
    reserveAdmissionNumbers: vi.fn(async () => ({
      admissionNumbers: ['KCS-20261217-0001'],
      prefix: 'KCS',
      dateKey: '20261217',
    })),
  };
}

function applied(op: CollabOperation): CollabApplyResult {
  return {
    operationId: op.operationId,
    entityType: op.entityType,
    entityId: op.entityId,
    status: 'applied',
    serverRevision: 1,
    changed: true,
  };
}

beforeEach(async () => {
  await clearOfflineData();
});

describe('incremental collaboration engine', () => {
  it('sends queued operations and removes acknowledged ones', async () => {
    const engine = new CollabEngine({
      gateway: gateway(async (ops) => ops.map(applied)),
      autoSchedule: false,
    });
    await engine.initialize();
    await engine.enqueue([markOp('op-1', 10, null)]);
    await engine.syncNow();
    expect(await listCollabOperations()).toHaveLength(0);
    expect(engine.getState().status).toBe('synced');
  });

  it('keeps a conflicting edit and records the server value', async () => {
    const engine = new CollabEngine({
      gateway: gateway(async (ops) =>
        ops.map((op) => ({
          ...applied(op),
          status: 'conflict' as const,
          changed: false,
          currentValue: 14,
          message: 'Changed elsewhere.',
        })),
      ),
      autoSchedule: false,
    });
    await engine.initialize();
    await engine.enqueue([markOp('op-2', 10, 8)]);
    await engine.syncNow();
    const rows = await listCollabOperations();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe('conflict');
    expect(rows[0]!.currentValue).toBe(14);
    expect(engine.getState().conflictCount).toBe(1);
  });

  it('rebases a conflict onto the server value when the teacher keeps local', async () => {
    const calls: number[][] = [];
    let conflictSent = false;
    const engine = new CollabEngine({
      gateway: gateway(async (ops) => {
        calls.push(ops.map((op) => (op.entityType === 'mark' ? (op.baseValue ?? -1) : -2)));
        if (!conflictSent) {
          conflictSent = true;
          return ops.map((op) => ({
            ...applied(op),
            status: 'conflict' as const,
            changed: false,
            currentValue: 14,
          }));
        }
        return ops.map(applied);
      }),
      autoSchedule: false,
    });
    await engine.initialize();
    await engine.enqueue([markOp('op-3', 10, 8)]);
    await engine.syncNow();
    const [conflict] = await listCollabOperations();
    await engine.resolve(conflict!.operationId, 'keep-local');
    expect(calls[1]).toEqual([14]);
    expect(await listCollabOperations()).toHaveLength(0);
  });

  it('discards exactly one rejected operation and never touches local records', async () => {
    const onServerValue = vi.fn();
    const apply = vi.fn(async (ops: CollabOperation[]) =>
      ops.map((op) => ({
        ...applied(op),
        status: 'rejected' as const,
        changed: false,
        message: 'Value rejected by the server.',
      })),
    );
    const engine = new CollabEngine({
      gateway: gateway(apply),
      onServerValue,
      autoSchedule: false,
    });
    await engine.initialize();
    await engine.enqueue([markOp('op-reject-1', 10, null), markOp('op-reject-2', 10, null)]);
    await engine.syncNow();
    expect((await listCollabOperations()).filter((row) => row.status === 'rejected')).toHaveLength(
      2,
    );

    await engine.resolve('op-reject-1', 'use-server');
    const remaining = await listCollabOperations();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.operationId).toBe('op-reject-2');
    expect(remaining[0]!.status).toBe('rejected');
    expect(onServerValue).not.toHaveBeenCalled();
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('adopts the server value only for a conflict resolution', async () => {
    const onServerValue = vi.fn();
    const engine = new CollabEngine({
      gateway: gateway(async (ops) =>
        ops.map((op) => ({
          ...applied(op),
          status: 'conflict' as const,
          changed: false,
          currentValue: 6,
        })),
      ),
      onServerValue,
      autoSchedule: false,
    });
    await engine.initialize();
    await engine.enqueue([markOp('op-4', 10, 8)]);
    await engine.syncNow();
    await engine.resolve('op-4', 'use-server');
    expect(onServerValue).toHaveBeenCalledTimes(1);
    expect(onServerValue.mock.calls[0]![1]).toBe(6);
  });

  it('retains a rejected operation for review after revocation', async () => {
    const engine = new CollabEngine({
      gateway: gateway(async (ops) =>
        ops.map((op) => ({
          ...applied(op),
          status: 'rejected' as const,
          changed: false,
          message: 'You are not assigned to this subject.',
        })),
      ),
      autoSchedule: false,
    });
    await engine.initialize();
    await engine.enqueue([markOp('op-5', 10, null)]);
    await engine.syncNow();
    const rows = await listCollabOperations();
    expect(rows[0]!.status).toBe('rejected');
    expect(rows[0]!.lastError).toMatch(/not assigned/);
    expect(engine.getState().rejectedCount).toBe(1);
  });

  it('keeps queued work when authentication expires', async () => {
    const engine = new CollabEngine({
      gateway: gateway(async () => {
        throw new CloudAuthError('Sign in again.');
      }),
      autoSchedule: false,
    });
    await engine.initialize();
    await engine.enqueue([markOp('op-6', 10, null)]);
    await engine.syncNow();
    expect(engine.getState().status).toBe('auth-required');
    expect(await listCollabOperations()).toHaveLength(1);
  });

  it('sends a large queue in bounded batches instead of one oversized request', async () => {
    const batchSizes: number[] = [];
    const engine = new CollabEngine({
      gateway: gateway(async (ops) => {
        batchSizes.push(ops.length);
        return ops.map(applied);
      }),
      autoSchedule: false,
    });
    await engine.initialize();
    await engine.enqueue(
      Array.from({ length: 250 }, (_, index) => markOp(`op-big-${index}`, 10, null)),
    );
    await engine.syncNow();
    expect(batchSizes).toEqual([100, 100, 50]);
    expect(await listCollabOperations()).toHaveLength(0);
    expect(engine.getState().pendingCount).toBe(0);
    // 250 sequential fake-IndexedDB writes exceed the default 5s on slow CI.
  }, 30_000);

  it('stops at an auth failure mid-queue and preserves every unsent operation', async () => {
    let calls = 0;
    const engine = new CollabEngine({
      gateway: gateway(async (ops) => {
        calls += 1;
        if (calls === 2) throw new CloudAuthError('Session expired.');
        return ops.map(applied);
      }),
      autoSchedule: false,
    });
    await engine.initialize();
    await engine.enqueue(
      Array.from({ length: 250 }, (_, index) => markOp(`op-auth-${index}`, 10, null)),
    );
    await engine.syncNow();
    expect(calls).toBe(2);
    expect(engine.getState().status).toBe('auth-required');
    expect(await listCollabOperations()).toHaveLength(150);
  }, 30_000);

  it('starts processing queued work on initialize without waiting for a new edit', async () => {
    const apply = vi.fn(async (ops: CollabOperation[]) => ops.map(applied));
    const engine = new CollabEngine({ gateway: gateway(apply), autoSchedule: false });
    await engine.initialize();
    await engine.enqueue([markOp('op-startup', 10, null)]);
    // No explicit syncNow and no new edit: a fresh engine over the same
    // stored queue must begin on initialize (auth permitting).
    const restarted = new CollabEngine({ gateway: gateway(apply), autoSchedule: false });
    await restarted.initialize();
    await vi.waitFor(() => expect(apply).toHaveBeenCalled());
    await vi.waitFor(async () => expect(await listCollabOperations()).toHaveLength(0));
  });

  it('parks malformed rows as rejected without sending them or their batch mates', async () => {
    const apply = vi.fn(async (ops: CollabOperation[]) => {
      expect(ops).toHaveLength(1);
      return ops.map(applied);
    });
    const engine = new CollabEngine({ gateway: gateway(apply), autoSchedule: false });
    await engine.initialize();
    await engine.enqueue([
      { ...markOp('op-invalid', 10, null), entityType: 'bogus' } as unknown as MarkCollabOperation,
      markOp('op-valid', 10, null),
    ]);
    await engine.syncNow();
    const rows = await listCollabOperations();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.operationId).toBe('op-invalid');
    expect(rows[0]!.status).toBe('rejected');
    expect(engine.getState().rejectedCount).toBe(1);
  });

  it('reschedules retryable work instead of stalling after backoff', async () => {
    let calls = 0;
    const engine = new CollabEngine({
      gateway: gateway(async (ops) => {
        calls += 1;
        if (calls === 1) throw new Error('network unavailable');
        return ops.map(applied);
      }),
      autoSchedule: true,
    });
    await engine.initialize();
    await engine.enqueue([markOp('op-retry', 10, null)]);
    await engine.syncNow();
    expect(await listCollabOperations()).toHaveLength(1);
    await vi.waitFor(() => expect(calls).toBeGreaterThan(1), { timeout: 8000 });
    await vi.waitFor(async () => expect(await listCollabOperations()).toHaveLength(0), {
      timeout: 8000,
    });
    engine.dispose();
    // Real-timer backoff waits (2s backoff + 5s retry wake-up) need headroom.
  }, 20_000);

  it('pauses a large pre-existing backlog until the teacher explicitly syncs', async () => {
    localStorage.removeItem('masba.collab.backlogApproved');
    const apply = vi.fn(async (ops: CollabOperation[]) => ops.map(applied));
    const seeder = new CollabEngine({ gateway: gateway(apply), autoSchedule: false });
    await seeder.initialize();
    await seeder.enqueue(
      Array.from({ length: 25 }, (_, index) => markOp(`op-backlog-${index}`, 10, null)),
    );
    expect(apply).not.toHaveBeenCalled();

    const restarted = new CollabEngine({ gateway: gateway(apply), autoSchedule: false });
    await restarted.initialize();
    expect(restarted.getState().backlogPaused).toBe(true);
    expect(apply).not.toHaveBeenCalled();
    expect(await listCollabOperations()).toHaveLength(25);

    await restarted.syncNow();
    await vi.waitFor(async () => expect(await listCollabOperations()).toHaveLength(0));
    expect(restarted.getState().backlogPaused).toBe(false);
    expect(localStorage.getItem('masba.collab.backlogApproved')).toBe('1');
  }, 30_000);

  it('does not duplicate replayed operation IDs', async () => {
    const seen = new Set<string>();
    const engine = new CollabEngine({
      gateway: gateway(async (ops) =>
        ops.map((op) => {
          if (seen.has(op.operationId)) {
            return { ...applied(op), status: 'duplicate' as const, changed: false };
          }
          seen.add(op.operationId);
          return applied(op);
        }),
      ),
      autoSchedule: false,
    });
    await engine.initialize();
    await engine.enqueue([markOp('op-7', 10, null)]);
    await engine.syncNow();
    await engine.enqueue([markOp('op-7', 10, null)]);
    await engine.syncNow();
    expect(await listCollabOperations()).toHaveLength(0);
  });
});
