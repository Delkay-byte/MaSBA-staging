/**
 * Raw mark-cell drafts. These are written before any mark is parsed or saved,
 * so an incomplete or temporarily invalid value survives a refresh, tab close
 * or device restart. Drafts are encrypted when a recovery vault is unlocked.
 */
import { decryptJson, encryptJson, getVaultKey, isEncrypted, VaultLockedError } from './crypto';

const DB_NAME = 'masba-drafts';
const STORE = 'cells';

export interface CellDraft {
  value: string;
  error?: string;
  /** Stable identity of the cell this draft belongs to. */
  classId?: string;
  termId?: string;
  subjectId?: string;
  learnerId?: string;
  componentId?: string;
  updatedAt?: string;
  /** Operation ID reserved for the next commit attempt of this draft. */
  pendingOperationId?: string;
}

export interface DraftCellIdentity {
  classId: string;
  termId: string;
  subjectId: string;
  learnerId: string;
  componentId: string;
}

/**
 * Stable draft key across class, term, subject, learner and component. The
 * legacy key (`learnerId:componentId`) is still read for upgrades.
 */
export function draftKeyFor(identity: DraftCellIdentity): string {
  return [
    identity.classId,
    identity.termId,
    identity.subjectId,
    identity.learnerId,
    identity.componentId,
  ].join('::');
}

export function legacyDraftKey(learnerId: string, componentId: string): string {
  return `${learnerId}:${componentId}`;
}

interface DraftRecord {
  key: string;
  payload: string;
  updatedAt: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open draft storage.'));
  });
}

async function seal(draft: CellDraft): Promise<string> {
  return getVaultKey() ? encryptJson(draft) : JSON.stringify(draft);
}

async function unseal(payload: string): Promise<CellDraft> {
  if (isEncrypted(payload)) {
    if (!getVaultKey()) throw new VaultLockedError();
    return decryptJson<CellDraft>(payload);
  }
  return JSON.parse(payload) as CellDraft;
}

export async function readDrafts(): Promise<Record<string, CellDraft>> {
  const db = await openDb();
  const rows = await new Promise<DraftRecord[]>((resolve, reject) => {
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
    request.onsuccess = () => resolve(request.result as DraftRecord[]);
    request.onerror = () => reject(request.error);
  });
  db.close();
  const result: Record<string, CellDraft> = {};
  for (const row of rows) result[row.key] = await unseal(row.payload);
  return result;
}

/** Returns only after IndexedDB confirms the transaction. */
export async function saveDraft(key: string, draft: CellDraft): Promise<void> {
  const payload = await seal(draft);
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({
      key,
      payload,
      updatedAt: new Date().toISOString(),
    } satisfies DraftRecord);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function deleteDraft(key: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

/** Deletes several committed drafts in one IndexedDB transaction. */
export async function deleteDrafts(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    for (const key of keys) store.delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function clearDrafts(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
