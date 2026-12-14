import type { Workspace } from '../domain/types';
import { normalizeWorkspace } from './seed';
import {
  decryptJson,
  encryptJson,
  getVaultKey,
  isEncrypted,
  VaultLockedError,
} from '../offline/crypto';
import { ConflictError, type SaveResult, type WorkspaceRepository } from './repository';

const DB_NAME = 'masba';
const DB_VERSION = 1;
const STORE = 'kv';
const WORKSPACE_KEY = 'workspace';
const PENDING_KEY = 'pending';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open local storage.'));
  });
}

const SENSITIVE_KEYS = new Set([WORKSPACE_KEY, PENDING_KEY, 'recovery']);

/**
 * Reads a value, transparently decrypting it. A plaintext value left by an
 * earlier version is re-encrypted on read when the vault is unlocked, so an
 * interrupted migration never loses pending edits.
 */
async function get<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  const raw = await new Promise<unknown>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
  });
  if (raw === undefined) return undefined;
  if (isEncrypted(raw)) {
    if (!getVaultKey()) throw new VaultLockedError();
    return decryptJson<T>(raw as string);
  }
  const value = raw as T;
  if (SENSITIVE_KEYS.has(key) && getVaultKey()) await put(key, value);
  return value;
}

async function put(key: string, value: unknown): Promise<void> {
  const stored = SENSITIVE_KEYS.has(key) && getVaultKey() ? await encryptJson(value) : value;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(stored, key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

async function remove(key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

export interface PendingSnapshot {
  workspace: Workspace;
  baseRevision: number;
  savedAt: string;
}

/**
 * Device-local repository. This is the development/offline adapter; it is not
 * a substitute for the teacher's Google Drive in production.
 */
export class LocalRepository implements WorkspaceRepository {
  readonly kind = 'local' as const;

  async load(): Promise<Workspace | null> {
    const stored = await get<Workspace>(WORKSPACE_KEY);
    return stored ? normalizeWorkspace(stored) : null;
  }

  async save(workspace: Workspace, baseRevision: number): Promise<SaveResult> {
    const stored = await get<Workspace>(WORKSPACE_KEY);
    const storedRevision = stored?.revision ?? 0;
    if (storedRevision !== baseRevision) {
      throw new ConflictError(
        'This workspace was changed in another tab or device.',
        storedRevision,
        baseRevision,
      );
    }
    const revision = baseRevision + 1;
    const savedAt = new Date().toISOString();
    await put(WORKSPACE_KEY, { ...workspace, revision, updatedAt: savedAt });
    return { revision, savedAt };
  }

  async cachePending(snapshot: PendingSnapshot): Promise<void> {
    await put(PENDING_KEY, snapshot);
  }

  async readPending(): Promise<PendingSnapshot | undefined> {
    return get<PendingSnapshot>(PENDING_KEY);
  }

  async clearPending(): Promise<void> {
    await remove(PENDING_KEY);
  }

  async replace(workspace: Workspace): Promise<void> {
    await put(WORKSPACE_KEY, workspace);
  }

  async cacheRecovery(workspace: Workspace): Promise<void> {
    await put('recovery', workspace);
  }

  async readRecovery(): Promise<Workspace | undefined> {
    return get<Workspace>('recovery');
  }

  async clearAll(): Promise<void> {
    await remove(WORKSPACE_KEY);
    await remove(PENDING_KEY);
    await remove('recovery');
  }
}

/** Re-encrypts any plaintext records left by an older version. */
export async function migrateLocalDataToVault(): Promise<void> {
  if (!getVaultKey()) throw new VaultLockedError();
  for (const key of SENSITIVE_KEYS) await get(key);
}
