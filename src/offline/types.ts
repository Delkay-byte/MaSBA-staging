export interface SyncChange {
  entityType: string;
  entityId: string;
  action: 'create' | 'update' | 'delete';
  summary?: string;
}

export type OutboxStatus = 'pending' | 'sending' | 'failed' | 'conflict';

export interface OutboxOperation {
  operationId: string;
  clientId: string;
  baseRevision: number;
  workspaceJson: string;
  changes: SyncChange[];
  status: OutboxStatus;
  retryCount: number;
  lastError?: string;
  nextAttemptAt?: number;
  createdAt: string;
  updatedAt: string;
}

export interface SyncMetadata {
  key: 'sync';
  clientId: string;
  serverRevision: number;
  lastSyncedAt: string | null;
  lastAttemptAt: string | null;
}

export interface SyncConflict {
  operationId: string;
  localWorkspaceJson: string;
  serverRevision: number;
  serverWorkspaceJson?: string;
  detectedAt: string;
  resolvedAt?: string;
  resolution?: 'keep-local' | 'use-server';
}

export interface VaultRecord {
  key: 'vault';
  version: 1;
  salt: string;
  iterations: number;
  wrappedKey: { iv: string; data: string };
  check: { iv: string; data: string };
  createdAt: string;
}

export interface AppLockRecord {
  key: 'appLock';
  enabled: boolean;
  salt: string;
  verifier: string;
  iterations: number;
  timeoutMinutes: number;
  updatedAt: string;
}

export type SyncStatus =
  | 'local-only'
  | 'idle'
  | 'offline'
  | 'pending'
  | 'syncing'
  | 'synced'
  | 'conflict'
  | 'error'
  | 'auth-required';

export interface SyncState {
  online: boolean;
  status: SyncStatus;
  pendingCount: number;
  conflictCount: number;
  lastSyncedAt: string | null;
  serverRevision: number;
  error: string | null;
}
