import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useWorkspaceStore } from '../app/hooks';
import { createConvexGateway } from '../cloud/convexGateway';
import { createCollabGateway } from '../cloud/collabGateway';
import { SyncEngine } from './syncEngine';
import { CollabEngine } from './collabEngine';
import { planCollabOperations } from './collabOps';
import { setMark } from '../data/actions';
import { SyncContext } from './contexts';

export function SyncProvider({ children }: { children: ReactNode }) {
  const store = useWorkspaceStore();
  const applyingServerValue = useRef(false);
  const [engine] = useState(
    () =>
      new SyncEngine({
        gatewayFactory: async () => createConvexGateway(),
        onRemoteWorkspace: (workspace, operations, forceCloud) =>
          store.applyRemoteWorkspace(workspace, operations, forceCloud),
      }),
  );
  const [collab] = useState(
    () =>
      new CollabEngine({
        gatewayFactory: async () => createCollabGateway(),
        onServerValue: (operation, value) => {
          if (operation.entityType !== 'mark') return;
          applyingServerValue.current = true;
          store.update((current) =>
            setMark(
              current,
              operation.subjectClientId,
              operation.learnerClientId,
              operation.componentClientId,
              value,
            ),
          );
          applyingServerValue.current = false;
        },
      }),
  );
  const state = useSyncExternalStore(engine.subscribe, engine.getState, engine.getState);
  const collabState = useSyncExternalStore(collab.subscribe, collab.getState, collab.getState);

  useEffect(() => {
    store.setChangeListener((previous, next) => {
      if (applyingServerValue.current) return;
      const plan = planCollabOperations(previous, next);
      if (collab.getState().status !== 'local-only') {
        void collab.enqueue(plan.operations);
      }
      // The snapshot path is kept only for structural changes that the
      // collaboration API does not create (classes, subjects, schemes, terms).
      if (plan.structuralChange) void engine.enqueueWorkspace(previous, next);
    });
    void engine.initialize().then(async () => {
      if (engine.getState().status !== 'local-only') {
        await engine.registerBackgroundSync();
      }
    });
    void collab.initialize();
    return () => {
      store.setChangeListener(null);
      engine.dispose();
      collab.dispose();
    };
  }, [engine, collab, store]);

  return (
    <SyncContext.Provider value={{ engine, state, collab, collabState }}>
      {children}
    </SyncContext.Provider>
  );
}
