import type { Workspace } from '../domain/types';
import {
  deleteCollabOperations,
  deleteConflictRecord,
  deleteOperation,
  listAllConflicts,
  listCollabOperations,
  listOperations,
  saveConflict,
  updateOperation,
} from './offlineDb';

/**
 * Exact client IDs of the two old synthetic staging classes authorised for
 * removal (`ONE` and `MaSBA LIVE COLLAB QA`). IDs are preserved here so a
 * targeted local cleanup can retire stale cache/outbox copies without
 * touching the preserved Basic 5 class or any unrelated local data.
 */
export const REMOVED_SYNTHETIC_CLASS_CLIENT_IDS = [
  'class_79c5c918-5c60-4301-a5be-9326c763f8d9', // ONE (owner staging)
  'class_ae0e42f0-ed0f-440b-b153-0262cb1f6a6a', // ONE (second synthetic account)
  'class_9422a253-b55e-4af3-8ece-04910210e9c2', // MaSBA LIVE COLLAB QA
] as const;

const REMOVED_SET = new Set<string>(REMOVED_SYNTHETIC_CLASS_CLIENT_IDS);
const SHARED_CLASSES_CACHE_KEY = 'masba.sharedClasses.v1';

export interface SyntheticStripResult {
  workspace: Workspace;
  changed: boolean;
  removedClassIds: string[];
  removedEntityIds: Set<string>;
}

/**
 * Removes only the authorised synthetic class IDs and their dependent records.
 * Everything else in the workspace is preserved unchanged.
 */
export function stripRemovedSyntheticClasses(input: Workspace): SyntheticStripResult {
  const workspace = input as Workspace;
  const classes = Array.isArray(workspace.classes) ? workspace.classes : [];
  const removedClassIds = classes.filter((cls) => REMOVED_SET.has(cls.id)).map((cls) => cls.id);
  if (removedClassIds.length === 0) {
    return {
      workspace: input,
      changed: false,
      removedClassIds: [],
      removedEntityIds: new Set(),
    };
  }
  const removedClassSet = new Set(removedClassIds);
  const removedEntityIds = new Set<string>(removedClassIds);
  const keptClasses = classes.filter((cls) => !removedClassSet.has(cls.id));

  const learners = Array.isArray(workspace.learners) ? workspace.learners : [];
  const removedLearners = learners.filter((learner) => removedClassSet.has(learner.classId));
  const removedLearnerIds = new Set(removedLearners.map((learner) => learner.id));
  for (const id of removedLearnerIds) removedEntityIds.add(id);

  const subjects = Array.isArray(workspace.subjects) ? workspace.subjects : [];
  const removedSubjects = subjects.filter((subject) => removedClassSet.has(subject.classId));
  const removedSubjectIds = new Set(removedSubjects.map((subject) => subject.id));
  for (const id of removedSubjectIds) removedEntityIds.add(id);

  const keptSubjectSchemeIds = new Set(
    subjects
      .filter((subject) => !removedSubjectIds.has(subject.id))
      .map((subject) => subject.schemeId),
  );
  const schemes = Array.isArray(workspace.schemes) ? workspace.schemes : [];
  const removedSchemeIds = new Set(
    schemes
      .filter(
        (scheme) =>
          !keptSubjectSchemeIds.has(scheme.id) &&
          removedSubjects.some((subject) => subject.schemeId === scheme.id),
      )
      .map((scheme) => scheme.id),
  );
  for (const id of removedSchemeIds) removedEntityIds.add(id);

  const terms = Array.isArray(workspace.terms) ? workspace.terms : [];
  const keptTerms = new Set(keptClasses.map((cls) => cls.termId));
  // Only remove a term when it was referenced exclusively by the removed classes.
  const removedTerms = terms.filter(
    (term) =>
      !keptTerms.has(term.id) &&
      removedClassIds.some((classId) => {
        const cls = classes.find((item) => item.id === classId);
        return cls?.termId === term.id;
      }),
  );
  const removedTermIds = new Set(removedTerms.map((term) => term.id));
  for (const id of removedTermIds) removedEntityIds.add(id);

  const academicYears = Array.isArray(workspace.academicYears) ? workspace.academicYears : [];
  const keptYears = new Set(
    terms.filter((term) => !removedTermIds.has(term.id)).map((term) => term.academicYearId),
  );
  const removedYears = academicYears.filter(
    (year) =>
      !keptYears.has(year.id) && removedTerms.some((term) => term.academicYearId === year.id),
  );
  const removedYearIds = new Set(removedYears.map((year) => year.id));
  for (const id of removedYearIds) removedEntityIds.add(id);

  const marks: Workspace['marks'] = {};
  for (const [key, mark] of Object.entries(workspace.marks ?? {})) {
    if (removedSubjectIds.has(mark.subjectId) || removedLearnerIds.has(mark.learnerId)) continue;
    marks[key] = mark;
  }
  const finalizations: Workspace['finalizations'] = {};
  for (const [key, finalization] of Object.entries(workspace.finalizations ?? {})) {
    if (removedClassSet.has(finalization.classId)) continue;
    if (finalization.subjectId && removedSubjectIds.has(finalization.subjectId)) continue;
    finalizations[key] = finalization;
  }
  const filterClassRows = <T extends { classId: string; learnerId?: string }>(rows: T[] = []) =>
    rows.filter(
      (row) =>
        !removedClassSet.has(row.classId) &&
        !(row.learnerId && removedLearnerIds.has(row.learnerId)),
    );
  const audits = (workspace.audits ?? []).filter((entry) => {
    if (removedEntityIds.has(entry.entityId)) return false;
    if (entry.entityId.includes('::')) {
      return !entry.entityId.split('::').some((part) => removedEntityIds.has(part));
    }
    return true;
  });

  const oldSettings = workspace.settings;
  const activeClass =
    keptClasses.find((cls) => cls.id === oldSettings.activeClassId) ?? keptClasses[0] ?? null;
  const activeTerm =
    activeClass !== null
      ? (terms.find((term) => term.id === activeClass.termId && !removedTermIds.has(term.id)) ??
        null)
      : null;
  const activeYear = activeTerm
    ? (academicYears.find(
        (year) => year.id === activeTerm.academicYearId && !removedYearIds.has(year.id),
      ) ?? null)
    : null;

  return {
    workspace: {
      ...workspace,
      academicYears: academicYears.filter((year) => !removedYearIds.has(year.id)),
      terms: terms.filter((term) => !removedTermIds.has(term.id)),
      classes: keptClasses,
      learners: learners.filter((learner) => !removedLearnerIds.has(learner.id)),
      subjects: subjects.filter((subject) => !removedSubjectIds.has(subject.id)),
      schemes: schemes.filter((scheme) => !removedSchemeIds.has(scheme.id)),
      marks,
      finalizations,
      audits,
      interventions: filterClassRows(workspace.interventions),
      observations: filterClassRows(workspace.observations),
      riskAcknowledgements: filterClassRows(workspace.riskAcknowledgements),
      settings: {
        ...oldSettings,
        activeClassId: activeClass?.id ?? null,
        activeTermId: activeTerm?.id ?? null,
        activeAcademicYearId: activeYear?.id ?? null,
      },
    },
    changed: true,
    removedClassIds,
    removedEntityIds,
  };
}

function parseWorkspaceJson(value: string | undefined): Workspace | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Workspace;
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.classes)) return parsed;
  } catch {
    // Ignore malformed archived payloads; targeted cleanup must not destroy them.
  }
  return null;
}

/**
 * Removes stale local cache/outbox copies of the authorised synthetic classes.
 * Does not clear IndexedDB, localStorage, unrelated classes or Basic 5.
 */
export async function purgeStaleSyntheticLocalData(): Promise<{
  removedClassIds: string[];
  removedOperations: number;
  removedConflicts: number;
}> {
  const removedClassIds = new Set<string>();
  const removedEntityIds = new Set<string>(REMOVED_SYNTHETIC_CLASS_CLIENT_IDS);
  let removedOperations = 0;
  let removedConflicts = 0;

  try {
    for (const operation of await listOperations()) {
      const workspace = parseWorkspaceJson(operation.workspaceJson);
      if (!workspace) continue;
      const stripped = stripRemovedSyntheticClasses(workspace);
      if (!stripped.changed) continue;
      for (const id of stripped.removedClassIds) removedClassIds.add(id);
      for (const id of stripped.removedEntityIds) removedEntityIds.add(id);
      const remainingChanges = operation.changes.filter(
        (change) => !stripped.removedEntityIds.has(change.entityId),
      );
      if (remainingChanges.length === 0) {
        await deleteOperation(operation.operationId);
        removedOperations += 1;
        continue;
      }
      const baseWorkspace = parseWorkspaceJson(operation.baseWorkspaceJson);
      const baseStripped = baseWorkspace ? stripRemovedSyntheticClasses(baseWorkspace) : null;
      await updateOperation(operation.operationId, {
        workspaceJson: JSON.stringify(stripped.workspace),
        ...(baseStripped ? { baseWorkspaceJson: JSON.stringify(baseStripped.workspace) } : {}),
        changes: remainingChanges,
      });
    }

    const collabOperations = await listCollabOperations();
    const obsoleteCollabIds = collabOperations
      .filter(
        (record) =>
          REMOVED_SET.has(record.payload.classId) || removedClassIds.has(record.payload.classId),
      )
      .map((record) => record.operationId);
    if (obsoleteCollabIds.length > 0) {
      await deleteCollabOperations(obsoleteCollabIds);
      removedOperations += obsoleteCollabIds.length;
    }

    for (const conflict of await listAllConflicts()) {
      const local = parseWorkspaceJson(conflict.localWorkspaceJson);
      const server = parseWorkspaceJson(conflict.serverWorkspaceJson);
      const localStripped = local ? stripRemovedSyntheticClasses(local) : null;
      const serverStripped = server ? stripRemovedSyntheticClasses(server) : null;
      if (!localStripped?.changed && !serverStripped?.changed) continue;
      for (const id of localStripped?.removedClassIds ?? []) removedClassIds.add(id);
      for (const id of serverStripped?.removedClassIds ?? []) removedClassIds.add(id);
      const remainingChanges = (conflict.changes ?? []).filter(
        (change) => !removedEntityIds.has(change.entityId),
      );
      if ((conflict.changes?.length ?? 0) > 0 && remainingChanges.length === 0) {
        await deleteConflictRecord(conflict.operationId);
        removedConflicts += 1;
        continue;
      }
      await saveConflict({
        ...conflict,
        ...(localStripped ? { localWorkspaceJson: JSON.stringify(localStripped.workspace) } : {}),
        ...(serverStripped
          ? { serverWorkspaceJson: JSON.stringify(serverStripped.workspace) }
          : {}),
        changes: remainingChanges,
      });
    }
  } catch {
    // Vault locked or storage unavailable: store.init retries after unlock.
  }

  try {
    const raw = localStorage.getItem(SHARED_CLASSES_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const kept = parsed.filter(
          (row) =>
            !(
              row &&
              typeof row === 'object' &&
              REMOVED_SET.has((row as { clientId?: string }).clientId ?? '')
            ),
        );
        if (kept.length !== parsed.length) {
          localStorage.setItem(SHARED_CLASSES_CACHE_KEY, JSON.stringify(kept));
          for (const row of parsed) {
            const clientId = (row as { clientId?: string } | null)?.clientId;
            if (clientId && REMOVED_SET.has(clientId)) removedClassIds.add(clientId);
          }
        }
      }
    }
  } catch {
    // Private browsing or malformed cache: leave untouched.
  }

  return {
    removedClassIds: [...removedClassIds],
    removedOperations,
    removedConflicts,
  };
}
