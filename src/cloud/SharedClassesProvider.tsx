import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSync } from '../app/hooks';
import { useGoogleAuthStatus } from './useGoogleAuthStatus';
import {
  SharedClassesContext,
  type SharedClassesStatus,
  type SharedClassesValue,
} from './sharedClassesContext';
import type {
  ClassProgress,
  NotificationIdentity,
  PendingInvitation,
  SharedClass,
} from './collabGateway';

const CACHE_KEY = 'masba.sharedClasses.v1';
const MIN_REFRESH_GAP_MS = 1200;

function readCache(): SharedClass[] {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (row): row is SharedClass =>
        Boolean(row) &&
        typeof row === 'object' &&
        typeof (row as SharedClass).classId === 'string' &&
        typeof (row as SharedClass).clientId === 'string' &&
        typeof (row as SharedClass).name === 'string' &&
        ['class_teacher', 'subject_teacher', 'viewer'].includes((row as SharedClass).role),
    );
  } catch {
    return [];
  }
}

function writeCache(classes: SharedClass[]): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(classes));
  } catch {
    // Private browsing: in-memory state still works for this session.
  }
}

function classifyFailure(error: unknown): SharedClassesStatus {
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (/expired|unauthenticated|sign in with google|not signed in/i.test(message)) {
    return 'session-expired';
  }
  if (/network|offline|failed to fetch|load failed/i.test(message)) return 'offline';
  if (/forbidden|permission|not allowed|not authorised|not authorized/i.test(message)) {
    return 'permission';
  }
  return 'error';
}

export function SharedClassesProvider({ children }: { children: ReactNode }) {
  const { collab, collabState, engine, state: syncState } = useSync();
  const googleAuthStatus = useGoogleAuthStatus();
  const [classes, setClasses] = useState<SharedClass[]>(() => readCache());
  const [invitations, setInvitations] = useState<PendingInvitation[]>([]);
  const [progressByClassId, setProgressByClassId] = useState<Record<string, ClassProgress>>({});
  const [progressLoading, setProgressLoading] = useState<Record<string, boolean>>({});
  const [me, setMe] = useState<NotificationIdentity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<SharedClassesStatus>(() =>
    collabState.status === 'local-only' ? 'local-only' : readCache().length ? 'ready' : 'loading',
  );
  const inFlight = useRef<Promise<void> | null>(null);
  const lastRefreshAt = useRef(0);
  const statusRef = useRef(status);
  const authRef = useRef(googleAuthStatus);
  const collabStatusRef = useRef(collabState.status);
  const collabLastSuccessRef = useRef(collabState.lastSuccessAt);
  const syncLastRef = useRef(syncState.lastSyncedAt);
  const classesRef = useRef(classes);
  classesRef.current = classes;
  statusRef.current = status;
  authRef.current = googleAuthStatus;
  collabStatusRef.current = collabState.status;

  const refresh = useCallback(
    async (options?: { force?: boolean }): Promise<void> => {
      if (collabStatusRef.current === 'local-only') {
        setStatus('local-only');
        setLoading(false);
        return;
      }
      if (authRef.current === 'expired') {
        setStatus('session-expired');
        setLoading(false);
        return;
      }
      if (authRef.current !== 'signed-in') {
        setStatus('sign-in-required');
        setLoading(false);
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setStatus('offline');
        setLoading(false);
        return;
      }
      if (inFlight.current) return inFlight.current;
      const now = Date.now();
      if (!options?.force && now - lastRefreshAt.current < MIN_REFRESH_GAP_MS) return;
      lastRefreshAt.current = now;

      const run = (async () => {
        setLoading(true);
        setError(null);
        if (classesRef.current.length === 0) setStatus('loading');
        try {
          const [rows, pending, identity] = await Promise.all([
            collab.classes(),
            collab.invitations(),
            collab.me().catch(() => null),
          ]);
          setClasses(rows);
          writeCache(rows);
          setInvitations(pending);
          setMe(identity);
          const nextStatus: SharedClassesStatus = pending.length
            ? 'invitation'
            : rows.length
              ? 'ready'
              : 'empty';
          setStatus(rows.length ? 'ready' : nextStatus);
          setProgressLoading(Object.fromEntries(rows.map((row) => [row.classId, true])));
          const loaded = await Promise.allSettled(
            rows.map(async (row) => [row.classId, await collab.progress(row.classId)] as const),
          );
          setProgressByClassId((current) => {
            const next = { ...current };
            for (const result of loaded) {
              if (result.status === 'fulfilled' && result.value[1]) {
                next[result.value[0]] = result.value[1];
              }
            }
            return next;
          });
          setProgressLoading((current) => {
            const next = { ...current };
            for (const row of rows) next[row.classId] = false;
            return next;
          });
          if (rows.length > 0) {
            try {
              await engine.pullNow({ force: true, preserveLocalOnly: true });
            } catch {
              // Offline or signed out: the downloaded local copy remains usable.
            }
          }
        } catch (caught) {
          const nextStatus = classifyFailure(caught);
          setStatus(nextStatus);
          setError(caught instanceof Error ? caught.message : 'Could not load shared classes.');
        } finally {
          setLoading(false);
          inFlight.current = null;
        }
      })();
      inFlight.current = run;
      return run;
    },
    [collab, engine],
  );

  useEffect(() => {
    if (collabState.status === 'local-only') {
      setStatus('local-only');
      setLoading(false);
      return;
    }
    if (googleAuthStatus === 'signed-in') {
      void refresh({ force: true });
    } else if (googleAuthStatus === 'expired') {
      setStatus('session-expired');
      setLoading(false);
    } else {
      setStatus('sign-in-required');
      setLoading(false);
    }
  }, [collabState.status, googleAuthStatus, refresh]);

  useEffect(() => {
    const previous = collabLastSuccessRef.current;
    collabLastSuccessRef.current = collabState.lastSuccessAt;
    if (
      collabState.lastSuccessAt &&
      collabState.lastSuccessAt !== previous &&
      collabStatusRef.current !== 'local-only'
    ) {
      void refresh({ force: true });
    }
  }, [collabState.lastSuccessAt, refresh]);

  useEffect(() => {
    const previous = syncLastRef.current;
    syncLastRef.current = syncState.lastSyncedAt;
    if (
      syncState.lastSyncedAt &&
      syncState.lastSyncedAt !== previous &&
      collabStatusRef.current !== 'local-only'
    ) {
      void refresh();
    }
  }, [syncState.lastSyncedAt, refresh]);

  useEffect(() => {
    const onOnline = () => void refresh({ force: true });
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const onAccessChanged = () => void refresh({ force: true });
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('masba:shared-classes-refresh', onAccessChanged);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('masba:shared-classes-refresh', onAccessChanged);
    };
  }, [refresh]);

  const value = useMemo<SharedClassesValue>(
    () => ({
      status,
      loading,
      classes,
      invitations,
      progressByClassId,
      progressLoading,
      me,
      error,
      refresh,
    }),
    [status, loading, classes, invitations, progressByClassId, progressLoading, me, error, refresh],
  );

  return <SharedClassesContext.Provider value={value}>{children}</SharedClassesContext.Provider>;
}
