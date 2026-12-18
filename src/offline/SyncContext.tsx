import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useWorkspaceStore } from '../app/hooks';
import { createConvexGateway } from '../cloud/convexGateway';
import { createCollabGateway } from '../cloud/collabGateway';
import { SyncEngine } from './syncEngine';
import { CollabEngine } from './collabEngine';
import { planCollabOperations } from './collabOps';
import { setMark } from '../data/actions';
import { SyncContext } from './contexts';
import { startReportOutbox } from './reportOutbox';
import { useToast } from '../app/hooks';
import { SharedClassesProvider } from '../cloud/SharedClassesProvider';

export function SyncProvider({ children }: { children: ReactNode }) {
  const store = useWorkspaceStore();
  const toast = useToast();
  const applyingServerValue = useRef(false);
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
        onAccessChanged: async () => {
          await engine.pullNow({ force: true, preserveLocalOnly: true });
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new Event('masba:shared-classes-refresh'));
          }
        },
      }),
  );
  const [engine] = useState(
    () =>
      new SyncEngine({
        gatewayFactory: async () => createConvexGateway(),
        classRoles: () => collab.classRoles(),
        onRemoteWorkspace: (workspace, operations, forceCloud, options) =>
          store.applyRemoteWorkspace(workspace, operations, forceCloud, options),
      }),
  );
  const state = useSyncExternalStore(engine.subscribe, engine.getState, engine.getState);
  const collabState = useSyncExternalStore(collab.subscribe, collab.getState, collab.getState);

  useEffect(() => {
    let planning: Promise<void> = Promise.resolve();
    store.setChangeListener((previous, next, meta) => {
      if (applyingServerValue.current || meta?.skipPlanning) return;
      planning = planning
        .then(async () => {
          const status = collab.getState().status;
          // Roles come from the authoritative backend, never from a name typed
          // into a subject's teacher field.
          const roles = status === 'local-only' ? null : await collab.classRoles();
          const knownRoles = (next.classes ?? [])
            .map((cls) => roles?.[cls.id])
            .filter((role): role is NonNullable<typeof role> => Boolean(role));
          const snapshotAllowed = knownRoles.every((role) => role === 'class_teacher');
          const plan = planCollabOperations(previous, next, {
            snapshotFallback: snapshotAllowed,
          });
          if (status !== 'local-only') {
            await collab.enqueue(plan.operations);
          }
          if (plan.invalidMarks.length > 0) {
            toast(
              `${plan.invalidMarks.length} mark change(s) were kept on this device but not queued because the value is invalid (at most 2 decimal places, within the component maximum).`,
              'error',
            );
          }
          if (plan.structuralChange) {
            // Whole-workspace replacement stays a Class Teacher workflow. For
            // any other role the snapshot is stored but parked by the engine
            // before any network call, and permitted single-record changes
            // above continue to sync independently.
            await engine.enqueueWorkspace(previous, next);
            if (!snapshotAllowed) {
              toast(
                'This structural change is saved on this device. Only the Class Teacher can upload whole-workspace changes; permitted mark and learner changes still sync individually.',
                'warning',
              );
            }
          }
        })
        .catch(() => {
          // Planning must never block local saving; the next edit retries.
        });
    });
    void engine.initialize().then(async () => {
      if (engine.getState().status !== 'local-only') {
        await engine.registerBackgroundSync();
      }
    });
    void collab.initialize();
    const stopReportOutbox = startReportOutbox();
    return () => {
      stopReportOutbox();
      store.setChangeListener(null);
      engine.dispose();
      collab.dispose();
    };
  }, [engine, collab, store, toast]);

  return (
    <SyncContext.Provider value={{ engine, state, collab, collabState }}>
      <SharedClassesProvider>{children}</SharedClassesProvider>
    </SyncContext.Provider>
  );
}
