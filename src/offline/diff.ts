import type { Workspace } from '../domain/types';
import type { SyncChange } from './types';

function compareCollection<T extends { id: string }>(
  entityType: string,
  previousInput: T[] | undefined,
  nextInput: T[] | undefined,
  changes: SyncChange[],
): void {
  // Older or imported workspaces may omit optional collections.
  const previous = previousInput ?? [];
  const next = nextInput ?? [];
  const previousById = new Map(previous.map((item) => [item.id, item]));
  const nextById = new Map(next.map((item) => [item.id, item]));
  for (const [id, item] of nextById) {
    const old = previousById.get(id);
    if (!old) changes.push({ entityType, entityId: id, action: 'create' });
    else if (JSON.stringify(old) !== JSON.stringify(item)) {
      changes.push({ entityType, entityId: id, action: 'update' });
    }
  }
  for (const id of previousById.keys()) {
    if (!nextById.has(id)) changes.push({ entityType, entityId: id, action: 'delete' });
  }
}

/** Records what changed. The sync payload is the validated workspace snapshot. */
export function diffWorkspace(previous: Workspace, next: Workspace): SyncChange[] {
  const changes: SyncChange[] = [];
  compareCollection('academicYear', previous.academicYears, next.academicYears, changes);
  compareCollection('term', previous.terms, next.terms, changes);
  compareCollection('class', previous.classes, next.classes, changes);
  compareCollection('learner', previous.learners, next.learners, changes);
  compareCollection('subject', previous.subjects, next.subjects, changes);
  compareCollection('scheme', previous.schemes, next.schemes, changes);
  compareCollection('intervention', previous.interventions, next.interventions, changes);
  compareCollection('observation', previous.observations, next.observations, changes);
  compareCollection(
    'riskAcknowledgement',
    previous.riskAcknowledgements,
    next.riskAcknowledgements,
    changes,
  );

  const previousMarks = new Map(Object.entries(previous.marks ?? {}));
  const nextMarks = new Map(Object.entries(next.marks ?? {}));
  for (const [key, mark] of nextMarks) {
    const old = previousMarks.get(key);
    if (!old) changes.push({ entityType: 'mark', entityId: key, action: 'create' });
    else if (JSON.stringify(old) !== JSON.stringify(mark)) {
      changes.push({ entityType: 'mark', entityId: key, action: 'update' });
    }
  }
  for (const key of previousMarks.keys()) {
    if (!nextMarks.has(key)) changes.push({ entityType: 'mark', entityId: key, action: 'delete' });
  }

  const previousFinalizations = new Map(Object.entries(previous.finalizations ?? {}));
  const nextFinalizations = new Map(Object.entries(next.finalizations ?? {}));
  for (const [key, value] of nextFinalizations) {
    const old = previousFinalizations.get(key);
    if (!old) changes.push({ entityType: 'finalization', entityId: key, action: 'create' });
    else if (JSON.stringify(old) !== JSON.stringify(value)) {
      changes.push({ entityType: 'finalization', entityId: key, action: 'update' });
    }
  }
  for (const key of previousFinalizations.keys()) {
    if (!nextFinalizations.has(key)) {
      changes.push({ entityType: 'finalization', entityId: key, action: 'delete' });
    }
  }

  if (JSON.stringify(previous.settings) !== JSON.stringify(next.settings)) {
    changes.push({ entityType: 'settings', entityId: 'settings', action: 'update' });
  }
  return changes;
}
