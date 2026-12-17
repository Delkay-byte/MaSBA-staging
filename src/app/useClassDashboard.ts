import { useMemo } from 'react';
import { useActiveContext } from './selectors';
import { useClassAccess } from './access';
import { useSharedClasses, useSync, useWorkspaceState } from './hooks';
import {
  buildDashboardActions,
  buildSubjectOverviews,
  countSubmittedSubjects,
  overallGateForOverviews,
  type DashboardRole,
} from '../domain/dashboard';

/** Role-aware class data shared by the dashboards and the new pages. */
export function useClassDashboard() {
  const state = useWorkspaceState();
  const context = useActiveContext();
  const access = useClassAccess(context.cls?.id ?? null);
  const sharedClasses = useSharedClasses();
  const { collabState } = useSync();
  const sharedClass = context.cls
    ? (sharedClasses.classes.find((row) => row.clientId === context.cls!.id) ?? null)
    : null;
  const progress = sharedClass
    ? (sharedClasses.progressByClassId[sharedClass.classId] ?? null)
    : null;
  const progressLoading = sharedClass
    ? sharedClasses.progressLoading[sharedClass.classId] === true ||
      (sharedClasses.loading && !progress)
    : false;
  const sharedMode = access.shared;
  const role: DashboardRole = access.role ?? (sharedMode ? 'viewer' : 'class_teacher');
  const overviews = useMemo(
    () =>
      context.cls
        ? buildSubjectOverviews({
            workspace: state.workspace,
            classId: context.cls.id,
            role,
            progress,
            currentUserId: sharedClasses.me?.userId ?? null,
            canEditSubject: access.canEditSubject,
            shared: sharedMode,
          })
        : [],
    // access.canEditSubject is recreated per render but derives from the same
    // role/permission state; including the underlying values keeps this honest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      state.workspace,
      context.cls,
      role,
      progress,
      sharedClasses.me?.userId,
      sharedMode,
      access.role,
      access.permissions,
    ],
  );
  const actions = useMemo(
    () =>
      buildDashboardActions({
        overviews,
        role,
        conflictCount: collabState.conflictCount,
        canResolveConflicts: role !== 'viewer',
        shared: sharedMode,
      }),
    [overviews, role, collabState.conflictCount, sharedMode],
  );
  const gate = useMemo(
    () => overallGateForOverviews(overviews, { shared: sharedMode }),
    [overviews, sharedMode],
  );
  const submissions = useMemo(() => countSubmittedSubjects(overviews), [overviews]);
  const recordsReady = !sharedMode || Boolean(progress);
  const recordsUnavailable =
    sharedMode &&
    !progress &&
    !progressLoading &&
    sharedClasses.status !== 'loading' &&
    sharedClasses.status !== 'ready';

  return {
    state,
    context,
    access,
    sharedClasses,
    sharedClass,
    progress,
    progressLoading,
    sharedMode,
    role,
    overviews,
    actions,
    gate,
    submissions,
    recordsReady,
    recordsUnavailable,
  };
}
