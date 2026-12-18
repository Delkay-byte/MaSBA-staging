/**
 * Converts a local workspace edit into single-record collaboration operations.
 *
 * Marks and learner field edits never travel as whole-workspace snapshots.
 * Structural changes (new classes, subjects, schemes, terms or new learners)
 * are reported separately because the collaboration API does not create them.
 */
import type { Workspace } from '../domain/types';
import { validateMarkValue } from '../../convex/lib/assessment';
import type { CollabOperation } from './types';

export interface CollabPlan {
  operations: CollabOperation[];
  structuralChange: boolean;
  /** Mark keys whose values failed validation and were not queued. */
  invalidMarks: string[];
}

function opId(): string {
  return crypto.randomUUID();
}

export interface CollabPlanOptions {
  /**
   * True for the Class Teacher (or a local-only workspace), where structural
   * edits travel with the authorised workspace snapshot. False for a Subject
   * Teacher or Viewer: every representable change must travel as single-record
   * operations and must not be skipped because a structural edit happened.
   */
  snapshotFallback?: boolean;
}

export function planCollabOperations(
  previous: Workspace,
  next: Workspace,
  options: CollabPlanOptions = {},
): CollabPlan {
  const snapshotFallback = options.snapshotFallback !== false;
  const operations: CollabOperation[] = [];
  const invalidMarks: string[] = [];
  let structuralChange = false;

  const classesAdded = (next.classes ?? []).some(
    (cls) => !(previous.classes ?? []).some((old) => old.id === cls.id),
  );
  // Class-level settings (printed level label, Nursery/KG OWOP opt-in) travel
  // in the authorised workspace snapshot; they have no single-record op.
  const classesChanged = (next.classes ?? []).some((cls) => {
    const old = (previous.classes ?? []).find((row) => row.id === cls.id);
    return (
      old !== undefined &&
      (old.name !== cls.name ||
        old.level !== cls.level ||
        old.termId !== cls.termId ||
        old.owopEnabled !== cls.owopEnabled)
    );
  });
  const subjectsAdded = (next.subjects ?? []).some(
    (subject) => !(previous.subjects ?? []).some((old) => old.id === subject.id),
  );
  const schemesChanged = JSON.stringify(previous.schemes) !== JSON.stringify(next.schemes);
  const learnersAdded = (next.learners ?? []).some(
    (learner) => !(previous.learners ?? []).some((old) => old.id === learner.id),
  );
  const finalsChanged =
    JSON.stringify(previous.finalizations) !== JSON.stringify(next.finalizations);
  if (
    classesAdded ||
    classesChanged ||
    subjectsAdded ||
    schemesChanged ||
    learnersAdded ||
    finalsChanged
  ) {
    structuralChange = true;
  }

  for (const [key, mark] of Object.entries(next.marks ?? {})) {
    const old = (previous.marks ?? {})[key];
    if (old && old.value === mark.value) continue;
    // Marks first created by a structural edit (import, new learner/class)
    // travel with the workspace snapshot, which the collaboration API cannot
    // use to create their learner/subject scaffolding. Queuing one operation
    // per imported mark only duplicates the snapshot on the server.
    if (!old && structuralChange && snapshotFallback) continue;
    const classId = findClassId(next, mark.subjectId);
    if (!classId) {
      structuralChange = true;
      continue;
    }
    // Values from imported workspaces bypass the Marks Entry editor. Never
    // queue a value the server would reject; keep the local copy intact.
    const componentMax = componentMaxFor(next, mark.componentId);
    if (componentMax === undefined || validateMarkValue(mark.value, componentMax)) {
      invalidMarks.push(key);
      continue;
    }
    operations.push({
      entityType: 'mark',
      operationId: opId(),
      classId,
      entityId: key,
      action: 'upsert',
      subjectClientId: mark.subjectId,
      learnerClientId: mark.learnerId,
      componentClientId: mark.componentId,
      value: mark.value,
      baseValue: old ? old.value : null,
    });
  }
  for (const [key, mark] of Object.entries(previous.marks ?? {})) {
    if ((next.marks ?? {})[key]) continue;
    const classId = findClassId(previous, mark.subjectId);
    if (!classId) continue;
    operations.push({
      entityType: 'mark',
      operationId: opId(),
      classId,
      entityId: key,
      action: 'upsert',
      subjectClientId: mark.subjectId,
      learnerClientId: mark.learnerId,
      componentClientId: mark.componentId,
      value: null,
      baseValue: mark.value,
    });
  }

  for (const learner of next.learners ?? []) {
    const old = (previous.learners ?? []).find((row) => row.id === learner.id);
    if (!old) continue;
    const statusChanged = old.status !== learner.status;
    const fieldsChanged =
      old.fullName !== learner.fullName ||
      old.gender !== learner.gender ||
      old.admissionNumber !== learner.admissionNumber;
    if (!statusChanged && !fieldsChanged) continue;
    operations.push({
      entityType: 'learner',
      operationId: opId(),
      classId: learner.classId,
      entityId: learner.id,
      action:
        learner.status === 'transferred'
          ? 'transfer'
          : learner.status === 'inactive'
            ? 'remove'
            : 'update',
      learnerClientId: learner.id,
      ...(old.fullName !== learner.fullName ? { fullName: learner.fullName } : {}),
      ...(old.gender !== learner.gender
        ? { gender: learner.gender ?? ('unspecified' as const) }
        : {}),
      ...(old.admissionNumber !== learner.admissionNumber && learner.admissionNumber !== undefined
        ? {
            admissionNumber: learner.admissionNumber,
            baseAdmissionNumber: old.admissionNumber ?? null,
          }
        : {}),
      baseName: old.fullName,
    });
  }

  return { operations, structuralChange, invalidMarks };
}

function componentMaxFor(workspace: Workspace, componentId: string): number | undefined {
  for (const scheme of workspace.schemes ?? []) {
    const component = scheme.components?.find((row) => row.id === componentId);
    if (component) return component.max;
  }
  return undefined;
}

function findClassId(workspace: Workspace, subjectId: string): string {
  return workspace.subjects.find((subject) => subject.id === subjectId)?.classId ?? '';
}
