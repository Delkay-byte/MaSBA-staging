import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeWorkspace, setMark } from '../test/factories';
import type { Workspace } from '../domain/types';
import type { OutboxOperation, SyncConflict, SyncMetadata } from './types';
import { createRecoveryExport, inspectRecoveryExport } from '../domain/recoveryExport';
import { restoreRecoveryExport } from './recoveryRestore';
import { clearOfflineData, listAllConflicts, listOperations } from './offlineDb';

const T = '2026-12-15T10:00:00.000Z';

function operation(index: number): OutboxOperation {
  return {
    operationId: `op-${index}`,
    clientId: 'client-1',
    baseRevision: index,
    workspaceJson: JSON.stringify(makeWorkspace()),
    changes: [{ entityType: 'mark', entityId: `mark-${index}`, action: 'update' }],
    status: index === 2 ? 'conflict' : 'pending',
    retryCount: 0,
    createdAt: T,
    updatedAt: T,
  };
}

function conflict(index: number, resolved: boolean): SyncConflict {
  return {
    operationId: `op-${index}`,
    localWorkspaceJson: JSON.stringify(makeWorkspace()),
    serverRevision: index,
    detectedAt: T,
    ...(resolved ? { resolvedAt: T, resolution: 'use-server' as const } : {}),
  };
}

const metadata: SyncMetadata = {
  key: 'sync',
  clientId: 'client-1',
  serverRevision: 4,
  lastSyncedAt: T,
  lastAttemptAt: T,
};

function syntheticWorkspace(): Workspace {
  const workspace = makeWorkspace({
    learnerNames: ['Synthetic One', 'Synthetic Two'],
    subjects: 2,
  });
  setMark(workspace, 'learner_1', 'c_test1', 10);
  setMark(workspace, 'learner_2', 'c_test1', 15, 'subject_2');
  return workspace;
}

async function syntheticExport() {
  return createRecoveryExport({
    workspace: syntheticWorkspace(),
    operations: [operation(0), operation(1), operation(2)],
    conflicts: [conflict(0, false), conflict(2, true)],
    syncMetadata: metadata,
    release: 'test-release',
    now: T,
  });
}

beforeEach(async () => {
  await clearOfflineData();
});

describe('private recovery export', () => {
  it('is lossless for the workspace, the outbox and resolved conflicts', async () => {
    const file = await syntheticExport();
    expect(file.manifest.counts).toEqual({
      learners: 2,
      marks: 2,
      operations: 3,
      conflicts: 2,
      resolvedConflicts: 1,
      reportFields: 0,
      pendingReportOperations: 0,
      signatures: 0,
      issuedReports: 0,
      issuedPdfArtifactsIncluded: 0,
    });
    expect(file.manifest.includes.reporting).toBe(true);
    expect(file.manifest.includes.credentials).toBe(false);
    const json = JSON.stringify(file);
    expect(json).not.toMatch(/ya29|access_token|refresh_token|passphrase|vaultKey/i);
    expect(file.operations.map((row) => row.operationId)).toEqual(['op-0', 'op-1', 'op-2']);
    expect(file.conflicts.find((row) => row.resolvedAt)?.operationId).toBe('op-2');

    const preview = await inspectRecoveryExport(json);
    expect(preview.ok).toBe(true);
    expect(preview.manifest?.counts.operations).toBe(3);
    expect(preview.warnings.join(' ')).toMatch(/resolved conflict/i);
  });

  it('rejects a tampered file, a foreign file and a schema mismatch', async () => {
    const file = await syntheticExport();
    const tampered = JSON.stringify({
      ...file,
      operations: [...file.operations, operation(9)],
    });
    expect((await inspectRecoveryExport(tampered)).ok).toBe(false);

    const foreign = JSON.stringify({
      manifest: { application: 'MaSBA' },
      workspace: file.workspace,
    });
    expect((await inspectRecoveryExport(foreign)).ok).toBe(false);

    const wrongSchema = JSON.stringify({
      ...file,
      manifest: { ...file.manifest, schemaVersion: 99 },
    });
    const preview = await inspectRecoveryExport(wrongSchema);
    expect(preview.ok).toBe(false);
    expect(preview.errors.join(' ')).toMatch(/schema 99/);
  });

  it('restores the workspace, outbox and conflicts without duplicates', async () => {
    const file = await syntheticExport();
    let restored: Workspace | null = null;
    const first = await restoreRecoveryExport(file, async (workspace) => {
      restored = workspace;
    });
    expect(first).toMatchObject({
      operations: 3,
      conflicts: 2,
      reportFields: 0,
      reportOperations: 0,
      issuedReports: 0,
    });
    expect(restored!.learners).toHaveLength(2);
    expect(await listOperations()).toHaveLength(3);
    expect(await listAllConflicts()).toHaveLength(2);
    expect((await listAllConflicts()).filter((row) => row.resolvedAt)).toHaveLength(1);

    await restoreRecoveryExport(file, async () => {});
    expect(await listOperations()).toHaveLength(3);
    expect(await listAllConflicts()).toHaveLength(2);
  });
});
