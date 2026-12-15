/**
 * Converts a local workspace edit into single-record collaboration operations.
 *
 * Marks and learner field edits never travel as whole-workspace snapshots.
 * Structural changes (new classes, subjects, schemes, terms or new learners)
 * are reported separately because the collaboration API does not create them.
 */
import type { Workspace } from '../domain/types';
import type { CollabOperation } from './types';

export interface CollabPlan {
  operations: CollabOperation[];
  structuralChange: boolean;
}

function opId(): string {
  return crypto.randomUUID();
}

export function planCollabOperations(previous: Workspace, next: Workspace): CollabPlan {
  const operations: CollabOperation[] = [];
  let structuralChange = false;

  const classesAdded = (next.classes ?? []).some(
    (cls) => !(previous.classes ?? []).some((old) => old.id === cls.id),
  );
  const subjectsAdded = (next.subjects ?? []).some(
    (subject) => !(previous.subjects ?? []).some((old) => old.id === subject.id),
  );
  const schemesChanged = JSON.stringify(previous.schemes) !== JSON.stringify(next.schemes);
  const learnersAdded = (next.learners ?? []).some(
    (learner) => !(previous.learners ?? []).some((old) => old.id === learner.id),
  );
  const finalsChanged =
    JSON.stringify(previous.finalizations) !== JSON.stringify(next.finalizations);
  if (classesAdded || subjectsAdded || schemesChanged || learnersAdded || finalsChanged) {
    structuralChange = true;
  }

  for (const [key, mark] of Object.entries(next.marks ?? {})) {
    const old = (previous.marks ?? {})[key];
    if (old && old.value === mark.value) continue;
    // Marks first created by a structural edit (import, new learner/class)
    // travel with the workspace snapshot, which the collaboration API cannot
    // use to create their learner/subject scaffolding. Queuing one operation
    // per imported mark only duplicates the snapshot on the server.
    if (!old && structuralChange) continue;
    const classId = findClassId(next, mark.subjectId);
    if (!classId) {
      structuralChange = true;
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
    const fieldsChanged = old.fullName !== learner.fullName || old.gender !== learner.gender;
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
      baseName: old.fullName,
    });
  }

  return { operations, structuralChange };
}

function findClassId(workspace: Workspace, subjectId: string): string {
  return workspace.subjects.find((subject) => subject.id === subjectId)?.classId ?? '';
}
