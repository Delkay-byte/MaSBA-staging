import { describe, expect, it } from 'vitest';
import {
  addSubject,
  createIntervention,
  finalizeResults,
  updateIntervention,
  updateSubject,
} from './actions';
import { makeWorkspace, fillSubject } from '../test/factories';
import { computeOverallResults } from '../domain/assessment';

describe('subject teaching scope', () => {
  it('adds a subject as taught by this teacher and required for overall', () => {
    const workspace = addSubject(makeWorkspace(), 'class_1', 'Science');
    const subject = workspace.subjects.find((item) => item.name === 'Science')!;
    expect(subject.assignedToMe).toBe(true);
    expect(subject.includeInOverall).toBe(true);
  });

  it('lets the teacher mark a subject as not hers', () => {
    const workspace = updateSubject(makeWorkspace(), 'subject_1', {
      assignedToMe: false,
      teacherLabel: 'Another teacher',
    });
    expect(workspace.subjects[0].assignedToMe).toBe(false);
    expect(workspace.subjects[0].teacherLabel).toBe('Another teacher');
  });
});

describe('intervention evidence', () => {
  it('never claims improvement without later evidence', () => {
    const workspace = makeWorkspace({ learnerNames: ['A'] });
    const withIntervention = createIntervention(workspace, {
      classId: 'class_1',
      learnerId: 'learner_1',
      topic: 'Fractions',
      observedDifficulty: 'Cannot compare unlike denominators',
      suggestedIntervention: 'Concrete fraction strips',
      actionTaken: 'Small-group session',
      startedAt: '2026-12-01',
      followUpAt: '2026-12-10',
      teacherNotes: '',
    });
    const id = withIntervention.interventions[0].id;
    expect(() =>
      updateIntervention(withIntervention, id, { improvementStatus: 'improved' }),
    ).toThrow(/evidence/i);
    const improved = updateIntervention(withIntervention, id, {
      improvementStatus: 'improved',
      subsequentPerformance: 72,
      evidence: 'Follow-up test improved from 40% to 72%.',
    });
    expect(improved.interventions[0].improvementStatus).toBe('improved');
  });
});

describe('finalization guards', () => {
  it('refuses to finalize an incomplete subject', () => {
    const workspace = makeWorkspace({ learnerNames: ['A'] });
    fillSubject(workspace, 'learner_1', { test1: 20 });
    expect(() => finalizeResults(workspace, 'subject', 'class_1', 'subject_1')).toThrow(
      /incomplete/i,
    );
  });

  it('refuses overall finalization from a single subject', () => {
    const workspace = makeWorkspace({ learnerNames: ['A'] });
    fillSubject(workspace, 'learner_1', {
      test1: 20,
      group: 10,
      test2: 10,
      project: 10,
      exam: 100,
    });
    expect(computeOverallResults(workspace, 'class_1').finalReady).toBe(false);
    expect(() => finalizeResults(workspace, 'overall', 'class_1')).toThrow(/at least two/i);
  });

  it('finalizes overall results when every required subject is complete', () => {
    const workspace = makeWorkspace({ learnerNames: ['A'] });
    workspace.subjects.push({
      ...workspace.subjects[0],
      id: 'subject_2',
      name: 'Mathematics',
      schemeId: 'scheme_1',
    });
    fillSubject(workspace, 'learner_1', {
      test1: 20,
      group: 10,
      test2: 10,
      project: 10,
      exam: 100,
    });
    fillSubject(
      workspace,
      'learner_1',
      { test1: 20, group: 10, test2: 10, project: 10, exam: 100 },
      'subject_2',
    );
    const finalized = finalizeResults(workspace, 'overall', 'class_1');
    expect(finalized.finalizations['final_overall_class_1']).toBeDefined();
  });
});

describe('adding a subject to an existing class', () => {
  it('rejects duplicate names, blank names and invalid schemes', () => {
    const workspace = makeWorkspace();
    expect(() => addSubject(workspace, 'class_1', '  ')).toThrow(/Enter a subject name/);
    expect(() => addSubject(workspace, 'class_1', 'english language')).toThrow(/already exists/i);
    expect(() => addSubject(workspace, 'class_1', 'Physics', 'missing_scheme')).toThrow(
      /no longer exists|valid assessment scheme/i,
    );
  });

  it('preserves learners and marks and gives the new subject blank marks', () => {
    const withMark = makeWorkspace();
    fillSubject(withMark, 'learner_1', {
      test1: 20,
      group: 10,
      test2: 10,
      project: 10,
      exam: 100,
    });
    const after = addSubject(withMark, 'class_1', 'Physics');
    const newSubject = after.subjects.find((item) => item.name === 'Physics')!;
    expect(after.learners).toHaveLength(withMark.learners.length);
    expect(
      Object.values(after.marks).filter((mark) => mark.subjectId === 'subject_1'),
    ).toHaveLength(
      Object.values(withMark.marks).filter((mark) => mark.subjectId === 'subject_1').length,
    );
    expect(
      Object.values(after.marks).filter((mark) => mark.subjectId === newSubject.id),
    ).toHaveLength(0);
    const overall = computeOverallResults(after, 'class_1');
    expect(overall.finalReady).toBe(false);
    expect(auditHasSubjectCreate(after, newSubject.id)).toBe(true);
  });
});

function auditHasSubjectCreate(workspace: ReturnType<typeof makeWorkspace>, subjectId: string) {
  return workspace.audits.some(
    (item) => item.action === 'subject.create' && item.entityId === subjectId,
  );
}
