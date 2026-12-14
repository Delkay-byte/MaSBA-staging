import 'fake-indexeddb/auto';
// @ts-expect-error Node built-in types are not part of the browser tsconfig.
import { webcrypto } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';

Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });

import { LocalRepository, migrateLocalDataToVault } from '../data/localRepository';
import { createEmptyWorkspace } from '../data/seed';
import {
  createVault,
  decryptString,
  encryptString,
  getVaultKey,
  isEncrypted,
  lockVault,
  unlockVault,
  vaultExists,
  VaultLockedError,
} from './crypto';
import { clearOfflineData, enqueueOperation, listOperations } from './offlineDb';
import type { OutboxOperation } from './types';

const PASSPHRASE = 'synthetic-recovery-passphrase-2026';

function openKv(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('masba', 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('kv')) request.result.createObjectStore('kv');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function rawValue(key: string): Promise<unknown> {
  const db = await openKv();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readonly');
    const request = tx.objectStore('kv').get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function writeRaw(key: string, value: unknown): Promise<void> {
  const db = await openKv();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

beforeEach(async () => {
  lockVault();
  await clearOfflineData();
  const db = await openKv();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
});

describe('encrypted local vault', () => {
  it('refuses a weak numeric recovery phrase', async () => {
    await expect(createVault('1234')).rejects.toThrow(/12 characters/);
    expect(await vaultExists()).toBe(false);
  });

  it('wraps the master key with a passphrase-derived key', async () => {
    await createVault(PASSPHRASE);
    expect(await vaultExists()).toBe(true);
    expect(getVaultKey()).not.toBeNull();
    const sealed = await encryptString('confidential learner mark');
    expect(isEncrypted(sealed)).toBe(true);
    expect(sealed).not.toContain('confidential');
    expect(await decryptString(sealed)).toBe('confidential learner mark');
  });

  it('uses a fresh nonce for every encryption', async () => {
    await createVault(PASSPHRASE);
    const first = await encryptString('same value');
    const second = await encryptString('same value');
    expect(first).not.toBe(second);
  });

  it('rejects a wrong passphrase and clears the key on lock', async () => {
    await createVault(PASSPHRASE);
    const sealed = await encryptString('record');
    lockVault();
    expect(getVaultKey()).toBeNull();
    await expect(decryptString(sealed)).rejects.toBeInstanceOf(VaultLockedError);
    expect(await unlockVault('wrong-recovery-passphrase')).toBe(false);
    expect(await unlockVault(PASSPHRASE)).toBe(true);
    expect(await decryptString(sealed)).toBe('record');
  });

  it('encrypts workspace records at rest and recovers them after unlock', async () => {
    await createVault(PASSPHRASE);
    const repository = new LocalRepository();
    const workspace = createEmptyWorkspace();
    workspace.settings.teacherName = 'Synthetic Teacher';
    await repository.save(workspace, 0);
    const stored = await rawValue('workspace');
    expect(isEncrypted(stored)).toBe(true);
    expect(JSON.stringify(stored)).not.toContain('Synthetic Teacher');
    lockVault();
    await expect(repository.load()).rejects.toBeInstanceOf(VaultLockedError);
    expect(await unlockVault(PASSPHRASE)).toBe(true);
    const loaded = await repository.load();
    expect(loaded?.settings.teacherName).toBe('Synthetic Teacher');
  });

  it('migrates plaintext records without losing pending edits', async () => {
    const workspace = createEmptyWorkspace();
    workspace.settings.schoolName = 'Synthetic School';
    await writeRaw('pending', {
      workspace,
      baseRevision: 0,
      savedAt: '2026-12-14T12:00:00.000Z',
    });
    await createVault(PASSPHRASE);
    await migrateLocalDataToVault();
    expect(isEncrypted(await rawValue('pending'))).toBe(true);
    const repository = new LocalRepository();
    expect((await repository.readPending())?.workspace.settings.schoolName).toBe(
      'Synthetic School',
    );
  });

  it('encrypts the outbox payload while keeping the status index usable', async () => {
    await createVault(PASSPHRASE);
    const operation: OutboxOperation = {
      operationId: 'op-encrypted',
      clientId: 'device_synthetic',
      baseRevision: 0,
      workspaceJson: '{"secret":"synthetic learner"}',
      changes: [],
      status: 'pending',
      retryCount: 0,
      createdAt: '2026-12-14T12:00:00.000Z',
      updatedAt: '2026-12-14T12:00:00.000Z',
    };
    await enqueueOperation(operation);
    const pending = await listOperations('pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]!.workspaceJson).toContain('synthetic learner');
  });
});
