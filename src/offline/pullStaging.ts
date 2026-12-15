import { openDB, type IDBPDatabase } from 'idb';
import { decryptJson, encryptJson, getVaultKey } from './crypto';
import type { PullPage } from './pullProtocol';

/**
 * Durable staging for an in-progress pull.
 *
 * A separate database is used so the owner's existing `masba` and
 * `masba-offline` stores are never migrated or touched. Pages are sealed with
 * the vault key when one is available, exactly like the workspace. A session is
 * only promoted after the final page and a manifest check.
 */

const DB_NAME = 'masba-pull';
const DB_VERSION = 1;

export interface StagedSession {
  sessionId: string;
  clientId: string;
  snapshot: string;
  revision: number;
  nextToken: string | null;
  pageIndex: number;
  counts: Record<string, number>;
  startedAt: string;
  updatedAt: string;
  lastError?: string;
}

interface StagedPageRow {
  key: string;
  sessionId: string;
  pageIndex: number;
  group: string;
  payload: string;
  encrypted: boolean;
  createdAt: string;
}

interface PullDb {
  sessions: StagedSession;
  pages: StagedPageRow;
}

let database: Promise<IDBPDatabase<PullDb>> | null = null;

function db(): Promise<IDBPDatabase<PullDb>> {
  if (!database) {
    database = openDB<PullDb>(DB_NAME, DB_VERSION, {
      upgrade(instance) {
        if (!instance.objectStoreNames.contains('sessions')) {
          instance.createObjectStore('sessions', { keyPath: 'sessionId' });
        }
        if (!instance.objectStoreNames.contains('pages')) {
          instance.createObjectStore('pages', { keyPath: 'key' });
        }
      },
    });
  }
  return database;
}

async function sealPage(page: PullPage): Promise<{ payload: string; encrypted: boolean }> {
  if (getVaultKey()) return { payload: await encryptJson(page), encrypted: true };
  return { payload: JSON.stringify(page), encrypted: false };
}

async function unsealPage(row: StagedPageRow): Promise<PullPage> {
  return row.encrypted ? decryptJson<PullPage>(row.payload) : (JSON.parse(row.payload) as PullPage);
}

export async function getPullSession(clientId: string): Promise<StagedSession | undefined> {
  const instance = await db();
  const sessions = await instance.getAll('sessions');
  return sessions.find((session) => session.clientId === clientId);
}

export async function startPullSession(clientId: string): Promise<StagedSession> {
  const existing = await getPullSession(clientId);
  if (existing) await deletePullSession(existing.sessionId);
  const now = new Date().toISOString();
  const session: StagedSession = {
    sessionId: crypto.randomUUID(),
    clientId,
    snapshot: '',
    revision: 0,
    nextToken: null,
    pageIndex: 0,
    counts: {},
    startedAt: now,
    updatedAt: now,
  };
  await (await db()).put('sessions', session);
  return session;
}

/** Stores a page and the advanced session in one transaction. */
export async function savePullPage(session: StagedSession, page: PullPage): Promise<StagedSession> {
  const instance = await db();
  const sealed = await sealPage(page);
  const counts = { ...session.counts };
  for (const [key, value] of Object.entries(page)) {
    if (Array.isArray(value)) counts[key] = (counts[key] ?? 0) + value.length;
  }
  const next: StagedSession = {
    ...session,
    snapshot: page.snapshot,
    revision: page.revision,
    nextToken: page.next,
    pageIndex: page.pageIndex + 1,
    counts,
    updatedAt: new Date().toISOString(),
    lastError: undefined,
  };
  const transaction = instance.transaction(['pages', 'sessions'], 'readwrite');
  await transaction.objectStore('pages').put({
    key: `${session.sessionId}:${String(page.pageIndex).padStart(6, '0')}`,
    sessionId: session.sessionId,
    pageIndex: page.pageIndex,
    group: page.group,
    payload: sealed.payload,
    encrypted: sealed.encrypted,
    createdAt: new Date().toISOString(),
  });
  await transaction.objectStore('sessions').put(next);
  await transaction.done;
  return next;
}

export async function failPullSession(session: StagedSession, message: string): Promise<void> {
  await (
    await db()
  ).put('sessions', {
    ...session,
    lastError: message,
    updatedAt: new Date().toISOString(),
  });
}

export async function listPullPages(sessionId: string): Promise<PullPage[]> {
  const instance = await db();
  const rows = (await instance.getAll('pages'))
    .filter((row) => row.sessionId === sessionId)
    .sort((a, b) => a.pageIndex - b.pageIndex);
  return Promise.all(rows.map(unsealPage));
}

export async function deletePullSession(sessionId: string): Promise<void> {
  const instance = await db();
  const transaction = instance.transaction(['pages', 'sessions'], 'readwrite');
  const keys = (await transaction.objectStore('pages').getAllKeys()).filter((key) =>
    String(key).startsWith(`${sessionId}:`),
  );
  for (const key of keys) await transaction.objectStore('pages').delete(key);
  await transaction.objectStore('sessions').delete(sessionId);
  await transaction.done;
}

/** Test helper: removes every staged session without touching app data. */
export async function clearPullStaging(): Promise<void> {
  const instance = await db();
  const transaction = instance.transaction(['pages', 'sessions'], 'readwrite');
  await transaction.objectStore('pages').clear();
  await transaction.objectStore('sessions').clear();
  await transaction.done;
}
