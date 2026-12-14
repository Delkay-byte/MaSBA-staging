import type { Workspace } from '../domain/types';
import { markKey } from '../domain/types';
import { computeOverallResults, computeSubjectResults, schemeById } from '../domain/assessment';
import { toCsv } from '../domain/csv';

function learnerName(workspace: Workspace, learnerId: string): string {
  return workspace.learners.find((l) => l.id === learnerId)?.fullName ?? learnerId;
}

function learnerGender(workspace: Workspace, learnerId: string): string {
  return workspace.learners.find((l) => l.id === learnerId)?.gender ?? 'unspecified';
}

export function classResultsCsv(workspace: Workspace, classId: string): string {
  const subjects = workspace.subjects.filter((s) => s.classId === classId);
  const overall = computeOverallResults(workspace, classId);
  const perSubject = new Map(
    subjects.map((subject) => [subject.id, computeSubjectResults(workspace, subject.id)]),
  );
  return toCsv(
    [
      'Learner ID',
      'Student name',
      'Gender',
      ...subjects.map((s) => s.name),
      'Overall average',
      'Overall position',
      'Position status',
    ],
    overall.results.map((result) => [
      result.learnerId,
      learnerName(workspace, result.learnerId),
      learnerGender(workspace, result.learnerId),
      ...subjects.map(
        (subject) =>
          perSubject.get(subject.id)?.find((r) => r.learnerId === result.learnerId)?.total ?? '',
      ),
      result.average ?? '',
      result.finalPosition ?? result.provisionalPosition ?? '',
      result.finalPosition !== null ? 'final' : 'provisional',
    ]),
  );
}

export function subjectMarksCsv(workspace: Workspace, subjectId: string): string {
  const subject = workspace.subjects.find((s) => s.id === subjectId);
  if (!subject) return '';
  const scheme = schemeById(workspace, subject.schemeId);
  const components = scheme ? [...scheme.components].sort((a, b) => a.order - b.order) : [];
  const results = computeSubjectResults(workspace, subjectId);
  const learners = workspace.learners
    .filter((l) => results.some((r) => r.learnerId === l.id))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
  return toCsv(
    [
      'Learner ID',
      'Student name',
      ...components.map((c) => `${c.name} (/${c.max})`),
      'CA total',
      'Exam raw',
      'Exam scaled',
      'Total',
      'Position',
    ],
    learners.map((learner) => {
      const result = results.find((r) => r.learnerId === learner.id);
      return [
        learner.id,
        learner.fullName,
        ...components.map((component) => {
          const entry = workspace.marks[markKey(subjectId, learner.id, component.id)];
          return entry?.value ?? '';
        }),
        result?.caTotal ?? '',
        result?.examRaw ?? '',
        result?.examScaled ?? '',
        result?.total ?? '',
        result?.finalPosition ?? result?.provisionalPosition ?? '',
      ];
    }),
  );
}

export function allSubjectMarksCsv(workspace: Workspace): string {
  const rows: (string | number | null)[][] = [];
  for (const subject of workspace.subjects) {
    const scheme = schemeById(workspace, subject.schemeId);
    const components = scheme ? [...scheme.components].sort((a, b) => a.order - b.order) : [];
    const results = computeSubjectResults(workspace, subject.id);
    for (const result of results) {
      rows.push([
        subject.name,
        learnerName(workspace, result.learnerId),
        ...components.map((component) => {
          const entry = workspace.marks[markKey(subject.id, result.learnerId, component.id)];
          return entry?.value ?? '';
        }),
        result.caTotal ?? '',
        result.examRaw ?? '',
        result.examScaled ?? '',
        result.total ?? '',
        result.finalPosition ?? result.provisionalPosition ?? '',
      ]);
    }
  }
  const firstScheme = workspace.schemes[0];
  const componentNames = firstScheme
    ? [...firstScheme.components].sort((a, b) => a.order - b.order).map((c) => c.name)
    : [];
  return toCsv(
    [
      'Subject',
      'Student name',
      ...componentNames,
      'CA total',
      'Exam raw',
      'Exam scaled',
      'Total',
      'Position',
    ],
    rows,
  );
}

export function learnerPositionsCsv(workspace: Workspace, classId: string): string {
  const overall = computeOverallResults(workspace, classId);
  return toCsv(
    [
      'Learner ID',
      'Student name',
      'Overall average',
      'Overall position',
      'Status',
      'Missing subjects',
    ],
    overall.results.map((result) => [
      result.learnerId,
      learnerName(workspace, result.learnerId),
      result.average ?? '',
      result.finalPosition ?? result.provisionalPosition ?? '',
      result.finalPosition !== null ? 'final' : 'provisional',
      result.missingSubjectIds.length,
    ]),
  );
}
