import {
  getSyncMetadata,
  listAllConflicts,
  listCollabOperations,
  listOperations,
} from './offlineDb';
import { getGoogleAuthStatus } from '../cloud/googleIdentity';
import type { OutboxOperation, SyncConflict } from './types';

/**
 * Redacted sync diagnostic for the owner's device. Counts, types, statuses,
 * timestamps and record IDs only — never learner names, marks, payloads,
 * tokens, passphrases or vault material.
 */

export interface QueueSummary {
  store: string;
  total: number;
  byStatus: Record<string, number>;
  byEntityType: Record<string, number>;
  byClassId: Record<string, number>;
  duplicateOperationIds: number;
  invalidOperations: number;
  oldestAt: string | null;
  newestAt: string | null;
}

function summarise(
  store: string,
  rows: {
    operationId: string;
    status: string;
    createdAt: string;
    entityType?: string;
    classId?: string;
  }[],
): QueueSummary {
  const byStatus: Record<string, number> = {};
  const byEntityType: Record<string, number> = {};
  const byClassId: Record<string, number> = {};
  const seen = new Set<string>();
  let duplicates = 0;
  let invalid = 0;
  let oldestAt: string | null = null;
  let newestAt: string | null = null;
  for (const row of rows) {
    byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
    if (row.entityType) byEntityType[row.entityType] = (byEntityType[row.entityType] ?? 0) + 1;
    if (row.classId) byClassId[row.classId] = (byClassId[row.classId] ?? 0) + 1;
    if (!row.operationId) invalid += 1;
    else if (seen.has(row.operationId)) duplicates += 1;
    else seen.add(row.operationId);
    if (row.createdAt) {
      if (!oldestAt || row.createdAt < oldestAt) oldestAt = row.createdAt;
      if (!newestAt || row.createdAt > newestAt) newestAt = row.createdAt;
    }
  }
  return {
    store,
    total: rows.length,
    byStatus,
    byEntityType,
    byClassId,
    duplicateOperationIds: duplicates,
    invalidOperations: invalid,
    oldestAt,
    newestAt,
  };
}

export interface SyncDiagnosticReport {
  application: 'MaSBA-sync-diagnostic';
  formatVersion: 1;
  exportedAt: string;
  authentication: { googleStatus: string };
  workspaceRevision: number;
  queues: {
    snapshotOutbox: QueueSummary;
    collaborationOutbox: QueueSummary;
  };
  conflicts: {
    unresolved: number;
    resolvedKept: number;
    unresolvedRecords: {
      operationId: string;
      serverRevision: number;
      detectedAt: string;
      records: { entityType: string; entityId: string; action: string }[];
    }[];
  };
  syncMetadata: {
    serverRevision: number;
    lastPulledAt: string | null;
    lastPushedAt: string | null;
    lastFullySyncedAt: string | null;
  };
}

export function buildSyncDiagnostic(input: {
  exportedAt: string;
  googleStatus: string;
  snapshotOperations: OutboxOperation[];
  collaborationOperations: {
    operationId: string;
    status: string;
    createdAt: string;
    entityType: string;
    classId?: string;
  }[];
  conflicts: SyncConflict[];
  serverRevision: number;
  lastPulledAt: string | null;
  lastPushedAt: string | null;
  lastFullySyncedAt: string | null;
}): SyncDiagnosticReport {
  const unresolved = input.conflicts.filter((row) => !row.resolvedAt);
  return {
    application: 'MaSBA-sync-diagnostic',
    formatVersion: 1,
    exportedAt: input.exportedAt,
    authentication: { googleStatus: input.googleStatus },
    workspaceRevision: input.serverRevision,
    queues: {
      snapshotOutbox: summarise(
        'masba-offline/outbox',
        input.snapshotOperations.map((row) => ({
          operationId: row.operationId,
          status: row.status,
          createdAt: row.createdAt,
        })),
      ),
      collaborationOutbox: summarise('masba-offline/collabOutbox', input.collaborationOperations),
    },
    conflicts: {
      unresolved: unresolved.length,
      resolvedKept: input.conflicts.length - unresolved.length,
      unresolvedRecords: unresolved.map((row) => ({
        operationId: row.operationId,
        serverRevision: row.serverRevision,
        detectedAt: row.detectedAt,
        records: (row.changes ?? []).map((change) => ({
          entityType: change.entityType,
          entityId: change.entityId,
          action: change.action,
        })),
      })),
    },
    syncMetadata: {
      serverRevision: input.serverRevision,
      lastPulledAt: input.lastPulledAt,
      lastPushedAt: input.lastPushedAt,
      lastFullySyncedAt: input.lastFullySyncedAt,
    },
  };
}

export async function collectSyncDiagnostic(): Promise<SyncDiagnosticReport> {
  const [meta, snapshotOperations, collabRows, conflicts] = await Promise.all([
    getSyncMetadata(),
    listOperations(),
    listCollabOperations(),
    listAllConflicts(),
  ]);
  return buildSyncDiagnostic({
    exportedAt: new Date().toISOString(),
    googleStatus: getGoogleAuthStatus(),
    snapshotOperations,
    collaborationOperations: collabRows.map((row) => ({
      operationId: row.operationId,
      status: row.status,
      createdAt: row.createdAt,
      entityType: row.payload.entityType,
      classId: row.payload.classId,
    })),
    conflicts,
    serverRevision: meta.serverRevision,
    lastPulledAt: meta.lastPulledAt ?? null,
    lastPushedAt: meta.lastPushedAt ?? null,
    lastFullySyncedAt: meta.lastFullySyncedAt ?? null,
  });
}

export function syncDiagnosticFileName(now = new Date()): string {
  return `masba-sync-diagnostic-${now.toISOString().slice(0, 10)}.json`;
}
