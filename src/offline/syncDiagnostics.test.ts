import { describe, expect, it } from 'vitest';
import { buildSyncDiagnostic } from './syncDiagnostics';
import type { CollabOperation, CollabOutboxRecord, OutboxOperation, SyncConflict } from './types';

function snapshotOp(id: string, status: OutboxOperation['status']): OutboxOperation {
  return {
    operationId: id,
    clientId: 'device_test',
    baseRevision: 1,
    workspaceJson: '{"secret":"SHOULD-NOT-APPEAR"}',
    changes: [],
    status,
    retryCount: 0,
    createdAt: '2026-12-15T10:00:00.000Z',
    updatedAt: '2026-12-15T10:00:00.000Z',
  };
}

function collabRow(id: string, status: CollabOutboxRecord['status']): CollabOutboxRecord {
  const payload: CollabOperation = {
    entityType: 'mark',
    operationId: id,
    classId: 'class_1',
    entityId: 'subject_1::learner_SECRET::c1',
    action: 'upsert',
    subjectClientId: 'subject_1',
    learnerClientId: 'learner_SECRET',
    componentClientId: 'c1',
    value: 17,
    baseValue: null,
  };
  return {
    operationId: id,
    payload,
    status,
    retryCount: 0,
    createdAt: '2026-12-15T11:00:00.000Z',
    updatedAt: '2026-12-15T11:00:00.000Z',
  };
}

describe('buildSyncDiagnostic', () => {
  it('counts both queues separately and never includes payload values', () => {
    const conflict: SyncConflict = {
      operationId: 'op-conflict',
      localWorkspaceJson: '{"secret":"SHOULD-NOT-APPEAR"}',
      serverRevision: 4,
      detectedAt: '2026-12-15T12:00:00.000Z',
      changes: [
        { entityType: 'finalization', entityId: 'final_subject_subject_1', action: 'create' },
      ],
    };
    const report = buildSyncDiagnostic({
      exportedAt: '2026-12-15T13:00:00.000Z',
      googleStatus: 'signed-out',
      snapshotOperations: [snapshotOp('op-1', 'conflict'), snapshotOp('op-1', 'pending')],
      collaborationOperations: [collabRow('c-1', 'pending'), collabRow('c-2', 'failed')].map(
        (row) => ({
          operationId: row.operationId,
          status: row.status,
          createdAt: row.createdAt,
          entityType: row.payload.entityType,
        }),
      ),
      conflicts: [conflict],
      serverRevision: 4,
      lastPulledAt: null,
      lastPushedAt: null,
      lastFullySyncedAt: null,
    });
    expect(report.queues.snapshotOutbox).toMatchObject({ total: 2, duplicateOperationIds: 1 });
    expect(report.queues.collaborationOutbox).toMatchObject({
      total: 2,
      byEntityType: { mark: 2 },
      byStatus: { pending: 1, failed: 1 },
    });
    expect(report.conflicts.unresolved).toBe(1);
    expect(report.conflicts.unresolvedRecords[0].records[0].entityType).toBe('finalization');
    const text = JSON.stringify(report);
    expect(text).not.toContain('SHOULD-NOT-APPEAR');
    expect(text).not.toContain('learner_SECRET');
    expect(text).not.toContain('17');
  });
});
