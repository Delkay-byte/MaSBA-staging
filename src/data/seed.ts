import { SCHEMA_VERSION, type AssessmentScheme, type Workspace } from '../domain/types';
import { nowIso } from '../domain/ids';

export function createDefaultScheme(id = 'scheme_default'): AssessmentScheme {
  const timestamp = nowIso();
  return {
    id,
    name: 'Workbook scheme (CA 50 + Exam 50)',
    examScaleMax: 50,
    components: [
      { id: `${id}_test1`, name: 'Test 1', kind: 'ca', max: 20, order: 1 },
      { id: `${id}_group`, name: 'Group Work', kind: 'ca', max: 10, order: 2 },
      { id: `${id}_test2`, name: 'Test 2', kind: 'ca', max: 10, order: 3 },
      { id: `${id}_project`, name: 'Project Work', kind: 'ca', max: 10, order: 4 },
      { id: `${id}_exam`, name: 'Terminal Exam', kind: 'exam', max: 100, order: 5 },
    ],
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function createEmptyWorkspace(): Workspace {
  const timestamp = nowIso();
  const scheme = createDefaultScheme();
  return {
    schemaVersion: SCHEMA_VERSION,
    revision: 0,
    academicYears: [],
    terms: [],
    classes: [],
    learners: [],
    subjects: [],
    schemes: [scheme],
    marks: {},
    finalizations: {},
    audits: [],
    interventions: [],
    observations: [],
    riskAcknowledgements: [],
    settings: {
      teacherName: '',
      schoolName: '',
      schoolSubheading: '',
      passThreshold: null,
      defaultSchemeId: scheme.id,
      overallWeighting: 'equal',
      subjectWeights: {},
      strengthThreshold: 70,
      supportThreshold: 40,
      targetThreshold: 60,
      declineThreshold: 5,
      lockTimeoutMinutes: 15,
      activeAcademicYearId: null,
      activeTermId: null,
      activeClassId: null,
    },
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/**
 * Repairs workspaces written by older versions.
 *
 * Missing settings fall back to defaults, and omitted optional collections
 * become empty arrays or objects. Nothing that exists is changed.
 */
export function normalizeWorkspace(workspace: Workspace): Workspace {
  const defaults = createEmptyWorkspace().settings;
  return {
    ...workspace,
    academicYears: workspace.academicYears ?? [],
    terms: workspace.terms ?? [],
    classes: workspace.classes ?? [],
    learners: workspace.learners ?? [],
    subjects: workspace.subjects ?? [],
    schemes: workspace.schemes ?? [],
    marks: workspace.marks ?? {},
    finalizations: workspace.finalizations ?? {},
    audits: workspace.audits ?? [],
    interventions: workspace.interventions ?? [],
    observations: workspace.observations ?? [],
    riskAcknowledgements: workspace.riskAcknowledgements ?? [],
    settings: {
      ...defaults,
      ...workspace.settings,
      strengthThreshold: workspace.settings?.strengthThreshold ?? defaults.strengthThreshold,
      supportThreshold: workspace.settings?.supportThreshold ?? defaults.supportThreshold,
      targetThreshold: workspace.settings?.targetThreshold ?? defaults.targetThreshold,
      declineThreshold: workspace.settings?.declineThreshold ?? defaults.declineThreshold,
      lockTimeoutMinutes: workspace.settings?.lockTimeoutMinutes ?? defaults.lockTimeoutMinutes,
      subjectWeights: workspace.settings?.subjectWeights ?? {},
      schoolSubheading: workspace.settings?.schoolSubheading ?? '',
    },
  };
}
