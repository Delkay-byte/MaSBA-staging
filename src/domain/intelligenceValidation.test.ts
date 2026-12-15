/**
 * Independent validation of the Intelligence calculations.
 *
 * Every expected value below is computed with plain arithmetic in this file,
 * from the synthetic marks only. The application functions are not used to
 * produce the expectations.
 */
import { describe, expect, it } from 'vitest';
import { makeLearner, makeWorkspace, fillSubject } from '../test/factories';
import type { Workspace } from './types';
import {
  assessmentQuality,
  atRiskLearners,
  classSubjectAnalysis,
  genderAnalysis,
  learnerProfile,
  performanceTrends,
} from './advancedAnalytics';

const T2 = '2026-04-01T00:00:00.000Z';

/** Fill a subject so the result is exactly `percent`: CA = 50% of it, exam = the rest. */
function atPercent(workspace: Workspace, learnerId: string, percent: number, subjectId: string) {
  fillSubject(
    workspace,
    learnerId,
    {
      test1: percent * 0.2,
      group: percent * 0.1,
      test2: percent * 0.1,
      project: percent * 0.1,
      exam: percent,
    },
    subjectId,
  );
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * Term 1: seven learners, two subjects, mixed genders, one incomplete learner
 * and one learner with no recorded gender.
 * Term 2: the same learners (stable master IDs) with improvement, decline and
 * a stable result.
 */
function buildDataset() {
  const workspace = makeWorkspace({
    learnerNames: [
      'Ama Mensah',
      'Kofi Boateng',
      'Efua Asante',
      'Yaw Owusu',
      'Adwoa Baah',
      'Kwame Nkrumah',
      'Nii Tetteh',
    ],
    subjects: 2,
  });
  workspace.subjects[1].name = 'Mathematics';
  const [ama, kofi, efua, yaw, adwoa, kwame, nii] = workspace.learners;
  ama.gender = 'girl';
  kofi.gender = 'boy';
  efua.gender = 'girl';
  yaw.gender = 'boy';
  adwoa.gender = 'girl';
  kwame.gender = 'boy';

  const term1: Record<string, [number, number]> = {
    [ama.id]: [80, 60],
    [kofi.id]: [50, 30],
    [efua.id]: [90, 85],
    [yaw.id]: [40, 20],
    [adwoa.id]: [70, 75],
    [nii.id]: [60, 60],
  };
  for (const [learnerId, marks] of Object.entries(term1)) {
    atPercent(workspace, learnerId, marks[0], 'subject_1');
    atPercent(workspace, learnerId, marks[1], 'subject_2');
  }
  // Kwame: only one CA mark in Mathematics. It must never be treated as a
  // complete result or as a zero.
  fillSubject(workspace, kwame.id, { test1: 10 }, 'subject_2');

  // Second term class with the same master learners.
  workspace.terms.push({
    id: 'term_2',
    academicYearId: 'year_1',
    name: 'Second Term',
    sequence: 2,
    createdAt: T2,
    updatedAt: T2,
  });
  workspace.classes.push({
    id: 'class_2',
    termId: 'term_2',
    name: 'Basic One',
    level: 'Basic 1',
    createdAt: T2,
    updatedAt: T2,
  });
  // Subjects belong to one class. Term 2 gets its own subject records.
  for (const [index, name] of ['English Language', 'Mathematics'].entries()) {
    workspace.subjects.push({
      ...workspace.subjects[index],
      id: `t2_subject_${index + 1}`,
      classId: 'class_2',
      name,
    });
  }
  const term2: Record<string, number> = {
    [ama.id]: 85,
    [kofi.id]: 20,
    [efua.id]: 90,
    [yaw.id]: 60,
    [adwoa.id]: 72.5,
    [kwame.id]: 60,
    [nii.id]: 65,
  };
  for (const [masterId, percent] of Object.entries(term2)) {
    const learner = makeLearner(
      `t2_${masterId}`,
      workspace.learners.find((l) => l.id === masterId)!.fullName,
      'class_2',
    );
    learner.masterId = masterId;
    workspace.learners.push(learner);
    atPercent(workspace, learner.id, percent, 't2_subject_1');
    atPercent(workspace, learner.id, percent, 't2_subject_2');
  }
  return {
    workspace,
    ids: {
      ama: ama.id,
      kofi: kofi.id,
      efua: efua.id,
      yaw: yaw.id,
      adwoa: adwoa.id,
      kwame: kwame.id,
      nii: nii.id,
    },
  };
}

describe('Intelligence: independent validation with populated synthetic data', () => {
  it('computes learner profiles from the marks, never from partial totals', () => {
    const { workspace, ids } = buildDataset();
    const ama = learnerProfile(workspace, 'class_1', ids.ama)!;
    // Expected English: (80*0.5) + (80*0.5) = 80. Mathematics: 60.
    expect(ama.subjects.find((row) => row.subjectName === 'English Language')!.percentage).toBe(80);
    expect(ama.subjects.find((row) => row.subjectName === 'Mathematics')!.percentage).toBe(60);
    expect(ama.overall!.average).toBe(70); // (80 + 60) / 2
    expect(ama.overall!.complete).toBe(true);
    expect(ama.strengths.map((row) => row.subjectName)).toEqual(['English Language']);

    const kwame = learnerProfile(workspace, 'class_1', ids.kwame)!;
    const maths = kwame.subjects.find((row) => row.subjectName === 'Mathematics')!;
    expect(maths.classification).toBe('incomplete');
    expect(kwame.overall!.complete).toBe(false);
    expect(kwame.missingMarks).toBeGreaterThan(0);

    const nii = learnerProfile(workspace, 'class_1', ids.nii)!;
    expect(nii.learner.gender).toBe('unspecified');
  });

  it('compares boys and girls only from recorded, complete results', () => {
    const { workspace, ids } = buildDataset();
    const analysis = genderAnalysis(workspace, 'class_1');
    // Girls: Ama 70, Efua 87.5, Adwoa 72.5 -> mean 76.666...
    expect(analysis.girls.count).toBe(3);
    expect(analysis.girls.withResults).toBe(3);
    expect(analysis.girls.average).toBeCloseTo(mean([70, 87.5, 72.5]), 6);
    // Boys: Kofi 40, Yaw 30 (Kwame incomplete) -> mean 35
    expect(analysis.boys.count).toBe(3);
    expect(analysis.boys.withResults).toBe(2);
    expect(analysis.boys.average).toBeCloseTo(mean([40, 30]), 6);
    expect(analysis.unspecified.count).toBe(1);
    expect(analysis.unspecified.learners.map((row) => row.fullName)).toEqual(['Nii Tetteh']);
    expect(ids.nii).toBe(workspace.learners[6].id);
  });

  it('summarises subjects from complete results only', () => {
    const { workspace } = buildDataset();
    const analysis = classSubjectAnalysis(workspace, 'class_1');
    const english = analysis.subjects.find((row) => row.subjectName === 'English Language')!;
    // English complete averages: 80, 50, 90, 40, 70, 60 -> 65
    expect(english.average).toBeCloseTo(mean([80, 50, 90, 40, 70, 60]), 6);
    const maths = analysis.subjects.find((row) => row.subjectName === 'Mathematics')!;
    // Mathematics complete averages: 60, 30, 85, 20, 75, 60 -> 55 (Kwame has no complete result)
    expect(maths.average).toBeCloseTo(mean([60, 30, 85, 20, 75, 60]), 6);
    expect(analysis.strongest?.subjectName).toBe('English Language');
    expect(analysis.weakest?.subjectName).toBe('Mathematics');
  });

  it('reports real cross-term changes and refuses a single assessment as a trend', () => {
    const { workspace, ids } = buildDataset();
    const trends = performanceTrends(workspace, 'class_1');
    expect(trends.insufficient).toBe(false);
    if (trends.insufficient) return;
    const all = [...trends.improving, ...trends.declining, ...trends.stable];
    const changeOf = (learnerId: string) =>
      all.find((row) => row.learnerId === learnerId)!.scoreChange;
    expect(changeOf(ids.ama)).toBeCloseTo(85 - 70, 6);
    expect(changeOf(ids.kofi)).toBeCloseTo(20 - 40, 6);
    expect(changeOf(ids.adwoa)).toBeCloseTo(0, 6);
    expect(trends.improving.map((row) => row.learnerId)).toContain(ids.ama);
    expect(trends.declining.map((row) => row.learnerId)).toContain(ids.kofi);
    expect(trends.stable.map((row) => row.learnerId)).toContain(ids.adwoa);

    const single = makeWorkspace({ learnerNames: ['A'] });
    expect(performanceTrends(single, 'class_1').insufficient).toBe(true);
  });

  it('uses the preceding term, never a future term, for the change badge', () => {
    const { workspace, ids } = buildDataset();
    // Ama in the earliest term has no previous term.
    const term1 = learnerProfile(workspace, 'class_1', ids.ama)!;
    expect(term1.previousTerm).toBeNull();
    expect(term1.changeFromPrevious).toBeNull();
    // Ama in the second term compares with First Term: 85 - 70 = 15.
    const term2Learner = workspace.learners.find(
      (l) => l.classId === 'class_2' && l.masterId === ids.ama,
    )!;
    const term2 = learnerProfile(workspace, 'class_2', term2Learner.id)!;
    expect(term2.previousTerm?.termName).toBe('First Term');
    expect(term2.changeFromPrevious).toBeCloseTo(15, 6);
    expect(term2.history).not.toHaveProperty('insufficient');
  });

  it('flags at-risk learners with evidence and never diagnoses', () => {
    const { workspace, ids } = buildDataset();
    const risk = atRiskLearners(workspace, 'class_1');
    const kofi = risk.learners.find((row) => row.learnerId === ids.kofi)!;
    expect(kofi.indicators.map((indicator) => indicator.key)).toContain('overall-below-support');
    const yaw = risk.learners.find((row) => row.learnerId === ids.yaw)!;
    // Yaw is at 40% and 20% in two complete subjects: both at or below support.
    expect(yaw.indicators.map((indicator) => indicator.key)).toContain('multiple-subjects-support');
    expect(kofi.indicators.every((indicator) => indicator.evidence.length > 0)).toBe(true);
    const kwame = risk.learners.find((row) => row.learnerId === ids.kwame)!;
    expect(kwame.indicators.map((indicator) => indicator.key)).toContain('missing-assessments');
    expect(risk.learners.filter((row) => row.learnerId === ids.kwame)).toHaveLength(1);
    expect(risk.note).toMatch(/not diagnoses/i);
  });

  it('computes component quality from entered marks and states its limits', () => {
    const { workspace } = buildDataset();
    const quality = assessmentQuality(workspace, 'class_1');
    const english = quality.subjects.find((row) => row.subjectName === 'English Language')!;
    const test1 = english.componentAnalysis.find((row) => row.name === 'Test 1')!;
    // Test 1 max is 20; entered values are 20% of 80, 50, 90, 40, 70, 60 -> 16, 10, 18, 8, 14, 12.
    expect(test1.averagePercentage).toBeCloseTo(
      mean([16, 10, 18, 8, 14, 12].map((v) => (v / 20) * 100)),
      6,
    );
    expect(quality.questionLevelAvailable).toBe(false);
  });

  it('produces no fabricated conclusions for an empty workspace', () => {
    const empty = makeWorkspace({ learnerNames: [] });
    const gender = genderAnalysis(empty, 'class_1');
    expect(gender.boys.average).toBeNull();
    expect(gender.girls.average).toBeNull();
    expect('insufficient' in gender.termComparison).toBe(true);
    expect(classSubjectAnalysis(empty, 'class_1').strongest).toBeNull();
    expect(performanceTrends(empty, 'class_1').insufficient).toBe(true);
    expect(atRiskLearners(empty, 'class_1').learners).toHaveLength(0);
  });
});
