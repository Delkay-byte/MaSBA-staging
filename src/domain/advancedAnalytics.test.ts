import { describe, expect, it } from 'vitest';
import { makeWorkspace, fillSubject, makeLearner } from '../test/factories';
import {
  assessmentQuality,
  atRiskLearners,
  classSubjectAnalysis,
  genderAnalysis,
  learnerProfile,
  performanceTrends,
} from './advancedAnalytics';
import type { Workspace } from './types';

function addSecondSubject(workspace: Workspace, classId = 'class_1', id = 'subject_2') {
  workspace.subjects.push({
    ...workspace.subjects[0],
    id,
    classId,
    name: 'Mathematics',
    schemeId: 'scheme_1',
  });
}

function fullMarks(
  workspace: Workspace,
  learnerId: string,
  value: number,
  subjectId = 'subject_1',
) {
  fillSubject(
    workspace,
    learnerId,
    {
      test1: value * 0.2,
      group: value * 0.1,
      test2: value * 0.1,
      project: value * 0.1,
      exam: value,
    },
    subjectId,
  );
}

describe('gender analysis', () => {
  it('uses recorded gender only and excludes unspecified from the two-group comparison', () => {
    const workspace = makeWorkspace({ learnerNames: ['A', 'B', 'C'] });
    workspace.learners[0].gender = 'boy';
    workspace.learners[1].gender = 'girl';
    // learner_3 deliberately has no gender
    addSecondSubject(workspace);
    for (const learner of workspace.learners) {
      fullMarks(workspace, learner.id, 80);
      fullMarks(workspace, learner.id, 80, 'subject_2');
    }
    const analysis = genderAnalysis(workspace, 'class_1');
    expect(analysis.boys.count).toBe(1);
    expect(analysis.girls.count).toBe(1);
    expect(analysis.unspecified.count).toBe(1);
    expect(analysis.boys.average).toBeCloseTo(80, 6);
    expect(analysis.unspecified.note).toMatch(/not included/i);
    expect(analysis.note).toMatch(/does not determine ability/i);
  });
});

describe('learner profile', () => {
  it('explains strengths, support needs and missing marks with thresholds', () => {
    const workspace = makeWorkspace({ learnerNames: ['A', 'B'] });
    addSecondSubject(workspace);
    fullMarks(workspace, 'learner_1', 90);
    // Second subject: one CA mark only -> incomplete, never judged as support.
    fillSubject(workspace, 'learner_1', { test1: 2 }, 'subject_2');
    fullMarks(workspace, 'learner_2', 60);
    fullMarks(workspace, 'learner_2', 60, 'subject_2');

    const profile = learnerProfile(workspace, 'class_1', 'learner_1')!;
    expect(profile.strengths.map((row) => row.subjectName)).toEqual(['English Language']);
    expect(profile.support.map((row) => row.subjectName)).toEqual([]);
    const second = profile.subjects.find((row) => row.subjectName === 'Mathematics')!;
    expect(second.classification).toBe('incomplete');
    expect(second.reason).toMatch(/missing components/i);
    expect(profile.missingMarks).toBeGreaterThan(0);
    expect(profile.strengths[0].reason).toMatch(/strength threshold/i);
    expect(profile.note).toMatch(/not permanent labels/i);

    // A complete low result is still classified as support.
    const completeLow = makeWorkspace({ learnerNames: ['A'] });
    fullMarks(completeLow, 'learner_1', 10);
    const lowProfile = learnerProfile(completeLow, 'class_1', 'learner_1')!;
    expect(lowProfile.support.map((row) => row.subjectName)).toEqual(['English Language']);
    expect(lowProfile.support[0].reason).toMatch(/support threshold/i);
  });
});

describe('class subject analysis', () => {
  it('normalises different subject results and identifies strongest and weakest', () => {
    const workspace = makeWorkspace({ learnerNames: ['A'] });
    addSecondSubject(workspace);
    fullMarks(workspace, 'learner_1', 90);
    fullMarks(workspace, 'learner_1', 30, 'subject_2');
    const analysis = classSubjectAnalysis(workspace, 'class_1');
    expect(analysis.strongest?.subjectName).toBe('English Language');
    expect(analysis.weakest?.subjectName).toBe('Mathematics');
  });
});

describe('performance trends', () => {
  it('compares actual scores across terms instead of position alone', () => {
    const workspace = makeWorkspace({ learnerNames: ['A'] });
    addSecondSubject(workspace);
    fullMarks(workspace, 'learner_1', 50);
    fullMarks(workspace, 'learner_1', 50, 'subject_2');

    const term2 = {
      id: 'term_2',
      academicYearId: 'year_1',
      name: 'Second Term',
      sequence: 2,
      createdAt: '2026-02-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z',
    };
    workspace.terms.push(term2);
    workspace.classes.push({
      id: 'class_2',
      termId: term2.id,
      name: 'Basic One',
      level: 'Basic 1',
      createdAt: term2.createdAt,
      updatedAt: term2.updatedAt,
    });
    const copy = makeLearner('learner_2', 'A', 'class_2');
    copy.masterId = 'learner_1';
    workspace.learners.push(copy);
    addSecondSubject(workspace, 'class_2', 'subject_3');
    addSecondSubject(workspace, 'class_2', 'subject_4');
    fullMarks(workspace, 'learner_2', 80, 'subject_3');
    fullMarks(workspace, 'learner_2', 80, 'subject_4');

    const trends = performanceTrends(workspace, 'class_2');
    expect(trends.insufficient).toBe(false);
    if (trends.insufficient) return;
    expect(trends.improving[0].learnerName).toBe('A');
    expect(trends.improving[0].scoreChange).toBeCloseTo(30, 6);
    expect(trends.note).toMatch(/not class position alone/i);
  });

  it('does not invent a trend with one term', () => {
    const workspace = makeWorkspace({ learnerNames: ['A'] });
    expect(performanceTrends(workspace, 'class_1').insufficient).toBe(true);
  });
});

describe('at-risk indicators', () => {
  it('shows exact evidence and attaches teacher acknowledgement', () => {
    const workspace = makeWorkspace({ learnerNames: ['A'] });
    addSecondSubject(workspace);
    // Two complete low subjects produce the multi-subject support indicator.
    fillSubject(workspace, 'learner_1', { test1: 2, group: 1, test2: 1, project: 1, exam: 10 });
    fillSubject(
      workspace,
      'learner_1',
      { test1: 2, group: 1, test2: 1, project: 1, exam: 10 },
      'subject_2',
    );
    // A third subject with a single CA mark keeps the missing-assessment indicator.
    addSecondSubject(workspace, 'class_1', 'subject_3');
    fillSubject(workspace, 'learner_1', { test1: 1 }, 'subject_3');
    workspace.riskAcknowledgements.push({
      id: 'risk_1',
      classId: 'class_1',
      learnerId: 'learner_1',
      indicatorKey: 'multiple-subjects-support',
      status: 'acknowledged',
      note: 'Spoke with the learner.',
      updatedAt: '2026-12-14T00:00:00.000Z',
    });
    const analysis = atRiskLearners(workspace, 'class_1');
    const learner = analysis.learners.find((row) => row.learnerId === 'learner_1')!;
    expect(learner.indicators.map((indicator) => indicator.key)).toContain(
      'multiple-subjects-support',
    );
    expect(learner.indicators.map((indicator) => indicator.key)).toContain('missing-assessments');
    expect(
      learner.indicators.find((indicator) => indicator.key === 'multiple-subjects-support')
        ?.acknowledgement,
    ).toBe('acknowledged');
    expect(analysis.note).toMatch(/not diagnoses/i);
  });
});

describe('assessment quality', () => {
  it('reports component averages and CA versus exam differences', () => {
    const workspace = makeWorkspace({ learnerNames: ['A', 'B'] });
    fillSubject(workspace, 'learner_1', { test1: 20, group: 10, test2: 10, project: 10, exam: 50 });
    fillSubject(workspace, 'learner_2', { test1: 10, group: 5, test2: 5, project: 5, exam: 100 });
    const quality = assessmentQuality(workspace, 'class_1');
    const english = quality.subjects[0];
    expect(english.componentAnalysis).toHaveLength(5);
    expect(english.componentAnalysis[0].averagePercentage).toBeCloseTo(75, 6);
    expect(english.caAverage).toBeCloseTo(37.5, 6);
    expect(english.examAverage).toBeCloseTo(37.5, 6);
    expect(quality.questionLevelAvailable).toBe(false);
  });
});
