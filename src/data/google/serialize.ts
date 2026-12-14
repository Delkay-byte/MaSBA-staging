import type {
  AssessmentComponent,
  AssessmentScheme,
  AuditEntry,
  Finalization,
  Learner,
  MarkEntry,
  Settings,
  Workspace,
} from '../../domain/types';
import { SCHEMA_VERSION } from '../../domain/types';

export const META_TAB = '_meta';
export const DATA_TABS = [
  'academic_years',
  'terms',
  'classes',
  'learners',
  'subjects',
  'schemes',
  'marks',
  'finalizations',
  'audit',
  'settings',
] as const;

export const ALL_TABS = [META_TAB, ...DATA_TABS];

export type Cell = string | number | boolean | null;
export type TabRows = Cell[][];

function table(header: string[], rows: Cell[][]): TabRows {
  return [header, ...rows];
}

export function workspaceToTabs(workspace: Workspace): Record<string, TabRows> {
  return {
    [META_TAB]: table(
      ['key', 'value'],
      [
        ['schemaVersion', workspace.schemaVersion],
        ['revision', workspace.revision],
        ['updatedAt', workspace.updatedAt],
        ['createdAt', workspace.createdAt],
      ],
    ),
    academic_years: table(
      ['id', 'name', 'createdAt', 'updatedAt'],
      workspace.academicYears.map((y) => [y.id, y.name, y.createdAt, y.updatedAt]),
    ),
    terms: table(
      ['id', 'academicYearId', 'name', 'sequence', 'createdAt', 'updatedAt'],
      workspace.terms.map((t) => [
        t.id,
        t.academicYearId,
        t.name,
        t.sequence,
        t.createdAt,
        t.updatedAt,
      ]),
    ),
    classes: table(
      ['id', 'termId', 'name', 'level', 'createdAt', 'updatedAt'],
      workspace.classes.map((c) => [c.id, c.termId, c.name, c.level, c.createdAt, c.updatedAt]),
    ),
    learners: table(
      ['id', 'classId', 'fullName', 'normalizedName', 'status', 'createdAt', 'updatedAt'],
      workspace.learners.map((l) => [
        l.id,
        l.classId,
        l.fullName,
        l.normalizedName,
        l.status,
        l.createdAt,
        l.updatedAt,
      ]),
    ),
    subjects: table(
      [
        'id',
        'classId',
        'name',
        'code',
        'schemeId',
        'includeInOverall',
        'assignedToMe',
        'teacherLabel',
        'createdAt',
        'updatedAt',
      ],
      workspace.subjects.map((s) => [
        s.id,
        s.classId,
        s.name,
        s.code,
        s.schemeId,
        String(s.includeInOverall),
        String(s.assignedToMe !== false),
        s.teacherLabel ?? '',
        s.createdAt,
        s.updatedAt,
      ]),
    ),
    schemes: table(
      ['id', 'name', 'examScaleMax', 'componentsJson', 'createdAt', 'updatedAt'],
      workspace.schemes.map((s) => [
        s.id,
        s.name,
        s.examScaleMax,
        JSON.stringify(s.components),
        s.createdAt,
        s.updatedAt,
      ]),
    ),
    marks: table(
      ['key', 'learnerId', 'subjectId', 'componentId', 'value', 'updatedAt'],
      Object.entries(workspace.marks).map(([key, m]) => [
        key,
        m.learnerId,
        m.subjectId,
        m.componentId,
        m.value === null ? '' : m.value,
        m.updatedAt,
      ]),
    ),
    finalizations: table(
      [
        'id',
        'scope',
        'subjectId',
        'classId',
        'finalizedAt',
        'finalizedBy',
        'note',
        'reopenedAt',
        'reopenedBy',
      ],
      Object.values(workspace.finalizations).map((f) => [
        f.id,
        f.scope,
        f.subjectId ?? '',
        f.classId,
        f.finalizedAt,
        f.finalizedBy,
        f.note ?? '',
        f.reopenedAt ?? '',
        f.reopenedBy ?? '',
      ]),
    ),
    audit: table(
      ['id', 'at', 'actor', 'action', 'entityType', 'entityId', 'summary'],
      workspace.audits.map((a) => [
        a.id,
        a.at,
        a.actor,
        a.action,
        a.entityType,
        a.entityId,
        a.summary,
      ]),
    ),
    settings: table(
      ['key', 'value'],
      Object.entries(workspace.settings).map(([key, value]) => [
        key,
        typeof value === 'string' || typeof value === 'number' || value === null
          ? (value as Cell)
          : JSON.stringify(value),
      ]),
    ),
  };
}

function records(tab: unknown[][] | undefined): Record<string, string>[] {
  if (!tab || tab.length < 2) return [];
  const header = tab[0].map((cell) => String(cell ?? ''));
  return tab.slice(1).map((row) => {
    const record: Record<string, string> = {};
    header.forEach((name, index) => {
      const value = row[index];
      record[name] = value === null || value === undefined ? '' : String(value);
    });
    return record;
  });
}

function num(value: string | undefined, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function tabsToWorkspace(tabs: Record<string, unknown[][]>): Workspace | null {
  const meta = records(tabs[META_TAB]);
  const metaMap = new Map(meta.map((row) => [row.key, row.value]));
  if (!metaMap.has('schemaVersion')) return null;

  const schemes: AssessmentScheme[] = records(tabs.schemes).map((r) => ({
    id: r.id,
    name: r.name,
    examScaleMax: num(r.examScaleMax, 50),
    components: JSON.parse(r.componentsJson || '[]') as AssessmentComponent[],
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }));

  const learners: Learner[] = records(tabs.learners).map((r) => ({
    id: r.id,
    classId: r.classId,
    fullName: r.fullName,
    normalizedName: r.normalizedName,
    status: (r.status as Learner['status']) || 'active',
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }));

  const marks: Record<string, MarkEntry> = {};
  for (const r of records(tabs.marks)) {
    marks[r.key] = {
      learnerId: r.learnerId,
      subjectId: r.subjectId,
      componentId: r.componentId,
      value: r.value === '' ? null : num(r.value),
      updatedAt: r.updatedAt,
    };
  }

  const finalizations: Record<string, Finalization> = {};
  for (const r of records(tabs.finalizations)) {
    finalizations[r.id] = {
      id: r.id,
      scope: r.scope === 'overall' ? 'overall' : 'subject',
      subjectId: r.subjectId || undefined,
      classId: r.classId,
      finalizedAt: r.finalizedAt,
      finalizedBy: r.finalizedBy,
      note: r.note || undefined,
      reopenedAt: r.reopenedAt || undefined,
      reopenedBy: r.reopenedBy || undefined,
    };
  }

  const audits: AuditEntry[] = records(tabs.audit).map((r) => ({
    id: r.id,
    at: r.at,
    actor: r.actor,
    action: r.action as AuditEntry['action'],
    entityType: r.entityType,
    entityId: r.entityId,
    summary: r.summary,
  }));

  const rawSettings = new Map(records(tabs.settings).map((r) => [r.key, r.value]));
  const parseJson = <T>(key: string, fallback: T): T => {
    const value = rawSettings.get(key);
    if (!value) return fallback;
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  };
  const settings: Settings = {
    teacherName: rawSettings.get('teacherName') ?? '',
    schoolName: rawSettings.get('schoolName') ?? '',
    passThreshold:
      rawSettings.has('passThreshold') && rawSettings.get('passThreshold') !== ''
        ? num(rawSettings.get('passThreshold'))
        : null,
    defaultSchemeId: rawSettings.get('defaultSchemeId') || null,
    overallWeighting: rawSettings.get('overallWeighting') === 'custom' ? 'custom' : 'equal',
    subjectWeights: parseJson<Record<string, number>>('subjectWeights', {}),
    activeAcademicYearId: rawSettings.get('activeAcademicYearId') || null,
    activeTermId: rawSettings.get('activeTermId') || null,
    activeClassId: rawSettings.get('activeClassId') || null,
  };

  return {
    schemaVersion: num(metaMap.get('schemaVersion'), SCHEMA_VERSION),
    revision: num(metaMap.get('revision'), 0),
    academicYears: records(tabs.academic_years).map((r) => ({
      id: r.id,
      name: r.name,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    })),
    terms: records(tabs.terms).map((r) => ({
      id: r.id,
      academicYearId: r.academicYearId,
      name: r.name,
      sequence: num(r.sequence, 1),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    })),
    classes: records(tabs.classes).map((r) => ({
      id: r.id,
      termId: r.termId,
      name: r.name,
      level: r.level,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    })),
    learners,
    subjects: records(tabs.subjects).map((r) => ({
      id: r.id,
      classId: r.classId,
      name: r.name,
      code: r.code,
      schemeId: r.schemeId,
      includeInOverall: r.includeInOverall !== 'false',
      assignedToMe: r.assignedToMe !== 'false',
      teacherLabel: r.teacherLabel || '',
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    })),
    schemes,
    marks,
    finalizations,
    audits,
    settings,
    createdAt: metaMap.get('createdAt') || new Date().toISOString(),
    updatedAt: metaMap.get('updatedAt') || new Date().toISOString(),
  };
}

export function metaRevision(tabs: Record<string, unknown[][]>): number | null {
  const meta = records(tabs[META_TAB]);
  const value = meta.find((row) => row.key === 'revision')?.value;
  if (value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function emptyTab(name: string): TabRows {
  const headers: Record<string, string[]> = {
    academic_years: ['id', 'name', 'createdAt', 'updatedAt'],
    terms: ['id', 'academicYearId', 'name', 'sequence', 'createdAt', 'updatedAt'],
    classes: ['id', 'termId', 'name', 'level', 'createdAt', 'updatedAt'],
    learners: ['id', 'classId', 'fullName', 'normalizedName', 'status', 'createdAt', 'updatedAt'],
    subjects: [
      'id',
      'classId',
      'name',
      'code',
      'schemeId',
      'includeInOverall',
      'assignedToMe',
      'teacherLabel',
      'createdAt',
      'updatedAt',
    ],
    schemes: ['id', 'name', 'examScaleMax', 'componentsJson', 'createdAt', 'updatedAt'],
    marks: ['key', 'learnerId', 'subjectId', 'componentId', 'value', 'updatedAt'],
    finalizations: [
      'id',
      'scope',
      'subjectId',
      'classId',
      'finalizedAt',
      'finalizedBy',
      'note',
      'reopenedAt',
      'reopenedBy',
    ],
    audit: ['id', 'at', 'actor', 'action', 'entityType', 'entityId', 'summary'],
    settings: ['key', 'value'],
    [META_TAB]: ['key', 'value'],
  };
  return [headers[name] ?? ['value']];
}
