import { openDB, type DBSchema } from 'idb';
import { decryptString, encryptString, getVaultKey, isEncrypted, VaultLockedError } from './crypto';
import type {
  AppLockRecord,
  VaultRecord,
  CollabOperation,
  CollabOutboxRecord,
  OutboxOperation,
  OutboxStatus,
  SyncConflict,
  SyncMetadata,
} from './types';

interface MasbaOfflineDB extends DBSchema {
  outbox: {
    key: string;
    value: OutboxOperation;
    indexes: { 'by-status': string; 'by-created': string };
  };
  meta: { key: string; value: SyncMetadata };
  conflicts: {
    key: string;
    value: SyncConflict;
    indexes: { 'by-resolved': string };
  };
  security: { key: string; value: AppLockRecord | VaultRecord };
  collabOutbox: {
    key: string;
    value: CollabOutboxRow;
    indexes: { 'by-status': string; 'by-created': string };
  };
}

interface CollabOutboxRow extends Omit<CollabOutboxRecord, 'payload'> {
  payloadJson: string;
}

const DB_NAME = 'masba-offline';
// v3 repairs installs that reached v2 before the collaboration store existed.
const DB_VERSION = 3;

function db() {
  return openDB<MasbaOfflineDB>(DB_NAME, DB_VERSION, {
    upgrade(database) {
      if (!database.objectStoreNames.contains('outbox')) {
        const outbox = database.createObjectStore('outbox', { keyPath: 'operationId' });
        outbox.createIndex('by-status', 'status');
        outbox.createIndex('by-created', 'createdAt');
      }
      if (!database.objectStoreNames.contains('meta')) {
        database.createObjectStore('meta', { keyPath: 'key' });
      }
      if (!database.objectStoreNames.contains('conflicts')) {
        const conflicts = database.createObjectStore('conflicts', { keyPath: 'operationId' });
        conflicts.createIndex('by-resolved', 'resolvedAt');
      }
      if (!database.objectStoreNames.contains('security')) {
        database.createObjectStore('security', { keyPath: 'key' });
      }
      if (!database.objectStoreNames.contains('collabOutbox')) {
        const collab = database.createObjectStore('collabOutbox', { keyPath: 'operationId' });
        collab.createIndex('by-status', 'status');
        collab.createIndex('by-created', 'createdAt');
      }
    },
  });
}

function newClientId(): string {
  return `device_${crypto.randomUUID()}`;
}

type SensitiveField =
  | 'workspaceJson'
  | 'baseWorkspaceJson'
  | 'localWorkspaceJson'
  | 'serverWorkspaceJson'
  | 'payloadJson';
const SENSITIVE_FIELDS: SensitiveField[] = [
  'workspaceJson',
  'baseWorkspaceJson',
  'localWorkspaceJson',
  'serverWorkspaceJson',
  'payloadJson',
];

async function seal<T extends object>(row: T): Promise<T> {
  if (!getVaultKey()) return row;
  const next = { ...row } as Record<string, unknown>;
  for (const field of SENSITIVE_FIELDS) {
    if (typeof next[field] === 'string') next[field] = await encryptString(next[field] as string);
  }
  return next as T;
}

async function unseal<T extends object>(
  row: T,
  store: 'outbox' | 'conflicts' | 'collabOutbox',
): Promise<T> {
  const next = { ...row } as Record<string, unknown>;
  let migrate = false;
  for (const field of SENSITIVE_FIELDS) {
    const value = next[field];
    if (typeof value !== 'string' || value.length === 0) continue;
    if (isEncrypted(value)) {
      if (!getVaultKey()) throw new VaultLockedError();
      next[field] = await decryptString(value);
    } else if (getVaultKey()) {
      migrate = true;
    }
  }
  if (migrate) {
    const database = await db();
    await database.put(
      store,
      (await seal(next)) as unknown as OutboxOperation & SyncConflict & CollabOutboxRow,
    );
  }
  return next as T;
}

export async function getSyncMetadata(): Promise<SyncMetadata> {
  const database = await db();
  const existing = await database.get('meta', 'sync');
  if (existing) return existing;
  const meta: SyncMetadata = {
    key: 'sync',
    clientId: newClientId(),
    serverRevision: 0,
    lastSyncedAt: null,
    lastAttemptAt: null,
  };
  await database.put('meta', meta);
  return meta;
}

export async function setSyncMetadata(meta: SyncMetadata): Promise<void> {
  const database = await db();
  await database.put('meta', meta);
}

export async function enqueueOperation(operation: OutboxOperation): Promise<void> {
  const database = await db();
  await database.put('outbox', await seal(operation));
}

export async function listOperations(status?: OutboxStatus): Promise<OutboxOperation[]> {
  const database = await db();
  const rows = status
    ? await database.getAllFromIndex('outbox', 'by-status', status)
    : await database.getAll('outbox');
  const plain = await Promise.all(rows.map((row) => unseal(row, 'outbox')));
  return plain.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function updateOperation(
  operationId: string,
  patch: Partial<OutboxOperation>,
): Promise<OutboxOperation | null> {
  const database = await db();
  const stored = await database.get('outbox', operationId);
  if (!stored) return null;
  const existing = await unseal(stored, 'outbox');
  const next = { ...existing, ...patch, updatedAt: new Date().toISOString() };
  await database.put('outbox', await seal(next));
  return next;
}

export async function deleteOperation(operationId: string): Promise<void> {
  const database = await db();
  await database.delete('outbox', operationId);
}

export async function countPending(): Promise<number> {
  const database = await db();
  const rows = await database.getAll('outbox');
  return rows.filter((row) => row.status !== 'conflict' && row.status !== 'permission-required')
    .length;
}

export async function countPermissionRequired(): Promise<number> {
  const database = await db();
  const rows = await database.getAll('outbox');
  return rows.filter((row) => row.status === 'permission-required').length;
}

export async function saveConflict(conflict: SyncConflict): Promise<void> {
  const database = await db();
  await database.put('conflicts', await seal(conflict));
}

export async function getConflict(operationId: string): Promise<SyncConflict | undefined> {
  const database = await db();
  const stored = await database.get('conflicts', operationId);
  return stored ? unseal(stored, 'conflicts') : undefined;
}

/** Removes one conflict record (used only by targeted local cleanup). */
export async function deleteConflictRecord(operationId: string): Promise<void> {
  const database = await db();
  await database.delete('conflicts', operationId);
}

/** Every conflict record, including resolved ones kept for recovery. */
export async function listAllConflicts(): Promise<SyncConflict[]> {
  const database = await db();
  const rows = await database.getAll('conflicts');
  const plain = await Promise.all(rows.map((row) => unseal(row, 'conflicts')));
  return plain.sort((a, b) => b.detectedAt.localeCompare(a.detectedAt));
}

export async function listConflicts(): Promise<SyncConflict[]> {
  return (await listAllConflicts()).filter((row) => !row.resolvedAt);
}

export async function resolveConflictRecord(
  operationId: string,
  resolution: 'keep-local' | 'use-server',
  acknowledgement?: { serverRevision?: number; resolvedByClientId?: string },
): Promise<boolean> {
  const database = await db();
  const stored = await database.get('conflicts', operationId);
  if (!stored) return false;
  const existing = await unseal(stored, 'conflicts');
  if (existing.resolvedAt) return false;
  await database.put(
    'conflicts',
    await seal({
      ...existing,
      resolvedAt: new Date().toISOString(),
      resolution,
      resolutionId: existing.resolutionId ?? `resolution_${operationId}`,
      resolvedServerRevision: acknowledgement?.serverRevision ?? existing.resolvedServerRevision,
      resolvedByClientId: acknowledgement?.resolvedByClientId ?? existing.resolvedByClientId,
    }),
  );
  return true;
}

export async function getAppLock(): Promise<AppLockRecord | undefined> {
  const database = await db();
  return (await database.get('security', 'appLock')) as AppLockRecord | undefined;
}

export async function setAppLock(record: AppLockRecord): Promise<void> {
  const database = await db();
  await database.put('security', record);
}

export async function getVault(): Promise<VaultRecord | undefined> {
  return (await db()).get('security', 'vault') as Promise<VaultRecord | undefined>;
}

export async function setVault(record: VaultRecord): Promise<void> {
  await (await db()).put('security', record);
}

export async function deleteVault(): Promise<void> {
  await (await db()).delete('security', 'vault');
}

function toCollabRecord(row: CollabOutboxRow): CollabOutboxRecord {
  const { payloadJson, ...rest } = row;
  try {
    return { ...rest, payload: JSON.parse(payloadJson) as CollabOperation };
  } catch {
    // A malformed stored payload must not make the whole queue unreadable.
    // The engine parks it as rejected for review without sending it.
    return {
      ...rest,
      payload: {
        entityType: 'invalid',
        operationId: row.operationId,
      } as unknown as CollabOperation,
    };
  }
}

export async function enqueueCollabOperation(record: CollabOutboxRecord): Promise<void> {
  const { payload, ...rest } = record;
  const row: CollabOutboxRow = { ...rest, payloadJson: JSON.stringify(payload) };
  await (await db()).put('collabOutbox', await seal(row));
}

/**
 * Writes a batch of queued collaboration operations in ONE IndexedDB
 * transaction. Either every operation is durable or none is.
 */
export async function enqueueCollabOperations(records: CollabOutboxRecord[]): Promise<void> {
  if (records.length === 0) return;
  const database = await db();
  const rows: CollabOutboxRow[] = [];
  for (const record of records) {
    const { payload, ...rest } = record;
    rows.push(await seal({ ...rest, payloadJson: JSON.stringify(payload) }));
  }
  const tx = database.transaction('collabOutbox', 'readwrite');
  for (const row of rows) void tx.store.put(row);
  await tx.done;
}

export async function deleteCollabOperations(operationIds: string[]): Promise<void> {
  if (operationIds.length === 0) return;
  const database = await db();
  const tx = database.transaction('collabOutbox', 'readwrite');
  for (const id of operationIds) void tx.store.delete(id);
  await tx.done;
}

export async function listCollabOperations(status?: OutboxStatus): Promise<CollabOutboxRecord[]> {
  const database = await db();
  const rows = status
    ? await database.getAllFromIndex('collabOutbox', 'by-status', status)
    : await database.getAll('collabOutbox');
  const plain = await Promise.all(rows.map((row) => unseal(row, 'collabOutbox')));
  return plain.map(toCollabRecord).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function updateCollabOperation(
  operationId: string,
  patch: Partial<Omit<CollabOutboxRecord, 'operationId' | 'payload'>>,
): Promise<CollabOutboxRecord | null> {
  const database = await db();
  const stored = await database.get('collabOutbox', operationId);
  if (!stored) return null;
  const existing = toCollabRecord(await unseal(stored, 'collabOutbox'));
  const next: CollabOutboxRecord = {
    ...existing,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  const { payload, ...rest } = next;
  await database.put(
    'collabOutbox',
    await seal({ ...rest, payloadJson: JSON.stringify(payload) } as CollabOutboxRow),
  );
  return next;
}

/** Rewrites a queued mark operation to start from a newly acknowledged value. */
export async function rebaseCollabMark(
  operationId: string,
  baseValue: number | null,
): Promise<void> {
  const database = await db();
  const stored = await database.get('collabOutbox', operationId);
  if (!stored) return;
  const existing = toCollabRecord(await unseal(stored, 'collabOutbox'));
  if (existing.payload.entityType !== 'mark') return;
  existing.payload.baseValue = baseValue;
  const { payload, ...rest } = existing;
  await database.put(
    'collabOutbox',
    await seal({
      ...rest,
      updatedAt: new Date().toISOString(),
      payloadJson: JSON.stringify(payload),
    } as CollabOutboxRow),
  );
}

export async function deleteCollabOperation(operationId: string): Promise<void> {
  await (await db()).delete('collabOutbox', operationId);
}

export async function countCollabPending(): Promise<number> {
  const rows = await listCollabOperations();
  return rows.filter((row) => row.status !== 'conflict' && row.status !== 'rejected').length;
}

export async function clearOfflineData(): Promise<void> {
  const database = await db();
  await Promise.all([
    database.clear('outbox'),
    database.clear('conflicts'),
    database.clear('meta'),
    database.clear('security'),
    database.clear('collabOutbox'),
  ]);
}
