import { openDB, type DBSchema } from 'idb';
import type {
  AppLockRecord,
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
  security: { key: string; value: AppLockRecord };
}

const DB_NAME = 'masba-offline';
const DB_VERSION = 1;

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
    },
  });
}

function newClientId(): string {
  return `device_${crypto.randomUUID()}`;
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
  await database.put('outbox', operation);
}

export async function listOperations(status?: OutboxStatus): Promise<OutboxOperation[]> {
  const database = await db();
  const rows = status
    ? await database.getAllFromIndex('outbox', 'by-status', status)
    : await database.getAll('outbox');
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function updateOperation(
  operationId: string,
  patch: Partial<OutboxOperation>,
): Promise<OutboxOperation | null> {
  const database = await db();
  const existing = await database.get('outbox', operationId);
  if (!existing) return null;
  const next = { ...existing, ...patch, updatedAt: new Date().toISOString() };
  await database.put('outbox', next);
  return next;
}

export async function deleteOperation(operationId: string): Promise<void> {
  const database = await db();
  await database.delete('outbox', operationId);
}

export async function countPending(): Promise<number> {
  const database = await db();
  const rows = await database.getAll('outbox');
  return rows.filter((row) => row.status !== 'conflict').length;
}

export async function saveConflict(conflict: SyncConflict): Promise<void> {
  const database = await db();
  await database.put('conflicts', conflict);
}

export async function getConflict(operationId: string): Promise<SyncConflict | undefined> {
  const database = await db();
  return database.get('conflicts', operationId);
}

export async function listConflicts(): Promise<SyncConflict[]> {
  const database = await db();
  const rows = await database.getAll('conflicts');
  return rows.filter((row) => !row.resolvedAt);
}

export async function resolveConflictRecord(
  operationId: string,
  resolution: 'keep-local' | 'use-server',
): Promise<void> {
  const database = await db();
  const existing = await database.get('conflicts', operationId);
  if (!existing) return;
  await database.put('conflicts', {
    ...existing,
    resolvedAt: new Date().toISOString(),
    resolution,
  });
}

export async function getAppLock(): Promise<AppLockRecord | undefined> {
  const database = await db();
  return database.get('security', 'appLock');
}

export async function setAppLock(record: AppLockRecord): Promise<void> {
  const database = await db();
  await database.put('security', record);
}

export async function clearOfflineData(): Promise<void> {
  const database = await db();
  await Promise.all([
    database.clear('outbox'),
    database.clear('conflicts'),
    database.clear('meta'),
    database.clear('security'),
  ]);
}
