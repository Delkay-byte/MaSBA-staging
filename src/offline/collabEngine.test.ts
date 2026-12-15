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
    messages: vi.fn(async () => []),
    sendMessage: vi.fn(async () => 'message'),
    handovers: vi.fn(async () => []),
    initiateHandover: vi.fn(async () => 'handover'),
    acceptHandover: vi.fn(async () => 'class_1'),
    cancelHandover: vi.fn(async () => undefined),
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
  });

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
  });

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
