/**
 * Untrusted workspace payload parsing and trusted workspace projection.
 *
 * The browser workspace is a transport format for sync, never an authority.
 * This module validates it field by field, then maps it to normalized Convex
 * tables. Pull does the reverse mapping.
 */
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { classRole } from './authz';
import {
  cleanAdmissionNumber,
  deleteLearnerAdmissionRows,
  normalizeAdmissionNumber,
  syncLearnerAdmissionNumber,
  validateAdmissionNumberFormat,
} from './admissionNumbers';

export interface WTimestamps {
  createdAt: string;
  updatedAt: string;
}
export interface WYear extends WTimestamps {
  id: string;
  name: string;
}
export interface WTerm extends WTimestamps {
  id: string;
  academicYearId: string;
  name: string;
  sequence: number;
}
export interface WClass extends WTimestamps {
  id: string;
  termId: string;
  name: string;
  level: string;
  owopEnabled?: boolean;
}
export interface WLearner extends WTimestamps {
  id: string;
  classId: string;
  fullName: string;
  normalizedName: string;
  admissionNumber?: string;
  masterId?: string;
  gender?: 'boy' | 'girl' | 'unspecified';
  status: 'active' | 'inactive' | 'transferred';
}
export interface WComponent {
  id: string;
  name: string;
  kind: 'ca' | 'exam';
  max: number;
  order: number;
}
export interface WScheme extends WTimestamps {
  id: string;
  name: string;
  examScaleMax: number;
  components: WComponent[];
}
export interface WSubject extends WTimestamps {
  id: string;
  classId: string;
  name: string;
  code: string;
  schemeId: string;
  includeInOverall: boolean;
  assignedToMe?: boolean;
  teacherLabel?: string;
}
export interface WMark {
  learnerId: string;
  subjectId: string;
  componentId: string;
  value: number | null;
  updatedAt: string;
}
export interface WFinalization {
  id: string;
  scope: 'subject' | 'overall';
  subjectId?: string;
  classId: string;
  finalizedAt: string;
  finalizedBy: string;
  note?: string;
  reopenedAt?: string;
  reopenedBy?: string;
}
export interface WIntervention {
  id: string;
  classId: string;
  learnerId?: string;
  groupLabel?: string;
  subjectId?: string;
  topic: string;
  observedDifficulty: string;
  suggestedIntervention: string;
  actionTaken: string;
  startedAt: string;
  followUpAt: string;
  status: 'planned' | 'in-progress' | 'completed' | 'cancelled';
  improvementStatus: 'pending' | 'improved' | 'not-improved' | 'continued-support';
  teacherNotes: string;
  subsequentPerformance: number | null;
  evidence: string;
  createdAt: string;
  updatedAt: string;
}
export interface WObservation {
  id: string;
  classId: string;
  learnerId: string;
  subjectId?: string;
  note: string;
  createdAt: string;
  updatedAt: string;
}
export interface WRisk {
  id: string;
  classId: string;
  learnerId: string;
  indicatorKey: string;
  status: 'acknowledged' | 'dismissed' | 'follow-up';
  note: string;
  updatedAt: string;
}
export interface WSettings {
  teacherName: string;
  schoolName: string;
  passThreshold: number | null;
  defaultSchemeId: string | null;
  overallWeighting: 'equal' | 'custom';
  subjectWeights: Record<string, number>;
  strengthThreshold: number;
  supportThreshold: number;
  targetThreshold: number;
  declineThreshold: number;
  lockTimeoutMinutes: number;
  activeAcademicYearId: string | null;
  activeTermId: string | null;
  activeClassId: string | null;
}
export interface WorkspacePayload {
  schemaVersion: number;
  revision: number;
  academicYears: WYear[];
  terms: WTerm[];
  classes: WClass[];
  learners: WLearner[];
  subjects: WSubject[];
  schemes: WScheme[];
  marks: Record<string, WMark>;
  finalizations: Record<string, WFinalization>;
  audits: unknown[];
  interventions: WIntervention[];
  observations: WObservation[];
  riskAcknowledgements: WRisk[];
  settings: WSettings;
  createdAt: string;
  updatedAt: string;
}

const MAX = {
  years: 200,
  terms: 1_000,
  classes: 1_000,
  learners: 20_000,
  subjects: 5_000,
  schemes: 5_000,
  components: 20_000,
  marks: 500_000,
  interventions: 100_000,
};

function bad(message: string): never {
  throw new Error(`Invalid workspace: ${message}`);
}

function obj(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    bad(`${label} must be an object.`);
  return value as Record<string, unknown>;
}

function arr(value: unknown, label: string, max: number): unknown[] {
  if (!Array.isArray(value)) bad(`${label} must be an array.`);
  if (value.length > max) bad(`${label} has too many entries.`);
  return value;
}

function str(
  source: Record<string, unknown>,
  key: string,
  label: string,
  options: { optional?: boolean; max?: number } = {},
): string {
  const value = source[key];
  if (value === undefined || value === null || value === '') {
    if (options.optional) return '';
    bad(`${label}.${key} is required.`);
  }
  if (typeof value !== 'string') bad(`${label}.${key} must be text.`);
  if (value.length > (options.max ?? 500)) bad(`${label}.${key} is too long.`);
  return value;
}

function num(
  source: Record<string, unknown>,
  key: string,
  label: string,
  fallback?: number,
): number {
  const value = source[key];
  if ((value === undefined || value === null) && fallback !== undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value))
    bad(`${label}.${key} must be a number.`);
  return value;
}

function nullableNum(source: Record<string, unknown>, key: string, label: string): number | null {
  const value = source[key];
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'number' || !Number.isFinite(value))
    bad(`${label}.${key} must be a number or blank.`);
  return value;
}

function bool(
  source: Record<string, unknown>,
  key: string,
  label: string,
  fallback = false,
): boolean {
  const value = source[key];
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'boolean') bad(`${label}.${key} must be true or false.`);
  return value;
}

function iso(source: Record<string, unknown>, key: string, label: string): string {
  const value = source[key];
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    bad(`${label}.${key} must be an ISO date.`);
  }
  return value;
}

function unique(ids: string[], label: string) {
  if (new Set(ids).size !== ids.length) bad(`${label} contains duplicate IDs.`);
}

export function parseWorkspace(json: string): WorkspacePayload {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    bad('not valid JSON.');
  }
  const root = obj(raw, 'workspace');
  const schemaVersion = num(root, 'schemaVersion', 'workspace', 1);
  if (schemaVersion !== 1) bad(`unsupported schema version ${schemaVersion}.`);

  const academicYears: WYear[] = arr(root.academicYears, 'academicYears', MAX.years).map(
    (item, index) => {
      const row = obj(item, `academicYears[${index}]`);
      return {
        id: str(row, 'id', 'year', { max: 200 }),
        name: str(row, 'name', 'year', { max: 200 }),
        createdAt: iso(row, 'createdAt', 'year'),
        updatedAt: iso(row, 'updatedAt', 'year'),
      };
    },
  );
  const terms: WTerm[] = arr(root.terms, 'terms', MAX.terms).map((item, index) => {
    const row = obj(item, `terms[${index}]`);
    return {
      id: str(row, 'id', 'term', { max: 200 }),
      academicYearId: str(row, 'academicYearId', 'term', { max: 200 }),
      name: str(row, 'name', 'term', { max: 200 }),
      sequence: num(row, 'sequence', 'term', 1),
      createdAt: iso(row, 'createdAt', 'term'),
      updatedAt: iso(row, 'updatedAt', 'term'),
    };
  });
  const classes: WClass[] = arr(root.classes, 'classes', MAX.classes).map((item, index) => {
    const row = obj(item, `classes[${index}]`);
    return {
      id: str(row, 'id', 'class', { max: 200 }),
      termId: str(row, 'termId', 'class', { max: 200 }),
      name: str(row, 'name', 'class', { max: 200 }),
      level: str(row, 'level', 'class', { max: 200 }),
      owopEnabled: typeof row.owopEnabled === 'boolean' ? row.owopEnabled : undefined,
      createdAt: iso(row, 'createdAt', 'class'),
      updatedAt: iso(row, 'updatedAt', 'class'),
    };
  });
  const learners: WLearner[] = arr(root.learners, 'learners', MAX.learners).map((item, index) => {
    const row = obj(item, `learners[${index}]`);
    const gender = str(row, 'gender', 'learner', { optional: true, max: 20 });
    const status = str(row, 'status', 'learner', { max: 20 });
    const admissionNumber = str(row, 'admissionNumber', 'learner', {
      optional: true,
      max: 40,
    });
    if (!['boy', 'girl', 'unspecified'].includes(gender || 'unspecified')) {
      bad('learner gender must be boy, girl or unspecified.');
    }
    if (!['active', 'inactive', 'transferred'].includes(status)) bad('learner status is invalid.');
    if (admissionNumber) {
      const issue = validateAdmissionNumberFormat(admissionNumber);
      if (issue) bad(`learner admission number is invalid: ${issue}`);
    }
    return {
      id: str(row, 'id', 'learner', { max: 200 }),
      classId: str(row, 'classId', 'learner', { max: 200 }),
      fullName: str(row, 'fullName', 'learner', { max: 160 }),
      normalizedName: str(row, 'normalizedName', 'learner', { optional: true, max: 160 }),
      admissionNumber: admissionNumber ? cleanAdmissionNumber(admissionNumber) : undefined,
      masterId: str(row, 'masterId', 'learner', { optional: true, max: 200 }) || undefined,
      gender: (gender || 'unspecified') as WLearner['gender'],
      status: status as WLearner['status'],
      createdAt: iso(row, 'createdAt', 'learner'),
      updatedAt: iso(row, 'updatedAt', 'learner'),
    };
  });
  const schemes: WScheme[] = arr(root.schemes, 'schemes', MAX.schemes).map((item, index) => {
    const row = obj(item, `schemes[${index}]`);
    const components = arr(row.components, 'scheme.components', MAX.components).map(
      (component, ci) => {
        const c = obj(component, `scheme.components[${ci}]`);
        const kind = str(c, 'kind', 'component', { max: 10 });
        if (kind !== 'ca' && kind !== 'exam') bad('component kind must be ca or exam.');
        const max = num(c, 'max', 'component');
        if (!(max > 0)) bad('component maximum must be positive.');
        return {
          id: str(c, 'id', 'component', { max: 200 }),
          name: str(c, 'name', 'component', { max: 120 }),
          kind: kind as 'ca' | 'exam',
          max,
          order: num(c, 'order', 'component', ci + 1),
        };
      },
    );
    if (components.filter((component) => component.kind === 'exam').length !== 1) {
      bad('each scheme needs exactly one examination component.');
    }
    return {
      id: str(row, 'id', 'scheme', { max: 200 }),
      name: str(row, 'name', 'scheme', { max: 120 }),
      examScaleMax: num(row, 'examScaleMax', 'scheme', 50),
      components,
      createdAt: iso(row, 'createdAt', 'scheme'),
      updatedAt: iso(row, 'updatedAt', 'scheme'),
    };
  });
  const subjects: WSubject[] = arr(root.subjects, 'subjects', MAX.subjects).map((item, index) => {
    const row = obj(item, `subjects[${index}]`);
    return {
      id: str(row, 'id', 'subject', { max: 200 }),
      classId: str(row, 'classId', 'subject', { max: 200 }),
      name: str(row, 'name', 'subject', { max: 120 }),
      code: str(row, 'code', 'subject', { max: 20 }),
      schemeId: str(row, 'schemeId', 'subject', { max: 200 }),
      includeInOverall: bool(row, 'includeInOverall', 'subject', true),
      assignedToMe: bool(row, 'assignedToMe', 'subject', true),
      teacherLabel: str(row, 'teacherLabel', 'subject', { optional: true, max: 120 }),
      createdAt: iso(row, 'createdAt', 'subject'),
      updatedAt: iso(row, 'updatedAt', 'subject'),
    };
  });

  const marksRoot = obj(root.marks ?? {}, 'marks');
  const markEntries = Object.entries(marksRoot);
  if (markEntries.length > MAX.marks) bad('marks has too many entries.');
  const marks: Record<string, WMark> = {};
  for (const [key, value] of markEntries) {
    const row = obj(value, `marks[${key}]`);
    marks[key] = {
      learnerId: str(row, 'learnerId', 'mark', { max: 200 }),
      subjectId: str(row, 'subjectId', 'mark', { max: 200 }),
      componentId: str(row, 'componentId', 'mark', { max: 200 }),
      value: nullableNum(row, 'value', 'mark'),
      updatedAt: iso(row, 'updatedAt', 'mark'),
    };
  }

  const finalizations: Record<string, WFinalization> = {};
  for (const [key, value] of Object.entries(obj(root.finalizations ?? {}, 'finalizations'))) {
    const row = obj(value, `finalizations[${key}]`);
    const scope = str(row, 'scope', 'finalization', { max: 20 });
    if (scope !== 'subject' && scope !== 'overall') bad('finalization scope is invalid.');
    finalizations[key] = {
      id: str(row, 'id', 'finalization', { max: 200 }),
      scope,
      subjectId: str(row, 'subjectId', 'finalization', { optional: true, max: 200 }) || undefined,
      classId: str(row, 'classId', 'finalization', { max: 200 }),
      finalizedAt: iso(row, 'finalizedAt', 'finalization'),
      finalizedBy: str(row, 'finalizedBy', 'finalization', { max: 200 }),
      note: str(row, 'note', 'finalization', { optional: true, max: 1000 }) || undefined,
      reopenedAt: str(row, 'reopenedAt', 'finalization', { optional: true, max: 100 }) || undefined,
      reopenedBy: str(row, 'reopenedBy', 'finalization', { optional: true, max: 200 }) || undefined,
    };
  }

  const interventions: WIntervention[] = arr(
    root.interventions ?? [],
    'interventions',
    MAX.interventions,
  ).map((item, index) => {
    const row = obj(item, `interventions[${index}]`);
    const status = str(row, 'status', 'intervention', { max: 20 });
    const improvement = str(row, 'improvementStatus', 'intervention', { max: 30 });
    if (!['planned', 'in-progress', 'completed', 'cancelled'].includes(status))
      bad('intervention status is invalid.');
    if (!['pending', 'improved', 'not-improved', 'continued-support'].includes(improvement))
      bad('intervention improvement status is invalid.');
    return {
      id: str(row, 'id', 'intervention', { max: 200 }),
      classId: str(row, 'classId', 'intervention', { max: 200 }),
      learnerId: str(row, 'learnerId', 'intervention', { optional: true, max: 200 }) || undefined,
      groupLabel: str(row, 'groupLabel', 'intervention', { optional: true, max: 120 }) || undefined,
      subjectId: str(row, 'subjectId', 'intervention', { optional: true, max: 200 }) || undefined,
      topic: str(row, 'topic', 'intervention', { max: 300 }),
      observedDifficulty: str(row, 'observedDifficulty', 'intervention', { max: 2000 }),
      suggestedIntervention: str(row, 'suggestedIntervention', 'intervention', { max: 2000 }),
      actionTaken: str(row, 'actionTaken', 'intervention', { max: 2000 }),
      startedAt: str(row, 'startedAt', 'intervention', { max: 40 }),
      followUpAt: str(row, 'followUpAt', 'intervention', { max: 40 }),
      status: status as WIntervention['status'],
      improvementStatus: improvement as WIntervention['improvementStatus'],
      teacherNotes: str(row, 'teacherNotes', 'intervention', { optional: true, max: 4000 }),
      subsequentPerformance: nullableNum(row, 'subsequentPerformance', 'intervention'),
      evidence: str(row, 'evidence', 'intervention', { optional: true, max: 2000 }),
      createdAt: iso(row, 'createdAt', 'intervention'),
      updatedAt: iso(row, 'updatedAt', 'intervention'),
    };
  });

  const observations: WObservation[] = arr(
    root.observations ?? [],
    'observations',
    MAX.interventions,
  ).map((item, index) => {
    const row = obj(item, `observations[${index}]`);
    return {
      id: str(row, 'id', 'observation', { max: 200 }),
      classId: str(row, 'classId', 'observation', { max: 200 }),
      learnerId: str(row, 'learnerId', 'observation', { max: 200 }),
      subjectId: str(row, 'subjectId', 'observation', { optional: true, max: 200 }) || undefined,
      note: str(row, 'note', 'observation', { max: 4000 }),
      createdAt: iso(row, 'createdAt', 'observation'),
      updatedAt: iso(row, 'updatedAt', 'observation'),
    };
  });

  const riskAcknowledgements: WRisk[] = arr(
    root.riskAcknowledgements ?? [],
    'riskAcknowledgements',
    MAX.interventions,
  ).map((item, index) => {
    const row = obj(item, `riskAcknowledgements[${index}]`);
    const status = str(row, 'status', 'risk', { max: 20 });
    if (!['acknowledged', 'dismissed', 'follow-up'].includes(status))
      bad('risk status is invalid.');
    return {
      id: str(row, 'id', 'risk', { max: 200 }),
      classId: str(row, 'classId', 'risk', { max: 200 }),
      learnerId: str(row, 'learnerId', 'risk', { max: 200 }),
      indicatorKey: str(row, 'indicatorKey', 'risk', { max: 120 }),
      status: status as WRisk['status'],
      note: str(row, 'note', 'risk', { optional: true, max: 1000 }),
      updatedAt: iso(row, 'updatedAt', 'risk'),
    };
  });

  const settingsRow = obj(root.settings ?? {}, 'settings');
  const weighting = str(settingsRow, 'overallWeighting', 'settings', { optional: true, max: 10 });
  const settings: WSettings = {
    teacherName: str(settingsRow, 'teacherName', 'settings', { optional: true, max: 160 }),
    schoolName: str(settingsRow, 'schoolName', 'settings', { optional: true, max: 160 }),
    passThreshold: nullableNum(settingsRow, 'passThreshold', 'settings'),
    defaultSchemeId:
      str(settingsRow, 'defaultSchemeId', 'settings', { optional: true, max: 200 }) || null,
    overallWeighting: weighting === 'custom' ? 'custom' : 'equal',
    subjectWeights: {},
    strengthThreshold: num(settingsRow, 'strengthThreshold', 'settings', 70),
    supportThreshold: num(settingsRow, 'supportThreshold', 'settings', 40),
    targetThreshold: num(settingsRow, 'targetThreshold', 'settings', 60),
    declineThreshold: num(settingsRow, 'declineThreshold', 'settings', 5),
    lockTimeoutMinutes: num(settingsRow, 'lockTimeoutMinutes', 'settings', 15),
    activeAcademicYearId:
      str(settingsRow, 'activeAcademicYearId', 'settings', { optional: true, max: 200 }) || null,
    activeTermId:
      str(settingsRow, 'activeTermId', 'settings', { optional: true, max: 200 }) || null,
    activeClassId:
      str(settingsRow, 'activeClassId', 'settings', { optional: true, max: 200 }) || null,
  };
  const weights = obj(settingsRow.subjectWeights ?? {}, 'settings.subjectWeights');
  for (const [key, value] of Object.entries(weights)) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
      bad('subject weight is invalid.');
    settings.subjectWeights[key] = value;
  }
  for (const threshold of [
    settings.strengthThreshold,
    settings.supportThreshold,
    settings.targetThreshold,
  ]) {
    if (threshold < 0 || threshold > 100) bad('performance thresholds must be between 0 and 100.');
  }
  if (!(settings.lockTimeoutMinutes >= 1 && settings.lockTimeoutMinutes <= 240))
    bad('lock timeout is invalid.');

  // Referential integrity.
  unique(
    academicYears.map((row) => row.id),
    'academicYears',
  );
  unique(
    terms.map((row) => row.id),
    'terms',
  );
  unique(
    classes.map((row) => row.id),
    'classes',
  );
  unique(
    learners.map((row) => row.id),
    'learners',
  );
  unique(
    subjects.map((row) => row.id),
    'subjects',
  );
  unique(
    schemes.map((row) => row.id),
    'schemes',
  );
  const yearIds = new Set(academicYears.map((row) => row.id));
  const termIds = new Set(terms.map((row) => row.id));
  const classIds = new Set(classes.map((row) => row.id));
  const learnerById = new Map(learners.map((row) => [row.id, row]));
  const subjectById = new Map(subjects.map((row) => [row.id, row]));
  const schemeById = new Map(schemes.map((row) => [row.id, row]));
  for (const term of terms)
    if (!yearIds.has(term.academicYearId)) bad('term references a missing year.');
  for (const cls of classes) if (!termIds.has(cls.termId)) bad('class references a missing term.');
  for (const learner of learners)
    if (!classIds.has(learner.classId)) bad('learner references a missing class.');
  for (const subject of subjects) {
    if (!classIds.has(subject.classId)) bad('subject references a missing class.');
    if (!schemeById.has(subject.schemeId)) bad('subject references a missing scheme.');
  }
  for (const [key, mark] of Object.entries(marks)) {
    const learner = learnerById.get(mark.learnerId);
    const subject = subjectById.get(mark.subjectId);
    if (!learner || !subject) bad(`mark ${key} references a missing learner or subject.`);
    if (learner.classId !== subject.classId) bad(`mark ${key} crosses classes.`);
    const scheme = schemeById.get(subject.schemeId)!;
    const component = scheme.components.find((item) => item.id === mark.componentId);
    if (!component) bad(`mark ${key} references a missing component.`);
    if (mark.value !== null && (mark.value < 0 || mark.value > component.max)) {
      bad(`mark ${key} is outside 0–${component.max}.`);
    }
  }
  for (const finalization of Object.values(finalizations)) {
    if (!classIds.has(finalization.classId)) bad('finalization references a missing class.');
    if (finalization.subjectId && !subjectById.has(finalization.subjectId)) {
      bad('finalization references a missing subject.');
    }
  }
  for (const row of interventions) {
    if (!classIds.has(row.classId)) bad('intervention references a missing class.');
    if (row.learnerId && !learnerById.has(row.learnerId))
      bad('intervention references a missing learner.');
    if (row.subjectId && !subjectById.has(row.subjectId))
      bad('intervention references a missing subject.');
  }
  for (const row of observations) {
    if (!classIds.has(row.classId) || !learnerById.has(row.learnerId))
      bad('observation reference is invalid.');
    if (row.subjectId && !subjectById.has(row.subjectId)) bad('observation subject is invalid.');
  }
  for (const row of riskAcknowledgements) {
    if (!classIds.has(row.classId) || !learnerById.has(row.learnerId))
      bad('risk acknowledgement reference is invalid.');
  }

  return {
    schemaVersion,
    revision: num(root, 'revision', 'workspace', 0),
    academicYears,
    terms,
    classes,
    learners,
    subjects,
    schemes,
    marks,
    finalizations,
    audits: [],
    interventions,
    observations,
    riskAcknowledgements,
    settings,
    createdAt:
      str(root, 'createdAt', 'workspace', { optional: true, max: 50 }) || new Date().toISOString(),
    updatedAt:
      str(root, 'updatedAt', 'workspace', { optional: true, max: 50 }) || new Date().toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* Trusted mapping: workspace payload -> normalized tables             */
/* ------------------------------------------------------------------ */

export interface ApplySummary {
  classes: number;
  learners: number;
  subjects: number;
  marks: number;
  deletedClasses: number;
}

export async function applyWorkspace(
  ctx: MutationCtx,
  userId: Id<'users'>,
  payload: WorkspacePayload,
): Promise<ApplySummary> {
  const now = new Date().toISOString();

  // The offline snapshot path is a Class Teacher tool. A subject teacher or
  // viewer may read the class but must never replace its structure.
  for (const cls of payload.classes) {
    const existing = await ctx.db
      .query('classes')
      .withIndex('by_clientId', (q) => q.eq('clientId', cls.id))
      .unique();
    if (!existing) continue;
    const membership = await ctx.db
      .query('classMemberships')
      .withIndex('by_classId_userId', (q) => q.eq('classId', existing._id).eq('userId', userId))
      .unique();
    if (
      !membership ||
      membership.status !== 'active' ||
      classRole(membership.role) !== 'class_teacher'
    ) {
      throw new Error('FORBIDDEN: only the Class Teacher can replace this workspace.');
    }
  }

  const classIdByClient = new Map<string, Id<'classes'>>();
  const classOwnerByClient = new Map<string, Id<'users'>>();
  const termIdByClient = new Map<string, Id<'terms'>>();
  const yearIdByClient = new Map<string, Id<'academicYears'>>();

  for (const year of payload.academicYears) {
    const existing = await ctx.db
      .query('academicYears')
      .withIndex('by_clientId', (q) => q.eq('clientId', year.id))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        name: year.name,
        updatedAt: year.updatedAt,
        revision: existing.revision + 1,
      });
      yearIdByClient.set(year.id, existing._id);
    } else {
      yearIdByClient.set(
        year.id,
        await ctx.db.insert('academicYears', {
          ownerUserId: userId,
          clientId: year.id,
          name: year.name,
          createdAt: year.createdAt,
          updatedAt: year.updatedAt,
          revision: 1,
        }),
      );
    }
  }
  for (const term of payload.terms) {
    const yearId = yearIdByClient.get(term.academicYearId);
    if (!yearId) throw new Error('Invalid workspace: term has no year.');
    const existing = await ctx.db
      .query('terms')
      .withIndex('by_clientId', (q) => q.eq('clientId', term.id))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        name: term.name,
        sequence: term.sequence,
        academicYearId: yearId,
        updatedAt: term.updatedAt,
        revision: existing.revision + 1,
      });
      termIdByClient.set(term.id, existing._id);
    } else {
      termIdByClient.set(
        term.id,
        await ctx.db.insert('terms', {
          ownerUserId: userId,
          clientId: term.id,
          academicYearId: yearId,
          name: term.name,
          sequence: term.sequence,
          createdAt: term.createdAt,
          updatedAt: term.updatedAt,
          revision: 1,
        }),
      );
    }
  }

  for (const cls of payload.classes) {
    const termId = termIdByClient.get(cls.termId);
    if (!termId) throw new Error('Invalid workspace: class has no term.');
    const existing = await ctx.db
      .query('classes')
      .withIndex('by_clientId', (q) => q.eq('clientId', cls.id))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        name: cls.name,
        level: cls.level,
        owopEnabled: cls.owopEnabled,
        termId,
        updatedAt: cls.updatedAt,
        revision: existing.revision + 1,
      });
      classIdByClient.set(cls.id, existing._id);
      classOwnerByClient.set(cls.id, existing.ownerUserId);
    } else {
      classIdByClient.set(
        cls.id,
        await ctx.db.insert('classes', {
          ownerUserId: userId,
          clientId: cls.id,
          termId,
          name: cls.name,
          level: cls.level,
          ...(cls.owopEnabled !== undefined ? { owopEnabled: cls.owopEnabled } : {}),
          createdAt: cls.createdAt,
          updatedAt: cls.updatedAt,
          revision: 1,
        }),
      );
      classOwnerByClient.set(cls.id, userId);
    }
    const classId = classIdByClient.get(cls.id)!;
    const membership = await ctx.db
      .query('classMemberships')
      .withIndex('by_classId_userId', (q) => q.eq('classId', classId).eq('userId', userId))
      .unique();
    if (!membership) {
      await ctx.db.insert('classMemberships', {
        classId,
        userId,
        role: 'class_teacher',
        permissions: { view: true, enterMarks: true, edit: true, finalize: true },
        status: 'active',
        acceptedAt: now,
        createdAt: now,
        updatedAt: now,
      });
    } else if (classRole(membership.role) !== 'class_teacher') {
      throw new Error('FORBIDDEN: only the Class Teacher can replace this workspace.');
    }
  }

  // Delete classes this teacher administers that are no longer in the
  // workspace. A subject teacher's classes are never deleted here.
  const keptClassIds = new Set(classIdByClient.values());
  const administered = (
    await ctx.db
      .query('classMemberships')
      .withIndex('by_userId', (q) => q.eq('userId', userId))
      .collect()
  ).filter(
    (membership) =>
      membership.status === 'active' && classRole(membership.role) === 'class_teacher',
  );
  let deletedClasses = 0;
  for (const membership of administered) {
    if (keptClassIds.has(membership.classId)) continue;
    const cls = await ctx.db.get(membership.classId);
    if (!cls) continue;
    await deleteClassCascade(ctx, cls._id);
    await ctx.db.delete(cls._id);
    deletedClasses += 1;
  }

  let learnerCount = 0;
  let subjectCount = 0;
  let markCount = 0;

  for (const classRaw of payload.classes) {
    const classId = classIdByClient.get(classRaw.id)!;
    const learners = payload.learners.filter((learner) => learner.classId === classRaw.id);
    const subjects = payload.subjects.filter((subject) => subject.classId === classRaw.id);
    const schemes = payload.schemes.filter((scheme) =>
      subjects.some((subject) => subject.schemeId === scheme.id),
    );
    // Subjects taught by someone else are shared records. An owner's snapshot
    // must never delete them or their marks just because they are absent from
    // that owner's local copy.
    const sharedSubjectIds = new Set<Id<'subjects'>>(
      (
        await ctx.db
          .query('teachingAssignments')
          .withIndex('by_classId', (q) => q.eq('classId', classId))
          .collect()
      )
        .filter((assignment) => assignment.userId !== userId)
        .map((assignment) => assignment.subjectId),
    );
    const learnerIdByClient = new Map<string, Id<'learners'>>();
    const subjectIdByClient = new Map<string, Id<'subjects'>>();
    const schemeIdByClient = new Map<string, Id<'assessmentSchemes'>>();
    const componentIdByClient = new Map<string, Id<'assessmentComponents'>>();

    const ownerUserId = classOwnerByClient.get(classRaw.id) ?? userId;
    for (const learner of learners) {
      const existing = await ctx.db
        .query('learners')
        .withIndex('by_classId_clientId', (q) =>
          q.eq('classId', classId).eq('clientId', learner.id),
        )
        .unique();
      const masterId = learner.masterId ?? learner.id;
      const admissionFields =
        learner.admissionNumber !== undefined
          ? {
              admissionNumber: cleanAdmissionNumber(learner.admissionNumber),
              admissionNumberNormalized: normalizeAdmissionNumber(learner.admissionNumber),
            }
          : {};
      let learnerId: Id<'learners'>;
      if (existing) {
        await ctx.db.patch(existing._id, {
          fullName: learner.fullName,
          normalizedName: learner.normalizedName,
          masterId,
          ...admissionFields,
          gender: learner.gender ?? 'unspecified',
          status: learner.status,
          updatedAt: learner.updatedAt,
          revision: existing.revision + 1,
        });
        learnerId = existing._id;
        learnerIdByClient.set(learner.id, learnerId);
      } else {
        learnerId = await ctx.db.insert('learners', {
          classId,
          clientId: learner.id,
          masterId,
          fullName: learner.fullName,
          normalizedName: learner.normalizedName,
          ...admissionFields,
          gender: learner.gender ?? 'unspecified',
          status: learner.status,
          createdBy: userId,
          createdAt: learner.createdAt,
          updatedAt: learner.updatedAt,
          revision: 1,
        });
        learnerIdByClient.set(learner.id, learnerId);
      }
      if (learner.admissionNumber !== undefined || !existing) {
        await syncLearnerAdmissionNumber(ctx, {
          ownerUserId,
          classId,
          learnerId,
          masterId,
          admissionNumber: learner.admissionNumber,
        });
      }
      learnerCount += 1;
    }
    const keptLearnerIds = new Set(learnerIdByClient.values());
    for (const learner of await ctx.db
      .query('learners')
      .withIndex('by_classId', (q) => q.eq('classId', classId))
      .collect()) {
      if (keptLearnerIds.has(learner._id)) continue;
      for (const mark of await ctx.db
        .query('marks')
        .withIndex('by_learnerId', (q) => q.eq('learnerId', learner._id))
        .collect()) {
        await ctx.db.delete(mark._id);
      }
      for (const result of await ctx.db
        .query('subjectResults')
        .withIndex('by_learnerId', (q) => q.eq('learnerId', learner._id))
        .collect()) {
        await ctx.db.delete(result._id);
      }
      for (const result of await ctx.db
        .query('overallResults')
        .withIndex('by_learnerId', (q) => q.eq('learnerId', learner._id))
        .collect()) {
        await ctx.db.delete(result._id);
      }
      await deleteLearnerAdmissionRows(ctx, learner._id);
      await ctx.db.delete(learner._id);
    }

    for (const schemeRaw of schemes) {
      const existing = await ctx.db
        .query('assessmentSchemes')
        .withIndex('by_classId_clientId', (q) =>
          q.eq('classId', classId).eq('clientId', schemeRaw.id),
        )
        .unique();
      let schemeId: Id<'assessmentSchemes'>;
      if (existing) {
        await ctx.db.patch(existing._id, {
          name: schemeRaw.name,
          examScaleMax: schemeRaw.examScaleMax,
          updatedAt: schemeRaw.updatedAt,
          revision: existing.revision + 1,
        });
        schemeId = existing._id;
      } else {
        schemeId = await ctx.db.insert('assessmentSchemes', {
          classId,
          clientId: schemeRaw.id,
          name: schemeRaw.name,
          examScaleMax: schemeRaw.examScaleMax,
          createdAt: schemeRaw.createdAt,
          updatedAt: schemeRaw.updatedAt,
          revision: 1,
        });
      }
      schemeIdByClient.set(schemeRaw.id, schemeId);
      for (const component of schemeRaw.components) {
        const existingComponent = await ctx.db
          .query('assessmentComponents')
          .withIndex('by_schemeId_clientId', (q) =>
            q.eq('schemeId', schemeId).eq('clientId', component.id),
          )
          .unique();
        if (existingComponent) {
          await ctx.db.patch(existingComponent._id, {
            name: component.name,
            kind: component.kind,
            max: component.max,
            order: component.order,
          });
          componentIdByClient.set(component.id, existingComponent._id);
        } else {
          componentIdByClient.set(
            component.id,
            await ctx.db.insert('assessmentComponents', {
              schemeId,
              clientId: component.id,
              name: component.name,
              kind: component.kind,
              max: component.max,
              order: component.order,
              createdAt: now,
            }),
          );
        }
      }
    }

    for (const subject of subjects) {
      const schemeId = schemeIdByClient.get(subject.schemeId);
      if (!schemeId) throw new Error('Invalid workspace: subject has no scheme.');
      const existing = await ctx.db
        .query('subjects')
        .withIndex('by_classId_clientId', (q) =>
          q.eq('classId', classId).eq('clientId', subject.id),
        )
        .unique();
      let subjectId: Id<'subjects'>;
      if (existing) {
        await ctx.db.patch(existing._id, {
          name: subject.name,
          code: subject.code,
          schemeId,
          includeInOverall: subject.includeInOverall,
          teacherLabel: subject.teacherLabel,
          updatedAt: subject.updatedAt,
          revision: existing.revision + 1,
        });
        subjectId = existing._id;
      } else {
        subjectId = await ctx.db.insert('subjects', {
          classId,
          clientId: subject.id,
          name: subject.name,
          code: subject.code,
          schemeId,
          includeInOverall: subject.includeInOverall,
          teacherLabel: subject.teacherLabel,
          createdAt: subject.createdAt,
          updatedAt: subject.updatedAt,
          revision: 1,
        });
      }
      subjectIdByClient.set(subject.id, subjectId);
      const assignment = await ctx.db
        .query('teachingAssignments')
        .withIndex('by_subjectId_userId', (q) => q.eq('subjectId', subjectId).eq('userId', userId))
        .unique();
      if (subject.assignedToMe !== false) {
        if (assignment) {
          await ctx.db.patch(assignment._id, {
            canEnterMarks: true,
            canFinalize: true,
            updatedAt: now,
          });
        } else {
          await ctx.db.insert('teachingAssignments', {
            classId,
            subjectId,
            userId,
            canEnterMarks: true,
            canFinalize: true,
            createdAt: now,
            updatedAt: now,
          });
        }
      } else if (assignment) {
        await ctx.db.delete(assignment._id);
      }
      subjectCount += 1;
    }
    const keptSubjectIds = new Set(subjectIdByClient.values());
    for (const subject of await ctx.db
      .query('subjects')
      .withIndex('by_classId', (q) => q.eq('classId', classId))
      .collect()) {
      if (keptSubjectIds.has(subject._id)) continue;
      if (sharedSubjectIds.has(subject._id)) continue;
      for (const mark of await ctx.db
        .query('marks')
        .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
        .collect()) {
        await ctx.db.delete(mark._id);
      }
      for (const result of await ctx.db
        .query('subjectResults')
        .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
        .collect()) {
        await ctx.db.delete(result._id);
      }
      await ctx.db.delete(subject._id);
    }
    // Keep the schemes of shared subjects: deleting a scheme cascades to its
    // components and silently orphans another teacher's marks.
    const sharedSchemeIds = new Set<Id<'assessmentSchemes'>>();
    for (const subject of await ctx.db
      .query('subjects')
      .withIndex('by_classId', (q) => q.eq('classId', classId))
      .collect()) {
      if (sharedSubjectIds.has(subject._id)) sharedSchemeIds.add(subject.schemeId);
    }
    for (const scheme of await ctx.db
      .query('assessmentSchemes')
      .withIndex('by_classId', (q) => q.eq('classId', classId))
      .collect()) {
      if (new Set(schemeIdByClient.values()).has(scheme._id)) continue;
      if (sharedSchemeIds.has(scheme._id)) continue;
      for (const component of await ctx.db
        .query('assessmentComponents')
        .withIndex('by_schemeId', (q) => q.eq('schemeId', scheme._id))
        .collect()) {
        await ctx.db.delete(component._id);
      }
      await ctx.db.delete(scheme._id);
    }

    for (const [key, mark] of Object.entries(payload.marks)) {
      const subjectId = subjectIdByClient.get(mark.subjectId);
      const learnerId = learnerIdByClient.get(mark.learnerId);
      const componentId = componentIdByClient.get(mark.componentId);
      if (!subjectId || !learnerId || !componentId) continue;
      const existing = await ctx.db
        .query('marks')
        .withIndex('by_subjectId_clientId', (q) => q.eq('subjectId', subjectId).eq('clientId', key))
        .unique();
      if (existing) {
        await ctx.db.patch(existing._id, {
          value: mark.value,
          enteredBy: userId,
          updatedAt: mark.updatedAt,
          revision: existing.revision + 1,
        });
      } else {
        await ctx.db.insert('marks', {
          classId,
          clientId: key,
          subjectId,
          learnerId,
          componentId,
          value: mark.value,
          enteredBy: userId,
          createdAt: mark.updatedAt,
          updatedAt: mark.updatedAt,
          revision: 1,
        });
      }
      markCount += 1;
    }
    for (const subjectId of subjectIdByClient.values()) {
      if (sharedSubjectIds.has(subjectId)) continue;
      for (const mark of await ctx.db
        .query('marks')
        .withIndex('by_subjectId', (q) => q.eq('subjectId', subjectId))
        .collect()) {
        if (!(mark.clientId in payload.marks)) await ctx.db.delete(mark._id);
      }
    }

    for (const finalization of Object.values(payload.finalizations).filter(
      (row) => row.classId === classRaw.id,
    )) {
      const subjectId = finalization.subjectId
        ? subjectIdByClient.get(finalization.subjectId)
        : undefined;
      if (finalization.scope === 'subject' && !subjectId) continue;
      const existing = await ctx.db
        .query('finalizations')
        .withIndex('by_classId_clientId', (q) =>
          q.eq('classId', classId).eq('clientId', finalization.id),
        )
        .unique();
      const data = {
        classId,
        clientId: finalization.id,
        scope: finalization.scope,
        subjectId,
        finalizedBy: userId,
        finalizedAt: finalization.finalizedAt,
        reopenedBy: finalization.reopenedAt ? userId : undefined,
        reopenedAt: finalization.reopenedAt,
        note: finalization.note,
      };
      if (existing) await ctx.db.patch(existing._id, data);
      else await ctx.db.insert('finalizations', data);
    }
    const keptFinalizations = new Set(
      Object.values(payload.finalizations)
        .filter((row) => row.classId === classRaw.id)
        .map((row) => row.id),
    );
    for (const row of await ctx.db
      .query('finalizations')
      .withIndex('by_classId_scope', (q) => q.eq('classId', classId))
      .collect()) {
      if (!keptFinalizations.has(row.clientId)) await ctx.db.delete(row._id);
    }

    for (const intervention of payload.interventions.filter((row) => row.classId === classRaw.id)) {
      const existing = await ctx.db
        .query('interventions')
        .withIndex('by_classId_clientId', (q) =>
          q.eq('classId', classId).eq('clientId', intervention.id),
        )
        .unique();
      const data = {
        classId,
        clientId: intervention.id,
        learnerId: intervention.learnerId
          ? learnerIdByClient.get(intervention.learnerId)
          : undefined,
        groupLabel: intervention.groupLabel,
        subjectId: intervention.subjectId
          ? subjectIdByClient.get(intervention.subjectId)
          : undefined,
        topic: intervention.topic,
        observedDifficulty: intervention.observedDifficulty,
        suggestedIntervention: intervention.suggestedIntervention,
        actionTaken: intervention.actionTaken,
        startedAt: intervention.startedAt,
        followUpAt: intervention.followUpAt,
        status: intervention.status,
        improvementStatus: intervention.improvementStatus,
        teacherNotes: intervention.teacherNotes,
        subsequentPerformance: intervention.subsequentPerformance,
        evidence: intervention.evidence,
        createdBy: userId,
        createdAt: intervention.createdAt,
        updatedAt: intervention.updatedAt,
        revision: (existing?.revision ?? 0) + 1,
      };
      if (existing) await ctx.db.patch(existing._id, data);
      else await ctx.db.insert('interventions', data);
    }
    const keptInterventions = new Set(
      payload.interventions.filter((row) => row.classId === classRaw.id).map((row) => row.id),
    );
    for (const row of await ctx.db
      .query('interventions')
      .withIndex('by_classId', (q) => q.eq('classId', classId))
      .collect()) {
      if (!keptInterventions.has(row.clientId)) await ctx.db.delete(row._id);
    }

    for (const observation of payload.observations.filter((row) => row.classId === classRaw.id)) {
      const existing = await ctx.db
        .query('observations')
        .withIndex('by_classId_clientId', (q) =>
          q.eq('classId', classId).eq('clientId', observation.id),
        )
        .unique();
      const data = {
        classId,
        clientId: observation.id,
        learnerId: learnerIdByClient.get(observation.learnerId)!,
        subjectId: observation.subjectId ? subjectIdByClient.get(observation.subjectId) : undefined,
        note: observation.note,
        createdBy: userId,
        createdAt: observation.createdAt,
        updatedAt: observation.updatedAt,
        revision: (existing?.revision ?? 0) + 1,
      };
      if (existing) await ctx.db.patch(existing._id, data);
      else await ctx.db.insert('observations', data);
    }
    const keptObservations = new Set(
      payload.observations.filter((row) => row.classId === classRaw.id).map((row) => row.id),
    );
    for (const row of await ctx.db
      .query('observations')
      .withIndex('by_classId', (q) => q.eq('classId', classId))
      .collect()) {
      if (!keptObservations.has(row.clientId)) await ctx.db.delete(row._id);
    }

    for (const risk of payload.riskAcknowledgements.filter((row) => row.classId === classRaw.id)) {
      const existing = await ctx.db
        .query('riskAcknowledgements')
        .withIndex('by_classId_clientId', (q) => q.eq('classId', classId).eq('clientId', risk.id))
        .unique();
      const data = {
        classId,
        clientId: risk.id,
        learnerId: learnerIdByClient.get(risk.learnerId)!,
        indicatorKey: risk.indicatorKey,
        status: risk.status,
        note: risk.note,
        updatedBy: userId,
        updatedAt: risk.updatedAt,
        revision: (existing?.revision ?? 0) + 1,
      };
      if (existing) await ctx.db.patch(existing._id, data);
      else await ctx.db.insert('riskAcknowledgements', data);
    }
    const keptRisk = new Set(
      payload.riskAcknowledgements
        .filter((row) => row.classId === classRaw.id)
        .map((row) => row.id),
    );
    for (const row of await ctx.db
      .query('riskAcknowledgements')
      .withIndex('by_classId_learnerId_indicatorKey', (q) => q.eq('classId', classId))
      .collect()) {
      if (!keptRisk.has(row.clientId)) await ctx.db.delete(row._id);
    }
  }

  // Remove years and terms that are no longer present.
  const keptTermIds = new Set(termIdByClient.values());
  for (const term of await ctx.db
    .query('terms')
    .withIndex('by_ownerUserId', (q) => q.eq('ownerUserId', userId))
    .collect()) {
    if (!keptTermIds.has(term._id)) await ctx.db.delete(term._id);
  }
  const keptYearIds = new Set(yearIdByClient.values());
  for (const year of await ctx.db
    .query('academicYears')
    .withIndex('by_ownerUserId', (q) => q.eq('ownerUserId', userId))
    .collect()) {
    if (!keptYearIds.has(year._id)) await ctx.db.delete(year._id);
  }

  const settings = await ctx.db
    .query('teacherSettings')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .unique();
  if (settings) {
    await ctx.db.patch(settings._id, {
      passThreshold: payload.settings.passThreshold,
      overallWeighting: payload.settings.overallWeighting,
      subjectWeights: payload.settings.subjectWeights,
      strengthThreshold: payload.settings.strengthThreshold,
      supportThreshold: payload.settings.supportThreshold,
      targetThreshold: payload.settings.targetThreshold,
      lockTimeoutMinutes: payload.settings.lockTimeoutMinutes,
      updatedAt: now,
    });
  }

  return {
    classes: payload.classes.length,
    learners: learnerCount,
    subjects: subjectCount,
    marks: markCount,
    deletedClasses,
  };
}

async function deleteClassCascade(ctx: MutationCtx, classId: Id<'classes'>) {
  for (const subject of await ctx.db
    .query('subjects')
    .withIndex('by_classId', (q) => q.eq('classId', classId))
    .collect()) {
    for (const mark of await ctx.db
      .query('marks')
      .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
      .collect()) {
      await ctx.db.delete(mark._id);
    }
    for (const result of await ctx.db
      .query('subjectResults')
      .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
      .collect()) {
      await ctx.db.delete(result._id);
    }
    await ctx.db.delete(subject._id);
  }
  for (const scheme of await ctx.db
    .query('assessmentSchemes')
    .withIndex('by_classId', (q) => q.eq('classId', classId))
    .collect()) {
    for (const component of await ctx.db
      .query('assessmentComponents')
      .withIndex('by_schemeId', (q) => q.eq('schemeId', scheme._id))
      .collect()) {
      await ctx.db.delete(component._id);
    }
    await ctx.db.delete(scheme._id);
  }
  for (const learner of await ctx.db
    .query('learners')
    .withIndex('by_classId', (q) => q.eq('classId', classId))
    .collect()) {
    for (const mark of await ctx.db
      .query('marks')
      .withIndex('by_learnerId', (q) => q.eq('learnerId', learner._id))
      .collect()) {
      await ctx.db.delete(mark._id);
    }
    for (const result of await ctx.db
      .query('subjectResults')
      .withIndex('by_learnerId', (q) => q.eq('learnerId', learner._id))
      .collect()) {
      await ctx.db.delete(result._id);
    }
    for (const result of await ctx.db
      .query('overallResults')
      .withIndex('by_learnerId', (q) => q.eq('learnerId', learner._id))
      .collect()) {
      await ctx.db.delete(result._id);
    }
    await deleteLearnerAdmissionRows(ctx, learner._id);
    await ctx.db.delete(learner._id);
  }
  for (const row of await ctx.db
    .query('overallResults')
    .withIndex('by_classId', (q) => q.eq('classId', classId))
    .collect()) {
    await ctx.db.delete(row._id);
  }
  for (const table of ['finalizations'] as const) {
    for (const row of await ctx.db
      .query(table)
      .withIndex('by_classId_scope', (q) => q.eq('classId', classId))
      .collect()) {
      await ctx.db.delete(row._id);
    }
  }
  for (const row of await ctx.db
    .query('interventions')
    .withIndex('by_classId', (q) => q.eq('classId', classId))
    .collect()) {
    await ctx.db.delete(row._id);
  }
  for (const row of await ctx.db
    .query('observations')
    .withIndex('by_classId', (q) => q.eq('classId', classId))
    .collect()) {
    await ctx.db.delete(row._id);
  }
  for (const row of await ctx.db
    .query('riskAcknowledgements')
    .withIndex('by_classId_learnerId_indicatorKey', (q) => q.eq('classId', classId))
    .collect()) {
    await ctx.db.delete(row._id);
  }
  for (const row of await ctx.db
    .query('performanceSnapshots')
    .withIndex('by_classId', (q) => q.eq('classId', classId))
    .collect()) {
    await ctx.db.delete(row._id);
  }
  for (const membership of await ctx.db
    .query('classMemberships')
    .withIndex('by_classId_userId', (q) => q.eq('classId', classId))
    .collect()) {
    await ctx.db.delete(membership._id);
  }
}

/* ------------------------------------------------------------------ */
/* Trusted projection: normalized tables -> workspace payload          */
/* ------------------------------------------------------------------ */

export async function buildWorkspace(
  ctx: QueryCtx,
  userId: Id<'users'>,
  clientId: string,
): Promise<WorkspacePayload> {
  // A teacher pulls every class they are an active member of, so a completed
  // handover gives the new Class Teacher the same records as the old one.
  const memberships = (
    await ctx.db
      .query('classMemberships')
      .withIndex('by_userId', (q) => q.eq('userId', userId))
      .collect()
  ).filter((membership) => membership.status === 'active');
  const classById = new Map<Id<'classes'>, Doc<'classes'>>();
  for (const membership of memberships) {
    const cls = await ctx.db.get(membership.classId);
    if (cls) classById.set(cls._id, cls);
  }
  const classes = [...classById.values()];
  const termById = new Map<Id<'terms'>, Doc<'terms'>>();
  const yearById = new Map<Id<'academicYears'>, Doc<'academicYears'>>();
  for (const cls of classes) {
    const term = await ctx.db.get(cls.termId);
    if (term) {
      termById.set(term._id, term);
      const year = await ctx.db.get(term.academicYearId);
      if (year) yearById.set(year._id, year);
    }
  }
  const terms = [...termById.values()];
  const years = [...yearById.values()];
  const settings = await ctx.db
    .query('teacherSettings')
    .withIndex('by_userId', (q) => q.eq('userId', userId))
    .unique();
  const meta = await ctx.db
    .query('syncMetadata')
    .withIndex('by_userId_clientId', (q) => q.eq('userId', userId).eq('clientId', clientId))
    .unique();

  const learners: WLearner[] = [];
  const subjects: WSubject[] = [];
  const schemes: WScheme[] = [];
  const marks: Record<string, WMark> = {};
  const finalizations: Record<string, WFinalization> = {};
  const interventions: WIntervention[] = [];
  const observations: WObservation[] = [];
  const riskAcknowledgements: WRisk[] = [];
  let updatedAt = new Date(0).toISOString();
  const bump = (value: string) => {
    if (value > updatedAt) updatedAt = value;
  };

  for (const cls of classes) {
    for (const learner of await ctx.db
      .query('learners')
      .withIndex('by_classId', (q) => q.eq('classId', cls._id))
      .collect()) {
      learners.push({
        id: learner.clientId,
        classId: cls.clientId,
        fullName: learner.fullName,
        normalizedName: learner.normalizedName,
        masterId: learner.masterId,
        ...(learner.admissionNumber ? { admissionNumber: learner.admissionNumber } : {}),
        gender: learner.gender,
        status: learner.status,
        createdAt: learner.createdAt,
        updatedAt: learner.updatedAt,
      });
      bump(learner.updatedAt);
    }
    for (const scheme of await ctx.db
      .query('assessmentSchemes')
      .withIndex('by_classId', (q) => q.eq('classId', cls._id))
      .collect()) {
      const components = await ctx.db
        .query('assessmentComponents')
        .withIndex('by_schemeId', (q) => q.eq('schemeId', scheme._id))
        .collect();
      schemes.push({
        id: scheme.clientId,
        name: scheme.name,
        examScaleMax: scheme.examScaleMax,
        components: components
          .sort((a, b) => a.order - b.order)
          .map((component) => ({
            id: component.clientId,
            name: component.name,
            kind: component.kind,
            max: component.max,
            order: component.order,
          })),
        createdAt: scheme.createdAt,
        updatedAt: scheme.updatedAt,
      });
      bump(scheme.updatedAt);
    }
    for (const subject of await ctx.db
      .query('subjects')
      .withIndex('by_classId', (q) => q.eq('classId', cls._id))
      .collect()) {
      const scheme = await ctx.db.get(subject.schemeId);
      const assignment = await ctx.db
        .query('teachingAssignments')
        .withIndex('by_subjectId_userId', (q) =>
          q.eq('subjectId', subject._id).eq('userId', userId),
        )
        .unique();
      subjects.push({
        id: subject.clientId,
        classId: cls.clientId,
        name: subject.name,
        code: subject.code,
        schemeId: scheme?.clientId ?? '',
        includeInOverall: subject.includeInOverall,
        assignedToMe: Boolean(assignment),
        teacherLabel: subject.teacherLabel,
        createdAt: subject.createdAt,
        updatedAt: subject.updatedAt,
      });
      for (const mark of await ctx.db
        .query('marks')
        .withIndex('by_subjectId', (q) => q.eq('subjectId', subject._id))
        .collect()) {
        const learner = await ctx.db.get(mark.learnerId);
        const component = await ctx.db.get(mark.componentId);
        if (!learner || !component) continue;
        marks[mark.clientId] = {
          learnerId: learner.clientId,
          subjectId: subject.clientId,
          componentId: component.clientId,
          value: mark.value,
          updatedAt: mark.updatedAt,
        };
        bump(mark.updatedAt);
      }
      bump(subject.updatedAt);
    }
    for (const finalization of await ctx.db
      .query('finalizations')
      .withIndex('by_classId_scope', (q) => q.eq('classId', cls._id))
      .collect()) {
      const subject = finalization.subjectId ? await ctx.db.get(finalization.subjectId) : null;
      finalizations[finalization.clientId] = {
        id: finalization.clientId,
        scope: finalization.scope,
        subjectId: subject?.clientId,
        classId: cls.clientId,
        finalizedAt: finalization.finalizedAt,
        finalizedBy: 'teacher',
        note: finalization.note,
        reopenedAt: finalization.reopenedAt,
        reopenedBy: finalization.reopenedAt ? 'teacher' : undefined,
      };
    }
    for (const intervention of await ctx.db
      .query('interventions')
      .withIndex('by_classId', (q) => q.eq('classId', cls._id))
      .collect()) {
      const learner = intervention.learnerId ? await ctx.db.get(intervention.learnerId) : null;
      const subject = intervention.subjectId ? await ctx.db.get(intervention.subjectId) : null;
      interventions.push({
        id: intervention.clientId,
        classId: cls.clientId,
        learnerId: learner?.clientId,
        groupLabel: intervention.groupLabel,
        subjectId: subject?.clientId,
        topic: intervention.topic,
        observedDifficulty: intervention.observedDifficulty,
        suggestedIntervention: intervention.suggestedIntervention,
        actionTaken: intervention.actionTaken,
        startedAt: intervention.startedAt,
        followUpAt: intervention.followUpAt,
        status: intervention.status,
        improvementStatus: intervention.improvementStatus,
        teacherNotes: intervention.teacherNotes,
        subsequentPerformance: intervention.subsequentPerformance,
        evidence: intervention.evidence,
        createdAt: intervention.createdAt,
        updatedAt: intervention.updatedAt,
      });
      bump(intervention.updatedAt);
    }
    for (const observation of await ctx.db
      .query('observations')
      .withIndex('by_classId', (q) => q.eq('classId', cls._id))
      .collect()) {
      const learner = await ctx.db.get(observation.learnerId);
      const subject = observation.subjectId ? await ctx.db.get(observation.subjectId) : null;
      if (!learner) continue;
      observations.push({
        id: observation.clientId,
        classId: cls.clientId,
        learnerId: learner.clientId,
        subjectId: subject?.clientId,
        note: observation.note,
        createdAt: observation.createdAt,
        updatedAt: observation.updatedAt,
      });
      bump(observation.updatedAt);
    }
    for (const risk of await ctx.db
      .query('riskAcknowledgements')
      .withIndex('by_classId_learnerId_indicatorKey', (q) => q.eq('classId', cls._id))
      .collect()) {
      const learner = await ctx.db.get(risk.learnerId);
      if (!learner) continue;
      riskAcknowledgements.push({
        id: risk.clientId,
        classId: cls.clientId,
        learnerId: learner.clientId,
        indicatorKey: risk.indicatorKey,
        status: risk.status,
        note: risk.note,
        updatedAt: risk.updatedAt,
      });
      bump(risk.updatedAt);
    }
  }

  const audits = (
    await ctx.db
      .query('auditRecords')
      .withIndex('by_actorUserId', (q) => q.eq('actorUserId', userId))
      .collect()
  )
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 500)
    .map((entry) => ({
      id: entry._id,
      at: entry.at,
      actor: 'teacher',
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      summary: entry.summary,
    }));

  return {
    schemaVersion: 1,
    revision: meta?.serverRevision ?? 0,
    academicYears: years.map((year) => ({
      id: year.clientId,
      name: year.name,
      createdAt: year.createdAt,
      updatedAt: year.updatedAt,
    })),
    terms: terms.map((term) => ({
      id: term.clientId,
      academicYearId: years.find((year) => year._id === term.academicYearId)?.clientId ?? '',
      name: term.name,
      sequence: term.sequence,
      createdAt: term.createdAt,
      updatedAt: term.updatedAt,
    })),
    classes: classes.map((cls) => ({
      id: cls.clientId,
      termId: terms.find((term) => term._id === cls.termId)?.clientId ?? '',
      name: cls.name,
      level: cls.level,
      ...(cls.owopEnabled !== undefined ? { owopEnabled: cls.owopEnabled } : {}),
      createdAt: cls.createdAt,
      updatedAt: cls.updatedAt,
    })),
    learners,
    subjects,
    schemes,
    marks,
    finalizations,
    audits,
    interventions,
    observations,
    riskAcknowledgements,
    settings: {
      teacherName: '',
      schoolName: '',
      passThreshold: settings?.passThreshold ?? null,
      defaultSchemeId: schemes[0]?.id ?? null,
      overallWeighting: settings?.overallWeighting ?? 'equal',
      subjectWeights: settings?.subjectWeights ?? {},
      strengthThreshold: settings?.strengthThreshold ?? 70,
      supportThreshold: settings?.supportThreshold ?? 40,
      targetThreshold: settings?.targetThreshold ?? 60,
      declineThreshold: 5,
      lockTimeoutMinutes: settings?.lockTimeoutMinutes ?? 15,
      activeAcademicYearId: years[0]?.clientId ?? null,
      activeTermId: terms[0]?.clientId ?? null,
      activeClassId: classes[0]?.clientId ?? null,
    },
    createdAt: new Date(0).toISOString(),
    updatedAt,
  };
}
