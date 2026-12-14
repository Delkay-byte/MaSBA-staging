import type {
  AssessmentScheme,
  ClassGroup,
  Learner,
  Subject,
  Term,
  Workspace,
  AcademicYear,
  MarkEntry,
} from '../domain/types';
import { markKey, SCHEMA_VERSION } from '../domain/types';
import { normalizeName } from '../domain/ids';

const T = '2026-01-01T00:00:00.000Z';

export function makeScheme(overrides: Partial<AssessmentScheme> = {}): AssessmentScheme {
  return {
    id: 'scheme_1',
    name: 'Workbook scheme',
    examScaleMax: 50,
    components: [
      { id: 'c_test1', name: 'Test 1', kind: 'ca', max: 20, order: 1 },
      { id: 'c_group', name: 'Group Work', kind: 'ca', max: 10, order: 2 },
      { id: 'c_test2', name: 'Test 2', kind: 'ca', max: 10, order: 3 },
      { id: 'c_project', name: 'Project Work', kind: 'ca', max: 10, order: 4 },
      { id: 'c_exam', name: 'Terminal Exam', kind: 'exam', max: 100, order: 5 },
    ],
    createdAt: T,
    updatedAt: T,
    ...overrides,
  };
}

export function makeLearner(id: string, name: string, classId = 'class_1'): Learner {
  return {
    id,
    classId,
    fullName: name,
    normalizedName: normalizeName(name),
    masterId: id,
    gender: 'unspecified',
    status: 'active',
    createdAt: T,
    updatedAt: T,
  };
}

export function makeWorkspace(
  options: { learnerNames?: string[]; subjects?: number } = {},
): Workspace {
  const names = options.learnerNames ?? ['Learner A', 'Learner B', 'Learner C', 'Learner D'];
  const year: AcademicYear = { id: 'year_1', name: '2026/2027', createdAt: T, updatedAt: T };
  const term: Term = {
    id: 'term_1',
    academicYearId: year.id,
    name: 'First Term',
    sequence: 1,
    createdAt: T,
    updatedAt: T,
  };
  const cls: ClassGroup = {
    id: 'class_1',
    termId: term.id,
    name: 'Basic One',
    level: 'Basic 1',
    createdAt: T,
    updatedAt: T,
  };
  const subjects: Subject[] = Array.from({ length: options.subjects ?? 1 }, (_, index) => ({
    id: index === 0 ? 'subject_1' : `subject_${index + 1}`,
    classId: cls.id,
    name: index === 0 ? 'English Language' : `Subject ${index + 1}`,
    code: index === 0 ? 'ENG' : `S${index + 1}`,
    schemeId: 'scheme_1',
    includeInOverall: true,
    createdAt: T,
    updatedAt: T,
  }));

  return {
    schemaVersion: SCHEMA_VERSION,
    revision: 1,
    academicYears: [year],
    terms: [term],
    classes: [cls],
    learners: names.map((name, index) => makeLearner(`learner_${index + 1}`, name)),
    subjects,
    schemes: [makeScheme()],
    marks: {},
    finalizations: {},
    audits: [],
    interventions: [],
    observations: [],
    riskAcknowledgements: [],
    settings: {
      teacherName: 'Test Teacher',
      schoolName: 'Test School',
      passThreshold: null,
      defaultSchemeId: 'scheme_1',
      overallWeighting: 'equal',
      subjectWeights: {},
      strengthThreshold: 70,
      supportThreshold: 40,
      targetThreshold: 60,
      declineThreshold: 5,
      lockTimeoutMinutes: 15,
      activeAcademicYearId: year.id,
      activeTermId: term.id,
      activeClassId: cls.id,
    },
    createdAt: T,
    updatedAt: T,
  };
}

export function setMark(
  workspace: Workspace,
  learnerId: string,
  componentId: string,
  value: number | null,
  subjectId = 'subject_1',
): void {
  const entry: MarkEntry = {
    learnerId,
    subjectId,
    componentId,
    value,
    updatedAt: T,
  };
  workspace.marks[markKey(subjectId, learnerId, componentId)] = entry;
}

export function fillSubject(
  workspace: Workspace,
  learnerId: string,
  marks: { test1?: number; group?: number; test2?: number; project?: number; exam?: number },
  subjectId = 'subject_1',
): void {
  if (marks.test1 !== undefined) setMark(workspace, learnerId, 'c_test1', marks.test1, subjectId);
  if (marks.group !== undefined) setMark(workspace, learnerId, 'c_group', marks.group, subjectId);
  if (marks.test2 !== undefined) setMark(workspace, learnerId, 'c_test2', marks.test2, subjectId);
  if (marks.project !== undefined)
    setMark(workspace, learnerId, 'c_project', marks.project, subjectId);
  if (marks.exam !== undefined) setMark(workspace, learnerId, 'c_exam', marks.exam, subjectId);
}
