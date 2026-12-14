import { openDB, type DBSchema } from 'idb';
import { decryptString, encryptString, getVaultKey, isEncrypted, VaultLockedError } from './crypto';
import type {
  AppLockRecord,
  VaultRecord,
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

type SensitiveField = 'workspaceJson' | 'localWorkspaceJson' | 'serverWorkspaceJson';
const SENSITIVE_FIELDS: SensitiveField[] = [
  'workspaceJson',
  'localWorkspaceJson',
  'serverWorkspaceJson',
];

async function seal<T extends object>(row: T): Promise<T> {
  if (!getVaultKey()) return row;
  const next = { ...row } as Record<string, unknown>;
  for (const field of SENSITIVE_FIELDS) {
    if (typeof next[field] === 'string') next[field] = await encryptString(next[field] as string);
  }
  return next as T;
}

async function unseal<T extends object>(row: T, store: 'outbox' | 'conflicts'): Promise<T> {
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
    await database.put(store, (await seal(next)) as unknown as OutboxOperation & SyncConflict);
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
  return rows.filter((row) => row.status !== 'conflict').length;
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

export async function listConflicts(): Promise<SyncConflict[]> {
  const database = await db();
  const rows = await database.getAll('conflicts');
  const plain = await Promise.all(rows.map((row) => unseal(row, 'conflicts')));
  return plain.filter((row) => !row.resolvedAt);
}

export async function resolveConflictRecord(
  operationId: string,
  resolution: 'keep-local' | 'use-server',
): Promise<void> {
  const database = await db();
  const stored = await database.get('conflicts', operationId);
  if (!stored) return;
  const existing = await unseal(stored, 'conflicts');
  await database.put(
    'conflicts',
    await seal({
      ...existing,
      resolvedAt: new Date().toISOString(),
      resolution,
    }),
  );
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

export async function clearOfflineData(): Promise<void> {
  const database = await db();
  await Promise.all([
    database.clear('outbox'),
    database.clear('conflicts'),
    database.clear('meta'),
    database.clear('security'),
  ]);
}
