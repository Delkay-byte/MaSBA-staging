import { describe, expect, it } from 'vitest';
import { buildDashboardActions, buildSubjectOverviews, overallGateForOverviews } from './dashboard';
import { overallGateMessage, overallPerformanceGate, subjectStateLabel } from './subjectStatus';
import { fillSubject, makeScheme, makeWorkspace } from '../test/factories';
import type { ClassProgress } from '../cloud/collabGateway';

function completeWorkspace() {
  const workspace = makeWorkspace({ learnerNames: ['Learner One', 'Learner Two'], subjects: 2 });
  workspace.subjects[1] = { ...workspace.subjects[1]!, name: 'Mathematics' };
  for (const subject of workspace.subjects) {
    for (const learner of workspace.learners) {
      fillSubject(
        workspace,
        learner.id,
        { test1: 15, group: 8, test2: 8, project: 8, exam: 70 },
        subject.id,
      );
    }
  }
  return workspace;
}

function progress(
  workspace: ReturnType<typeof makeWorkspace>,
  states: ('draft' | 'reviewed' | 'submitted' | 'finalized')[],
): ClassProgress {
  return {
    classId: 'class_1',
    learnerCount: 2,
    overallFinalized: false,
    subjects: workspace.subjects.map((subject, index) => ({
      subjectId: subject.id,
      clientId: subject.id,
      name: subject.name,
      code: subject.code,
      includeInOverall: true,
      teachers: [{ userId: 'teacher_me', name: 'Teacher Me', canEnterMarks: true }],
      learnerCount: 2,
      componentCount: 5,
      marksEntered: 10,
      expectedMarks: 10,
      completedLearners: 2,
      completionPercentage: 100,
      state: states[index] ?? 'draft',
      submittedAt: null,
      submittedByName: null,
      lastUpdate: '',
      outstandingCorrections: 0,
      finalized: false,
    })),
  };
}

describe('subject lifecycle and dashboard actions', () => {
  it('uses one vocabulary for class teacher and subject teacher views', () => {
    expect(subjectStateLabel('submitted', 'class_teacher')).toBe('Awaiting review');
    expect(subjectStateLabel('submitted', 'subject_teacher')).toBe('Submitted');
    expect(subjectStateLabel('marks_complete')).toBe('Marks complete');
    expect(subjectStateLabel('finalized')).toBe('Finalized');
  });

  it('removes a subject from attention as soon as it is submitted or finalized', () => {
    const workspace = completeWorkspace();
    const draftProgress = progress(workspace, ['draft', 'draft']);
    const draftOverviews = buildSubjectOverviews({
      workspace,
      classId: 'class_1',
      role: 'class_teacher',
      progress: draftProgress,
      currentUserId: 'teacher_me',
      shared: true,
    });
    const draftActions = buildDashboardActions({
      overviews: draftOverviews,
      role: 'class_teacher',
      shared: true,
    });
    expect(draftActions.map((action) => action.title)).toContain('Submit English Language');

    const submittedProgress = progress(workspace, ['submitted', 'finalized']);
    const submittedOverviews = buildSubjectOverviews({
      workspace,
      classId: 'class_1',
      role: 'class_teacher',
      progress: submittedProgress,
      currentUserId: 'teacher_me',
      shared: true,
    });
    const submittedActions = buildDashboardActions({
      overviews: submittedOverviews,
      role: 'class_teacher',
      shared: true,
    });
    expect(submittedActions.map((action) => action.title)).toEqual([
      'Review and finalize English Language',
    ]);

    const finalizedProgress = progress(workspace, ['finalized', 'finalized']);
    finalizedProgress.subjects[0]!.finalized = true;
    finalizedProgress.subjects[1]!.finalized = true;
    const finalizedOverviews = buildSubjectOverviews({
      workspace,
      classId: 'class_1',
      role: 'class_teacher',
      progress: finalizedProgress,
      currentUserId: 'teacher_me',
      shared: true,
    });
    expect(
      buildDashboardActions({ overviews: finalizedOverviews, role: 'class_teacher', shared: true }),
    ).toHaveLength(0);
  });

  it('does not show a task to a subject teacher after they submit their own subject', () => {
    const workspace = makeWorkspace({ learnerNames: ['Learner One'], subjects: 1 });
    fillSubject(workspace, workspace.learners[0]!.id, {
      test1: 15,
      group: 8,
      test2: 8,
      project: 8,
      exam: 70,
    });
    const submitted = progress(workspace, ['submitted']);
    const overviews = buildSubjectOverviews({
      workspace,
      classId: 'class_1',
      role: 'subject_teacher',
      progress: submitted,
      currentUserId: 'teacher_me',
      shared: true,
    });
    expect(overviews[0]?.personal).toBe(true);
    expect(overviews[0]?.statusLabel).toBe('Submitted');
    expect(
      buildDashboardActions({ overviews, role: 'subject_teacher', shared: true }),
    ).toHaveLength(0);
  });

  it('keeps overall performance closed until every required subject is submitted', () => {
    const workspace = completeWorkspace();
    const waiting = buildSubjectOverviews({
      workspace,
      classId: 'class_1',
      role: 'subject_teacher',
      progress: progress(workspace, ['submitted', 'draft']),
      currentUserId: 'teacher_me',
      shared: true,
    });
    const waitingGate = overallGateForOverviews(waiting, { shared: true });
    expect(waitingGate.available).toBe(false);
    expect(waitingGate.waitingFor).toEqual(['Mathematics']);
    expect(overallGateMessage(waitingGate)).toMatch(/Waiting for: Mathematics/);

    const ready = buildSubjectOverviews({
      workspace,
      classId: 'class_1',
      role: 'subject_teacher',
      progress: progress(workspace, ['submitted', 'submitted']),
      currentUserId: 'teacher_me',
      shared: true,
    });
    expect(overallGateForOverviews(ready, { shared: true }).available).toBe(true);
  });

  it('does not treat complete marks as submitted in shared mode', () => {
    const gate = overallPerformanceGate(
      [
        { id: 'a', name: 'English', includeInOverall: true, state: 'marks_complete' },
        { id: 'b', name: 'Mathematics', includeInOverall: true, state: 'marks_complete' },
      ],
      { shared: true },
    );
    expect(gate.available).toBe(false);
    expect(gate.waitingFor).toEqual(['English', 'Mathematics']);
  });

  it('treats complete marks as ready only in local-only mode', () => {
    const gate = overallPerformanceGate(
      [
        { id: 'a', name: 'English', includeInOverall: true, state: 'marks_complete' },
        { id: 'b', name: 'Mathematics', includeInOverall: true, state: 'marks_complete' },
      ],
      { shared: false },
    );
    expect(gate.available).toBe(true);
  });

  it('uses the default workbook scheme with the exam component', () => {
    expect(makeScheme().components.some((component) => component.kind === 'exam')).toBe(true);
  });
});
