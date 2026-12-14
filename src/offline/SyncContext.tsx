import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useWorkspaceStore } from '../app/WorkspaceContext';
import { createConvexGateway } from '../cloud/convexGateway';
import { SyncEngine } from './syncEngine';
import type { SyncState } from './types';

interface SyncValue {
  engine: SyncEngine;
  state: SyncState;
}

const SyncContext = createContext<SyncValue | null>(null);

export function SyncProvider({ children }: { children: ReactNode }) {
  const store = useWorkspaceStore();
  const [engine] = useState(
    () =>
      new SyncEngine({
        gatewayFactory: async () => createConvexGateway(),
        onRemoteWorkspace: (workspace) => store.applyRemoteWorkspace(workspace),
      }),
  );
  const state = useSyncExternalStore(engine.subscribe, engine.getState, engine.getState);

  useEffect(() => {
    store.setChangeListener((previous, next) => {
      void engine.enqueueWorkspace(previous, next);
    });
    void engine.initialize().then(async () => {
      if (engine.getState().status !== 'local-only') {
        await engine.registerBackgroundSync();
      }
    });
    return () => {
      store.setChangeListener(null);
      engine.dispose();
    };
  }, [engine, store]);

  return <SyncContext.Provider value={{ engine, state }}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncValue {
  const value = useContext(SyncContext);
  if (!value) throw new Error('SyncProvider is missing.');
  return value;
}
