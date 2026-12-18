import { describe, expect, it } from 'vitest';
import { makeLearner, makeWorkspace } from '../test/factories';
import { addSubject, finalizeResults } from '../data/actions';
import { computeOverallResults } from './assessment';
import { markKey, type Workspace } from './types';

/**
 * Synthetic three-teacher acceptance model using the same 10-learner,
 * 7-subject, 5-component structure as the owner workbooks. Marks are generated
 * here in code so no workbook file enters the repository.
 */
const NAMES = Array.from(
  { length: 10 },
  (_, index) => `Synthetic Learner ${String(index + 1).padStart(2, '0')}`,
);
const COMPONENTS = [
  { id: 'c_test1', name: 'Test 1', kind: 'ca' as const, max: 20, order: 1 },
  { id: 'c_group', name: 'Group Work', kind: 'ca' as const, max: 10, order: 2 },
  { id: 'c_test2', name: 'Test 2', kind: 'ca' as const, max: 10, order: 3 },
  { id: 'c_project', name: 'Project Work', kind: 'ca' as const, max: 10, order: 4 },
  { id: 'c_exam', name: 'Terminal Exam', kind: 'exam' as const, max: 100, order: 5 },
];
const SUBJECT_NAMES = [
  'English Language',
  'Mathematics',
  'Science',
  'History',
  'Computing',
  'Ewe',
  'Creative Arts',
];

function buildAcceptanceWorkspace() {
  const workspace = makeWorkspace({ learnerNames: [] });
  workspace.learners = NAMES.map((name, index) => ({
    ...makeLearner(`learner_${String(index + 1).padStart(2, '0')}`, name),
    admissionNumber: `SYN-2026-${String(index + 1).padStart(3, '0')}`,
    gender: index % 2 === 0 ? ('boy' as const) : ('girl' as const),
  }));
  workspace.schemes[0] = {
    ...workspace.schemes[0]!,
    components: COMPONENTS.map((component) => ({ ...component })),
  };
  workspace.subjects = SUBJECT_NAMES.map((name, index) => ({
    id: `subject_${index + 1}`,
    classId: 'class_1',
    name,
    code: name.slice(0, 3).toUpperCase(),
    schemeId: 'scheme_1',
    includeInOverall: true,
    assignedToMe: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }));
  return workspace;
}

function enterMarks(workspace: Workspace, subjectIndexes: number[]) {
  for (const subjectIndex of subjectIndexes) {
    const subject = workspace.subjects[subjectIndex]!;
    workspace.learners.forEach((learner, learnerIndex) => {
      COMPONENTS.forEach((component, componentIndex) => {
        const value = Math.min(
          component.max,
          Math.round(
            (0.5 + ((learnerIndex + subjectIndex + componentIndex) % 5) * 0.09) *
              component.max *
              10,
          ) / 10,
        );
        workspace.marks[markKey(subject.id, learner.id, component.id)] = {
          learnerId: learner.id,
          subjectId: subject.id,
          componentId: component.id,
          value,
          updatedAt: '2026-01-01T00:00:00.000Z',
        };
      });
    });
  }
}

describe('three-teacher workbook acceptance model', () => {
  it('holds 350 valid component marks across 10 learners and 7 required subjects', () => {
    const workspace = buildAcceptanceWorkspace();
    enterMarks(workspace, [0, 1, 2, 3, 4]); // Class Teacher: five subjects
    enterMarks(workspace, [5]); // Subject Teacher A: Ewe self-upload
    enterMarks(workspace, [6]); // Subject Teacher B: Creative Arts uploaded on behalf
    expect(workspace.learners).toHaveLength(10);
    expect(workspace.subjects).toHaveLength(7);
    expect(Object.keys(workspace.marks)).toHaveLength(350);
    for (const mark of Object.values(workspace.marks)) {
      const component = COMPONENTS.find((item) => item.id === mark.componentId)!;
      expect(mark.value).not.toBeNull();
      const value = mark.value as number;
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(component.max);
      const scaled = value * 100;
      expect(Math.abs(scaled - Math.round(scaled))).toBeLessThan(1e-6);
    }
  });

  it('keeps overall positions gated until every required subject has complete results', () => {
    const workspace = buildAcceptanceWorkspace();
    enterMarks(workspace, [0, 1, 2, 3, 4, 5]);
    const partial = computeOverallResults(workspace, 'class_1');
    expect(partial.finalReady).toBe(false);
    expect(partial.results.every((result) => !result.complete)).toBe(true);
    expect(() => finalizeResults(workspace, 'overall', 'class_1')).toThrow(/complete|incomplete/i);

    enterMarks(workspace, [6]);
    const complete = computeOverallResults(workspace, 'class_1');
    expect(complete.finalReady).toBe(true);
    expect(complete.results.every((result) => result.complete)).toBe(true);
    expect(complete.results.filter((result) => result.provisionalPosition !== null)).toHaveLength(
      10,
    );
    const finalized = finalizeResults(workspace, 'overall', 'class_1');
    expect(finalized.finalizations['final_overall_class_1']).toBeDefined();
  });

  it('keeps subject positions available independently and blank marks are never zero', () => {
    const workspace = buildAcceptanceWorkspace();
    enterMarks(workspace, [0, 5, 6]);
    const overall = computeOverallResults(workspace, 'class_1');
    expect(overall.finalReady).toBe(false);
    // A new required subject with blank marks makes every overall result incomplete.
    const withNewSubject = addSubject(workspace, 'class_1', 'French');
    const after = computeOverallResults(withNewSubject, 'class_1');
    expect(after.finalReady).toBe(false);
    expect(after.results.every((result) => !result.complete)).toBe(true);
    expect(
      Object.values(withNewSubject.marks).filter(
        (mark) => mark.subjectId === 'subject_1' && mark.value === 0,
      ),
    ).toHaveLength(0);
  });
});
