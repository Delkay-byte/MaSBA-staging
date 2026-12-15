import type { Workspace } from '../domain/types';
import type { OutboxOperation, SyncChange, SyncConflict } from './types';

/**
 * Builds a human-readable comparison for one unresolved snapshot conflict.
 * Pure and defensive: legacy conflicts may lack a base workspace, a change
 * list, or a fetched cloud copy. Missing data is reported as missing; no
 * base value is ever invented.
 */

export interface ConflictFieldRow {
  key: string;
  label: string;
  /** Formatted value; undefined when that version has no such record/field. */
  base?: string;
  local?: string;
  cloud?: string;
  localChangedFromBase: boolean;
  cloudChangedFromBase: boolean;
  /** Local and cloud formatted values differ. */
  differs: boolean;
}

export interface ConflictRecordReview {
  entityType: string;
  entityId: string;
  action: SyncChange['action'];
  typeLabel: string;
  title: string;
  context: string[];
  fields: ConflictFieldRow[];
  localExists: boolean;
  cloudExists: boolean;
  baseExists: boolean | null;
  localUpdatedAt?: string;
  cloudUpdatedAt?: string;
}

export interface ConflictReview {
  operationId: string;
  records: ConflictRecordReview[];
  explanation: string;
  baseAvailable: boolean;
  baseRevision?: number;
  /** Revision recorded when the conflict was detected. */
  conflictServerRevision: number;
  /** Revision of the fetched cloud copy, when one was loaded for review. */
  serverSnapshotRevision?: number;
  hasCloudVersion: boolean;
  /** Short fingerprint of the reviewed local copy, for stale-choice checks. */
  localFingerprint: string;
  /** Why the cloud copy could not be loaded, when it could not. */
  cloudUnavailableReason?: 'auth-required' | 'unavailable';
}

const FIELD_LABELS: Record<string, string> = {
  fullName: 'Name',
  gender: 'Gender',
  status: 'Status',
  classId: 'Class',
  termId: 'Term',
  academicYearId: 'Academic year',
  name: 'Name',
  level: 'Level',
  sequence: 'Sequence',
  code: 'Code',
  schemeId: 'Assessment scheme',
  includeInOverall: 'Counts in overall average',
  assignedToMe: 'Assigned to me',
  teacherLabel: 'Teacher label',
  examScaleMax: 'Exam scale maximum',
  components: 'Components',
  value: 'Mark value',
  subjectId: 'Subject',
  learnerId: 'Learner',
  componentId: 'Component',
  updatedAt: 'Last changed',
  teacherName: 'Teacher name',
  schoolName: 'School name',
  passThreshold: 'Pass threshold',
  defaultSchemeId: 'Default scheme',
  overallWeighting: 'Overall weighting',
  subjectWeights: 'Subject weights',
  strengthThreshold: 'Strength threshold',
  supportThreshold: 'Support threshold',
  targetThreshold: 'Target threshold',
  declineThreshold: 'Decline threshold',
  lockTimeoutMinutes: 'Lock timeout (minutes)',
  topic: 'Topic',
  observedDifficulty: 'Observed difficulty',
  suggestedIntervention: 'Suggested intervention',
  actionTaken: 'Action taken',
  startedAt: 'Started',
  followUpAt: 'Follow-up',
  improvementStatus: 'Improvement status',
  note: 'Note',
  evidence: 'Evidence',
  groupLabel: 'Group',
  indicatorKey: 'Indicator',
  finalizedAt: 'Finalized at',
  finalizedBy: 'Finalized by',
  scope: 'Scope',
  reopenedAt: 'Reopened at',
  reopenedBy: 'Reopened by',
};

const TYPE_LABELS: Record<string, string> = {
  learner: 'Learner',
  mark: 'Mark',
  subject: 'Subject',
  scheme: 'Assessment scheme',
  class: 'Class',
  term: 'Term',
  academicYear: 'Academic year',
  settings: 'School settings',
  finalization: 'Finalization',
  intervention: 'Intervention',
  observation: 'Observation',
  riskAcknowledgement: 'Risk acknowledgement',
};

/** Keys that never help a teacher decide, or are identifiers shown separately. */
const HIDDEN_FIELDS = new Set(['id', 'normalizedName', 'masterId', 'createdAt']);

export function parseWorkspaceJson(json: string | undefined): Workspace | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as Workspace;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.learners)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Stable short fingerprint; detects a changed local copy, not a cryptographic proof. */
export function fingerprintText(text: string): string {
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(index)) >>> 0;
  }
  return `${text.length.toString(36)}.${hash.toString(36)}`;
}

function formatValue(key: string, value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (value === null) return key === 'value' ? 'Blank (no mark entered)' : 'Not set';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value === '' ? 'Blank' : value;
  return JSON.stringify(value);
}

type AnyRecord = Record<string, unknown>;

function recordOf(
  workspace: Workspace | null,
  entityType: string,
  entityId: string,
): AnyRecord | undefined {
  if (!workspace) return undefined;
  switch (entityType) {
    case 'academicYear':
      return workspace.academicYears?.find((row) => row.id === entityId) as AnyRecord | undefined;
    case 'term':
      return workspace.terms?.find((row) => row.id === entityId) as AnyRecord | undefined;
    case 'class':
      return workspace.classes?.find((row) => row.id === entityId) as AnyRecord | undefined;
    case 'learner':
      return workspace.learners?.find((row) => row.id === entityId) as AnyRecord | undefined;
    case 'subject':
      return workspace.subjects?.find((row) => row.id === entityId) as AnyRecord | undefined;
    case 'scheme':
      return workspace.schemes?.find((row) => row.id === entityId) as AnyRecord | undefined;
    case 'intervention':
      return workspace.interventions?.find((row) => row.id === entityId) as AnyRecord | undefined;
    case 'observation':
      return workspace.observations?.find((row) => row.id === entityId) as AnyRecord | undefined;
    case 'riskAcknowledgement':
      return workspace.riskAcknowledgements?.find((row) => row.id === entityId) as
        AnyRecord | undefined;
    case 'mark':
      return workspace.marks?.[entityId] as unknown as AnyRecord | undefined;
    case 'finalization':
      return workspace.finalizations?.[entityId] as unknown as AnyRecord | undefined;
    case 'settings':
      return workspace.settings as unknown as AnyRecord | undefined;
    default:
      return undefined;
  }
}

function classContext(workspace: Workspace | null, classId: string | undefined): string[] {
  if (!workspace || !classId) return [];
  const cls = workspace.classes?.find((row) => row.id === classId);
  if (!cls) return [];
  const term = workspace.terms?.find((row) => row.id === cls.termId);
  const year = term
    ? workspace.academicYears?.find((row) => row.id === term.academicYearId)
    : undefined;
  return [
    `Class: ${cls.name}`,
    ...(term ? [`Term: ${term.name}`] : []),
    ...(year ? [`Academic year: ${year.name}`] : []),
  ];
}

function describeRecord(
  entityType: string,
  entityId: string,
  workspaces: { local: Workspace | null; cloud: Workspace | null; base: Workspace | null },
): { title: string; context: string[] } {
  const pick = (read: (workspace: Workspace) => string | undefined): string | undefined => {
    for (const workspace of [workspaces.local, workspaces.cloud, workspaces.base]) {
      if (!workspace) continue;
      const text = read(workspace);
      if (text) return text;
    }
    return undefined;
  };
  const nameOf = (
    workspace: Workspace,
    collection: 'learners' | 'subjects' | 'schemes' | 'classes' | 'terms' | 'academicYears',
    id: string,
  ) => (workspace[collection]?.find((row) => row.id === id) as { name?: string } | undefined)?.name;

  if (entityType === 'mark') {
    const [subjectId, learnerId, componentId] = entityId.split('::');
    const learnerName = pick((w) => {
      const learner = w.learners?.find((row) => row.id === learnerId);
      return learner?.fullName;
    });
    const subjectName = pick((w) => nameOf(w, 'subjects', subjectId));
    const componentName = pick((w) => {
      for (const scheme of w.schemes ?? []) {
        const component = scheme.components?.find((row) => row.id === componentId);
        if (component) return `${component.name} (maximum ${component.max})`;
      }
      return undefined;
    });
    const subject = pick((w) => w.subjects?.find((row) => row.id === subjectId)?.classId);
    return {
      title: [learnerName ?? 'Learner', componentName ?? 'Component'].join(' — '),
      context: [
        ...(subjectName ? [`Subject: ${subjectName}`] : []),
        ...classContext(workspaces.local ?? workspaces.cloud, subject),
        'Raw mark value, not a percentage or final score',
      ],
    };
  }
  if (entityType === 'learner') {
    const learner = (workspaces.local ?? workspaces.cloud ?? workspaces.base)?.learners?.find(
      (row) => row.id === entityId,
    );
    return {
      title: learner?.fullName ?? 'Learner',
      context: classContext(workspaces.local ?? workspaces.cloud, learner?.classId),
    };
  }
  if (entityType === 'settings') {
    return { title: 'School settings', context: [] };
  }
  if (entityType === 'finalization') {
    const fin =
      recordOf(workspaces.local, 'finalization', entityId) ??
      recordOf(workspaces.cloud, 'finalization', entityId) ??
      recordOf(workspaces.base, 'finalization', entityId);
    const subjectId = fin?.subjectId as string | undefined;
    const subjectName = pick((w) => nameOf(w, 'subjects', subjectId ?? ''));
    const scope = fin?.scope === 'overall' ? 'Overall results' : 'Subject results';
    const classId =
      (fin?.classId as string | undefined) ??
      pick((w) => w.subjects?.find((row) => row.id === subjectId)?.classId);
    return {
      title: subjectName ? `${scope} finalization — ${subjectName}` : `${scope} finalization`,
      context: [
        ...(subjectName ? [`Subject: ${subjectName}`] : []),
        ...classContext(workspaces.local ?? workspaces.cloud, classId),
      ],
    };
  }
  const collectionByType = {
    subject: 'subjects',
    scheme: 'schemes',
    class: 'classes',
    term: 'terms',
    academicYear: 'academicYears',
  } as const;
  const collection = collectionByType[entityType as keyof typeof collectionByType];
  if (collection) {
    const name = pick((w) => nameOf(w, collection, entityId));
    const record = recordOf(workspaces.local ?? workspaces.cloud, entityType, entityId);
    const context =
      entityType === 'subject'
        ? classContext(workspaces.local ?? workspaces.cloud, record?.classId as string | undefined)
        : entityType === 'class'
          ? classContext(workspaces.local ?? workspaces.cloud, entityId)
          : [];
    return { title: name ?? `${TYPE_LABELS[entityType] ?? entityType} record`, context };
  }
  return { title: `${TYPE_LABELS[entityType] ?? entityType} record`, context: [] };
}

function fieldsFor(
  entityType: string,
  base: AnyRecord | undefined,
  local: AnyRecord | undefined,
  cloud: AnyRecord | undefined,
  baseAvailable: boolean,
): ConflictFieldRow[] {
  const keys = new Set<string>();
  for (const record of [base, local, cloud]) {
    if (!record) continue;
    for (const key of Object.keys(record)) {
      if (!HIDDEN_FIELDS.has(key)) keys.add(key);
    }
  }
  if (entityType === 'settings') {
    for (const key of ['activeClassId', 'activeTermId', 'activeAcademicYearId']) keys.delete(key);
  }
  const rows: ConflictFieldRow[] = [];
  for (const key of [...keys].sort()) {
    const baseText = formatValue(key, base?.[key]);
    const localText = formatValue(key, local?.[key]);
    const cloudText = formatValue(key, cloud?.[key]);
    rows.push({
      key,
      label: FIELD_LABELS[key] ?? key,
      base: baseAvailable ? baseText : undefined,
      local: localText,
      cloud: cloudText,
      localChangedFromBase:
        baseAvailable &&
        JSON.stringify(base?.[key] ?? null) !== JSON.stringify(local?.[key] ?? null),
      cloudChangedFromBase:
        baseAvailable &&
        JSON.stringify(base?.[key] ?? null) !== JSON.stringify(cloud?.[key] ?? null),
      differs: localText !== cloudText,
    });
  }
  return rows;
}

export interface BuildConflictReviewInput {
  conflict: SyncConflict;
  operation?: OutboxOperation | null;
  /** Fetched cloud copy for review; null when it could not be loaded. */
  cloudWorkspace: Workspace | null;
  cloudUnavailableReason?: 'auth-required' | 'unavailable';
}

export function buildConflictReview(input: BuildConflictReviewInput): ConflictReview {
  const { conflict, operation, cloudWorkspace } = input;
  const localWorkspace = parseWorkspaceJson(conflict.localWorkspaceJson);
  const baseWorkspace = parseWorkspaceJson(
    conflict.baseWorkspaceJson ?? operation?.baseWorkspaceJson,
  );
  const baseAvailable = baseWorkspace !== null;
  const changes: SyncChange[] = conflict.changes ?? operation?.changes ?? [];

  const records: ConflictRecordReview[] = changes.map((change) => {
    const base = recordOf(baseWorkspace, change.entityType, change.entityId);
    const local = recordOf(localWorkspace, change.entityType, change.entityId);
    const cloud = recordOf(cloudWorkspace, change.entityType, change.entityId);
    const { title, context } = describeRecord(change.entityType, change.entityId, {
      local: localWorkspace,
      cloud: cloudWorkspace,
      base: baseWorkspace,
    });
    return {
      entityType: change.entityType,
      entityId: change.entityId,
      action: change.action,
      typeLabel: TYPE_LABELS[change.entityType] ?? change.entityType,
      title,
      context,
      fields: fieldsFor(change.entityType, base, local, cloud, baseAvailable),
      localExists: local !== undefined,
      cloudExists: cloud !== undefined,
      baseExists: baseAvailable ? base !== undefined : null,
      localUpdatedAt:
        typeof local?.updatedAt === 'string' ? (local.updatedAt as string) : undefined,
      cloudUpdatedAt:
        typeof cloud?.updatedAt === 'string' ? (cloud.updatedAt as string) : undefined,
    };
  });

  const recordText =
    records.length === 1
      ? `the ${records[0].typeLabel.toLowerCase()} “${records[0].title}”`
      : `${records.length} records`;
  const explanation = !cloudWorkspace
    ? input.cloudUnavailableReason === 'auth-required'
      ? 'This device is not signed in, so the current cloud copy could not be checked. Sign in with Google in Cloud Sync above, then choose “Check again”. Your local copy is preserved and nothing has been overwritten. A failed check does not mean the record is missing from the cloud.'
      : 'This device has a local change based on an older cloud revision, and the cloud has moved on since. The cloud copy could not be loaded for comparison yet, so no version is shown as checked. Your local copy is preserved. A failed check does not mean the record is missing from the cloud.'
    : baseAvailable
      ? `Both this device and the cloud changed ${recordText} since revision ${conflict.baseRevision ?? 'the original copy'}. Neither version has been overwritten. Compare the values, then choose which copy to keep.`
      : `This device has a local change to ${recordText} based on an older cloud revision, and the cloud is now at revision ${conflict.serverSnapshotRevision ?? conflict.serverRevision}. The original value from before both changes is not stored, so only the two current versions can be compared. Neither version has been overwritten.`;

  return {
    operationId: conflict.operationId,
    records,
    explanation,
    baseAvailable,
    baseRevision: conflict.baseRevision ?? operation?.baseRevision,
    conflictServerRevision: conflict.serverRevision,
    serverSnapshotRevision: conflict.serverSnapshotRevision,
    hasCloudVersion: cloudWorkspace !== null,
    localFingerprint: fingerprintText(conflict.localWorkspaceJson ?? ''),
    ...(cloudWorkspace
      ? {}
      : { cloudUnavailableReason: input.cloudUnavailableReason ?? 'unavailable' }),
  };
}
