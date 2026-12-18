import { describe, expect, it } from 'vitest';
import {
  addLearner,
  addSubject,
  createAcademicYear,
  createClass,
  createClassSetup,
  createIntervention,
  createTerm,
  finalizeResults,
  updateIntervention,
  updateLearner,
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

describe('class setup wizard and duplicate prevention', () => {
  it('creates a new academic year, term and class in one guided step', () => {
    const workspace = makeWorkspace();
    const next = createClassSetup(workspace, {
      newAcademicYearName: '2027/2028',
      newTermName: 'Term 1',
      className: 'JHS 1',
      level: 'JHS 1',
    });
    const year = next.academicYears.find((item) => item.name === '2027/2028')!;
    const term = next.terms.find(
      (item) => item.name === 'Term 1' && item.academicYearId === year.id,
    )!;
    const cls = next.classes.find((item) => item.name === 'JHS 1')!;
    expect(year).toBeDefined();
    expect(term).toBeDefined();
    expect(cls.termId).toBe(term.id);
    expect(next.settings.activeClassId).toBe(cls.id);
    expect(next.settings.activeTermId).toBe(term.id);
    expect(next.settings.activeAcademicYearId).toBe(year.id);
  });

  it('reuses an existing year and term and refuses duplicates', () => {
    const workspace = makeWorkspace();
    const next = createClassSetup(workspace, {
      academicYearId: 'year_1',
      termId: 'term_1',
      className: 'Basic Two',
      level: 'Basic 2',
    });
    expect(next.classes.map((cls) => cls.name)).toEqual(['Basic One', 'Basic Two']);
    expect(() =>
      createClassSetup(next, {
        academicYearId: 'year_1',
        termId: 'term_1',
        className: ' basic two ',
        level: 'Basic 2',
      }),
    ).toThrow(/already exists/i);
    expect(() =>
      createClassSetup(next, {
        newAcademicYearName: '2026/2027',
        termId: 'term_1',
        className: 'Basic Three',
        level: 'Basic 3',
      }),
    ).toThrow(/already exists/i);
    expect(() =>
      createClassSetup(next, {
        academicYearId: 'year_1',
        newTermName: ' first term ',
        className: 'Basic Three',
        level: 'Basic 3',
      }),
    ).toThrow(/already exists/i);
  });

  it('refuses duplicate academic years, terms and classes and blank names', () => {
    const workspace = makeWorkspace();
    expect(() => createAcademicYear(workspace, ' 2026/2027 ')).toThrow(/already exists/i);
    expect(() => createTerm(workspace, 'year_1', 'first term')).toThrow(/already exists/i);
    expect(() => createClass(workspace, 'term_1', 'basic one', 'Basic 1')).toThrow(
      /already exists/i,
    );
    expect(() =>
      createClassSetup(workspace, {
        academicYearId: 'year_1',
        termId: 'term_1',
        className: '   ',
        level: '',
      }),
    ).toThrow(/Enter a class name/i);
  });
});

describe('learner admission numbers', () => {
  it('requires Boy or Girl and validates manual admission numbers', () => {
    const workspace = makeWorkspace({ learnerNames: [] });
    expect(() =>
      addLearner(workspace, 'class_1', 'Synthetic Learner', 'unspecified' as never, {}),
    ).toThrow(/Boy or Girl/i);
    expect(() =>
      addLearner(workspace, 'class_1', 'Synthetic Learner', 'boy', { admissionNumber: '' }),
    ).toThrow(/Enter an admission number/i);
    const next = addLearner(workspace, 'class_1', 'Synthetic Learner', 'boy', {
      admissionNumber: '  KCS-20261217-0001 ',
    });
    expect(next.learners[0]!.admissionNumber).toBe('KCS-20261217-0001');
    expect(next.learners[0]!.gender).toBe('boy');
  });

  it('rejects a duplicate admission number with a clear error and never replaces the learner', () => {
    const original = makeWorkspace({ learnerNames: [] });
    const first = addLearner(original, 'class_1', 'Synthetic Learner 01', 'girl', {
      admissionNumber: 'KCS-20261217-0001',
    });
    expect(() =>
      addLearner(first, 'class_1', 'Synthetic Learner 02', 'boy', {
        admissionNumber: ' kcs-20261217-0001 ',
      }),
    ).toThrow(/already used by Synthetic Learner 01/i);
    expect(first.learners).toHaveLength(1);
    expect(first.learners[0]!.fullName).toBe('Synthetic Learner 01');
  });

  it('assigns a missing admission number on edit without changing identity, gender or marks', () => {
    const workspace = makeWorkspace({ learnerNames: ['Synthetic Learner 01'] });
    const before = workspace.learners[0]!;
    const updated = updateLearner(workspace, before.id, {
      admissionNumber: 'KCS-20261217-0009',
    });
    expect(updated.learners[0]!.id).toBe(before.id);
    expect(updated.learners[0]!.masterId).toBe(before.masterId);
    expect(updated.learners[0]!.gender).toBe(before.gender);
    expect(updated.learners[0]!.admissionNumber).toBe('KCS-20261217-0009');
  });
});

describe('manual subject creation options', () => {
  it('stores code, overall inclusion and class-teacher scope', () => {
    const workspace = addSubject(makeWorkspace(), 'class_1', 'History', undefined, {
      code: 'HIS',
      includeInOverall: false,
      assignedToMe: true,
    });
    const subject = workspace.subjects.find((item) => item.name === 'History')!;
    expect(subject.code).toBe('HIS');
    expect(subject.includeInOverall).toBe(false);
    expect(subject.assignedToMe).toBe(true);
  });

  it('rejects duplicate codes in a class and OWOP for Basic 1-9 only', () => {
    const workspace = makeWorkspace();
    workspace.classes[0]!.level = 'Basic 5';
    expect(() => addSubject(workspace, 'class_1', 'History', undefined, { code: 'ENG' })).toThrow(
      /code/i,
    );
    expect(() => addSubject(workspace, 'class_1', 'OWOP', undefined, {})).toThrow(/OWOP/i);
    const nursery = makeWorkspace();
    nursery.classes[0]!.level = 'Nursery 2';
    expect(() => addSubject(nursery, 'class_1', 'OWOP', undefined, {})).not.toThrow();
  });
});
