import { describe, expect, it } from 'vitest';
import {
  computeClassSummary,
  computeOverallResults,
  computeSubjectResults,
  schemeCaMax,
  schemeExamRawMax,
  schemeTotalMax,
  subjectCompletion,
  validateMarkValue,
} from '../domain/assessment';
import { makeScheme, makeWorkspace, fillSubject, setMark } from '../test/factories';

describe('assessment scheme maxima', () => {
  it('matches the workbook scheme (CA 50, exam raw 100, scaled 50, total 100)', () => {
    const scheme = makeScheme();
    expect(schemeCaMax(scheme)).toBe(50);
    expect(schemeExamRawMax(scheme)).toBe(100);
    expect(schemeTotalMax(scheme)).toBe(100);
  });
});

describe('mark validation', () => {
  it('accepts blank and zero distinctly', () => {
    expect(validateMarkValue(null, 20).ok).toBe(true);
    expect(validateMarkValue(0, 20).ok).toBe(true);
  });
  it('rejects negative, over-max and non-finite values', () => {
    expect(validateMarkValue(-1, 20).ok).toBe(false);
    expect(validateMarkValue(20.5, 20).ok).toBe(false);
    expect(validateMarkValue(Number.NaN, 20).ok).toBe(false);
  });
  it('accepts workbook decimals', () => {
    expect(validateMarkValue(13.6, 20).ok).toBe(true);
    expect(validateMarkValue(13.678, 20).ok).toBe(false);
  });
  it('respects a configured decimal precision', () => {
    expect(validateMarkValue(13.678, 20, 3).ok).toBe(true);
  });
});

describe('subject calculation parity with the workbook', () => {
  it('reproduces ADATOR MANUEL ADALBERTO (English)', () => {
    const workspace = makeWorkspace({ learnerNames: ['ADATOR MANUEL ADALBERTO'] });
    fillSubject(workspace, 'learner_1', { test1: 13.6, group: 8, test2: 6, project: 8, exam: 90 });
    const [result] = computeSubjectResults(workspace, 'subject_1');
    expect(result.caTotal).toBeCloseTo(35.6, 10);
    expect(result.examScaled).toBeCloseTo(45, 10);
    expect(result.total).toBeCloseTo(80.6, 10);
    expect(result.complete).toBe(true);
  });

  it('handles a maximum score', () => {
    const workspace = makeWorkspace();
    fillSubject(workspace, 'learner_1', {
      test1: 20,
      group: 10,
      test2: 10,
      project: 10,
      exam: 100,
    });
    const result = computeSubjectResults(workspace, 'subject_1')[0];
    expect(result.total).toBe(100);
    expect(result.percentage).toBe(100);
  });

  it('handles a genuine zero without treating it as blank', () => {
    const workspace = makeWorkspace();
    fillSubject(workspace, 'learner_1', { test1: 0, group: 0, test2: 0, project: 0, exam: 0 });
    const result = computeSubjectResults(workspace, 'subject_1')[0];
    expect(result.caTotal).toBe(0);
    expect(result.examScaled).toBe(0);
    expect(result.total).toBe(0);
    expect(result.complete).toBe(true);
  });

  it('never treats a blank as zero', () => {
    const workspace = makeWorkspace();
    fillSubject(workspace, 'learner_1', { exam: 90 });
    const result = computeSubjectResults(workspace, 'subject_1')[0];
    expect(result.caTotal).toBeNull();
    expect(result.examScaled).toBe(45);
    expect(result.total).toBe(45);
    expect(result.complete).toBe(false);
    expect(result.missingComponentIds).toContain('c_test1');
  });

  it('keeps a partial CA total like the workbook SUM formula', () => {
    const workspace = makeWorkspace();
    fillSubject(workspace, 'learner_1', { test1: 10, exam: 50 });
    const result = computeSubjectResults(workspace, 'subject_1')[0];
    expect(result.caTotal).toBe(10);
    expect(result.total).toBe(35);
    expect(result.complete).toBe(false);
  });
});

describe('subject positions', () => {
  it('ranks complete results with shared positions (1,2,2,4)', () => {
    const workspace = makeWorkspace({ learnerNames: ['A', 'B', 'C', 'D'] });
    fillSubject(workspace, 'learner_1', { test1: 20, group: 10, test2: 10, project: 5, exam: 100 }); // 95
    fillSubject(workspace, 'learner_2', { test1: 20, group: 10, test2: 10, project: 0, exam: 100 }); // 90
    fillSubject(workspace, 'learner_3', { test1: 20, group: 10, test2: 10, project: 0, exam: 100 }); // 90
    fillSubject(workspace, 'learner_4', { test1: 20, group: 10, test2: 2, project: 0, exam: 100 }); // 82
    const results = computeSubjectResults(workspace, 'subject_1');
    const byId = new Map(results.map((r) => [r.learnerId, r]));
    expect(byId.get('learner_1')!.finalPosition).toBe(1);
    expect(byId.get('learner_2')!.finalPosition).toBe(2);
    expect(byId.get('learner_3')!.finalPosition).toBe(2);
    expect(byId.get('learner_4')!.finalPosition).toBe(4);
  });

  it('does not publish final positions while any learner is incomplete', () => {
    const workspace = makeWorkspace({ learnerNames: ['A', 'B'] });
    fillSubject(workspace, 'learner_1', {
      test1: 20,
      group: 10,
      test2: 10,
      project: 10,
      exam: 100,
    });
    fillSubject(workspace, 'learner_2', { test1: 10 });
    const results = computeSubjectResults(workspace, 'subject_1');
    expect(results.every((r) => r.finalPosition === null)).toBe(true);
    expect(results[0].provisionalPosition).not.toBeNull();
  });
});

describe('configurable assessment scheme', () => {
  it('computes a different subject maximum independently', () => {
    const workspace = makeWorkspace();
    workspace.schemes.push(
      makeScheme({
        id: 'scheme_2',
        name: 'Custom',
        examScaleMax: 40,
        components: [
          { id: 'c_ca30', name: 'Coursework', kind: 'ca', max: 30, order: 1 },
          { id: 'c_exam', name: 'Exam', kind: 'exam', max: 100, order: 2 },
        ],
      }),
    );
    workspace.subjects.push({
      ...workspace.subjects[0],
      id: 'subject_2',
      name: 'Mathematics',
      schemeId: 'scheme_2',
    });
    expect(schemeTotalMax(workspace.schemes[1])).toBe(70);
    setMark(workspace, 'learner_1', 'c_ca30', 30, 'subject_2');
    setMark(workspace, 'learner_1', 'c_exam', 50, 'subject_2');
    const result = computeSubjectResults(workspace, 'subject_2')[0];
    expect(result.total).toBe(50); // 30 + 20
    expect(result.totalMax).toBe(70);
    expect(result.percentage).toBeCloseTo((50 / 70) * 100, 10);
  });
});

describe('overall class results', () => {
  it('normalizes subjects with different maxima to 100 before averaging', () => {
    const workspace = makeWorkspace({ learnerNames: ['A', 'B'] });
    workspace.schemes.push(
      makeScheme({
        id: 'scheme_2',
        examScaleMax: 40,
        components: [
          { id: 'c_ca30', name: 'Coursework', kind: 'ca', max: 30, order: 1 },
          { id: 'c_exam', name: 'Exam', kind: 'exam', max: 100, order: 2 },
        ],
      }),
    );
    workspace.subjects.push({
      ...workspace.subjects[0],
      id: 'subject_2',
      name: 'Mathematics',
      schemeId: 'scheme_2',
    });
    // Learner A: subject 1 = 100%, subject 2 = 50/70 = 71.4286% -> 85.7143%
    fillSubject(workspace, 'learner_1', {
      test1: 20,
      group: 10,
      test2: 10,
      project: 10,
      exam: 100,
    });
    setMark(workspace, 'learner_1', 'c_ca30', 30, 'subject_2');
    setMark(workspace, 'learner_1', 'c_exam', 50, 'subject_2');
    const overall = computeOverallResults(workspace, 'class_1');
    const a = overall.results.find((r) => r.learnerId === 'learner_1')!;
    expect(a.average).toBeCloseTo((100 + (50 / 70) * 100) / 2, 10);
    expect(a.complete).toBe(true);
  });

  it('is never final while any learner has an incomplete subject', () => {
    const workspace = makeWorkspace({ learnerNames: ['A', 'B'] });
    fillSubject(workspace, 'learner_1', {
      test1: 20,
      group: 10,
      test2: 10,
      project: 10,
      exam: 100,
    });
    fillSubject(workspace, 'learner_2', { test1: 10 });
    const overall = computeOverallResults(workspace, 'class_1');
    expect(overall.finalReady).toBe(false);
    expect(overall.results.every((r) => r.finalPosition === null)).toBe(true);
  });

  it('produces shared overall positions when all results are complete', () => {
    const workspace = makeWorkspace({ learnerNames: ['A', 'B', 'C'] });
    workspace.subjects.push({
      ...workspace.subjects[0],
      id: 'subject_2',
      name: 'Mathematics',
      schemeId: 'scheme_1',
    });
    for (const learnerId of ['learner_1', 'learner_2', 'learner_3']) {
      const marks =
        learnerId === 'learner_3'
          ? { test1: 10, group: 10, test2: 10, project: 10, exam: 50 }
          : { test1: 20, group: 10, test2: 10, project: 10, exam: 100 };
      fillSubject(workspace, learnerId, marks);
      fillSubject(workspace, learnerId, marks, 'subject_2');
    }
    const overall = computeOverallResults(workspace, 'class_1');
    expect(overall.finalReady).toBe(true);
    expect(overall.blockingReason).toBeNull();
    const positions = new Map(overall.results.map((r) => [r.learnerId, r.finalPosition]));
    expect(positions.get('learner_1')).toBe(1);
    expect(positions.get('learner_2')).toBe(1);
    expect(positions.get('learner_3')).toBe(3);
  });

  it('never produces an overall position from a single subject', () => {
    const workspace = makeWorkspace({ learnerNames: ['A'] });
    fillSubject(workspace, 'learner_1', {
      test1: 20,
      group: 10,
      test2: 10,
      project: 10,
      exam: 100,
    });
    const overall = computeOverallResults(workspace, 'class_1');
    expect(overall.includedSubjects).toHaveLength(1);
    expect(overall.finalReady).toBe(false);
    expect(overall.blockingReason).toBe('fewer-than-two-subjects');
    expect(overall.results[0].provisionalPosition).toBeNull();
    expect(overall.results[0].finalPosition).toBeNull();
    expect(overall.results[0].average).toBeNull();
  });

  it('marks overall positions incomplete when another required subject has no results', () => {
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
    const overall = computeOverallResults(workspace, 'class_1');
    expect(overall.finalReady).toBe(false);
    expect(overall.blockingReason).toBe('incomplete-results');
    expect(overall.results[0].complete).toBe(false);
    expect(overall.results[0].missingSubjectIds).toEqual(['subject_2']);
    expect(overall.results[0].provisionalPosition).toBe(1);
    expect(overall.results[0].finalPosition).toBeNull();
  });

  it('uses explicit custom weights only when configured', () => {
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
      { test1: 0, group: 0, test2: 0, project: 0, exam: 0 },
      'subject_2',
    );
    const equal = computeOverallResults(workspace, 'class_1').results[0].average;
    expect(equal).toBeCloseTo(50, 10);
    workspace.settings.overallWeighting = 'custom';
    workspace.settings.subjectWeights = { subject_1: 3, subject_2: 1 };
    const custom = computeOverallResults(workspace, 'class_1').results[0].average;
    expect(custom).toBeCloseTo(75, 10);
  });
});

describe('completion', () => {
  it('counts entered and outstanding marks without counting blanks as zero', () => {
    const workspace = makeWorkspace({ learnerNames: ['A', 'B'] });
    fillSubject(workspace, 'learner_1', { test1: 10, group: 5 });
    const completion = subjectCompletion(workspace, 'subject_1');
    expect(completion.required).toBe(10);
    expect(completion.entered).toBe(2);
    expect(completion.outstanding).toBe(8);
  });
});

describe('class summary', () => {
  it('uses complete results only and never turns missing marks into a low average', () => {
    const workspace = makeWorkspace({ learnerNames: ['A', 'B'], subjects: 2 });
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
    // Learner 2 has one CA mark only: a partial total, not a real average.
    fillSubject(workspace, 'learner_2', { test1: 2 });
    workspace.settings.passThreshold = 50;
    const summary = computeClassSummary(workspace, 'class_1');
    expect(summary.average).toBe(100);
    expect(summary.lowest).toBe(100);
    expect(summary.passRate).toBe(1);
    expect(summary.completeLearners).toBe(1);
    expect(summary.incompleteLearners).toBe(1);
  });
});
