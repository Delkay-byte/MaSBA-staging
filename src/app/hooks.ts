/**
 * React hooks for the app-wide contexts.
 *
 * They live outside the provider modules so those modules export components
 * only, which keeps React Fast Refresh accurate.
 */
import { useContext, useSyncExternalStore } from 'react';
import {
  AppLockContext,
  type AppLockValue,
  type PushToast,
  ToastContext,
  StoreContext,
} from './contexts';
import { SyncContext, type SyncValue } from '../offline/contexts';
import { SharedClassesContext, type SharedClassesValue } from '../cloud/sharedClassesContext';
import type { StoreState, WorkspaceStore } from '../data/store';

export function useAppLock(): AppLockValue {
  const value = useContext(AppLockContext);
  if (!value) throw new Error('AppLockProvider is missing.');
  return value;
}

export function useToast(): PushToast {
  return useContext(ToastContext);
}

export function useWorkspaceStore(): WorkspaceStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error('WorkspaceProvider is missing.');
  return store;
}

export function useWorkspaceState(): StoreState {
  const store = useWorkspaceStore();
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

export function useSync(): SyncValue {
  const value = useContext(SyncContext);
  if (!value) throw new Error('SyncProvider is missing.');
  return value;
}

const FALLBACK_SHARED_CLASSES: SharedClassesValue = {
  status: 'local-only',
  loading: false,
  classes: [],
  invitations: [],
  progressByClassId: {},
  progressLoading: {},
  me: null,
  error: null,
  refresh: async () => undefined,
};

export function useSharedClasses(): SharedClassesValue {
  return useContext(SharedClassesContext) ?? FALLBACK_SHARED_CLASSES;
}
