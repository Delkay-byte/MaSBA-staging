import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import type { StoreState, WorkspaceStore } from '../data/store';

const StoreContext = createContext<WorkspaceStore | null>(null);

export function WorkspaceProvider({
  store,
  children,
}: {
  store: WorkspaceStore;
  children: ReactNode;
}) {
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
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
