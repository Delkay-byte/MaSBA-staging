import { describe, expect, it } from 'vitest';
import {
  buildReportSheet,
  canIssueReport,
  classLevelLabel,
  emptyManualFields,
  isBasicOneToNine,
  isOwopSubject,
  owopPolicy,
  performanceBand,
  reportSubjects,
  validateReportScheme,
} from './reportSheet';
import { createEmptyWorkspace, createDefaultScheme, normalizeWorkspace } from '../data/seed';
import { nowIso } from './ids';
import type { ClassGroup, Learner, Subject } from './types';

function workspaceWith(level: string, owopEnabled = false) {
  const workspace = createEmptyWorkspace();
  const at = nowIso();
  const year = { id: 'year1', name: '2026/2027', createdAt: at, updatedAt: at };
  const term = {
    id: 'term1',
    academicYearId: year.id,
    name: '1',
    sequence: 1,
    createdAt: at,
    updatedAt: at,
  };
  const cls: ClassGroup = {
    id: 'class1',
    termId: term.id,
    name: 'Basic 6 A',
    level,
    owopEnabled,
    createdAt: at,
    updatedAt: at,
  };
  workspace.academicYears = [year];
  workspace.terms = [term];
  workspace.classes = [cls];
  const scheme = createDefaultScheme('scheme1');
  workspace.schemes = [scheme];
  const learners: Learner[] = [
    {
      id: 'l1',
      classId: cls.id,
      fullName: 'Ama Serwaa',
      normalizedName: 'ama serwaa',
      status: 'active',
      createdAt: at,
      updatedAt: at,
    },
    {
      id: 'l2',
      classId: cls.id,
      fullName: 'Kofi Mensah',
      normalizedName: 'kofi mensah',
      status: 'active',
      createdAt: at,
      updatedAt: at,
    },
  ];
  workspace.learners = learners;
  const makeSubject = (id: string, name: string): Subject => ({
    id,
    classId: cls.id,
    name,
    code: id.toUpperCase(),
    schemeId: scheme.id,
    includeInOverall: true,
    assignedToMe: true,
    createdAt: at,
    updatedAt: at,
  });
  workspace.subjects = [
    makeSubject('s_eng', 'ENGLISH LANGUAGE'),
    makeSubject('s_math', 'MATHS'),
    makeSubject('s_owop', 'OUR WORLD OUR PEOPLE (OWOP)'),
  ];
  const components = scheme.components;
  const marks: Record<string, number> = {
    's_eng::l1::scheme1_test1': 18,
    's_eng::l1::scheme1_group': 10,
    's_eng::l1::scheme1_test2': 9,
    's_eng::l1::scheme1_project': 10,
    's_eng::l1::scheme1_exam': 80,
    's_eng::l2::scheme1_test1': 14,
    's_eng::l2::scheme1_group': 8,
    's_eng::l2::scheme1_test2': 7,
    's_eng::l2::scheme1_project': 9,
    's_eng::l2::scheme1_exam': 60,
  };
  for (const [key, value] of Object.entries(marks)) {
    const [subjectId, learnerId, componentId] = key.split('::');
    workspace.marks[key] = { subjectId, learnerId, componentId, value, updatedAt: at };
  }
  void components;
  return workspace;
}

describe('OWOP policy safety', () => {
  it('recognises Basic levels with a trailing section letter', () => {
    expect(isBasicOneToNine('Basic 1')).toBe(true);
    expect(isBasicOneToNine('Basic 6A')).toBe(true);
    expect(isBasicOneToNine('BASIC 9 B')).toBe(true);
    expect(isBasicOneToNine('Basic 10')).toBe(false);
    expect(isBasicOneToNine('UPPER PRIMARY')).toBe(false);
  });

  it('never rewrites stored subjects during routine workspace loading', () => {
    const workspace = workspaceWith('Basic 6A');
    const before = workspace.subjects.find((subject) => isOwopSubject(subject))!;
    expect(before.includeInOverall).toBe(true);
    const loaded = normalizeWorkspace(structuredClone(workspace));
    const after = loaded.subjects.find((subject) => subject.id === before.id)!;
    expect(after.includeInOverall).toBe(true);
    expect(loaded.subjects).toEqual(workspace.subjects);
    // Report policy still excludes OWOP without touching stored records.
    expect(reportSubjects(loaded, loaded.classes[0]).some((s) => isOwopSubject(s))).toBe(false);
  });
});

describe('performance bands', () => {
  it('uses exact unrounded boundaries', () => {
    const expected = [
      [80, 'ADVANCE (A)'],
      [79.99, 'PROFICIENT (P)'],
      [75, 'PROFICIENT (P)'],
      [74.99, 'APPROACHING PROFICIENCY (AP)'],
      [70, 'APPROACHING PROFICIENCY (AP)'],
      [69.99, 'DEVELOPING (D)'],
      [65, 'DEVELOPING (D)'],
      [64.99, 'BEGINNING (B)'],
    ] as const;
    for (const [score, meaning] of expected) {
      expect(performanceBand(score)?.meaning).toBe(meaning);
    }
  });

  it('gives incomplete subjects no band', () => {
    expect(performanceBand(null)).toBeNull();
    expect(performanceBand(undefined)).toBeNull();
    expect(performanceBand(Number.NaN)).toBeNull();
  });

  it('preserves the official rubric text and order', () => {
    expect(performanceBand(80)?.description).toContain('automatically and flexibly');
    expect(performanceBand(72)?.description).toContain('with little guidance');
    expect(performanceBand(64)?.description).toContain('lack of essential knowledge and skills');
  });
});

describe('OWOP curriculum policy', () => {
  it('excludes OWOP from Basic 1, 6 and 9', () => {
    for (const level of ['Basic 1', 'Basic 6', 'BASIC 9']) {
      expect(owopPolicy(level, true)).toBe('excluded');
      const workspace = workspaceWith(level, true);
      expect(reportSubjects(workspace, workspace.classes[0]).some(isOwopSubject)).toBe(false);
    }
  });

  it('requires opt-in for Nursery and KG', () => {
    expect(owopPolicy('Nursery', false)).toBe('excluded');
    expect(owopPolicy('Nursery', true)).toBe('included');
    expect(owopPolicy('KG', true)).toBe('included');
    for (const level of ['Nursery', 'KG']) {
      const workspace = workspaceWith(level, true);
      expect(reportSubjects(workspace, workspace.classes[0]).some(isOwopSubject)).toBe(true);
      const off = workspaceWith(level, false);
      expect(reportSubjects(off, off.classes[0]).some(isOwopSubject)).toBe(false);
    }
  });

  it('uses the configured class-level label verbatim', () => {
    expect(classLevelLabel(workspaceWith('UPPER PRIMARY').classes[0])).toBe('UPPER PRIMARY');
    expect(classLevelLabel(workspaceWith('  lower primary ').classes[0])).toBe('lower primary');
  });
});

describe('scheme validation and report build', () => {
  it('accepts the verified 50/50 scheme and rejects a different one', () => {
    expect(validateReportScheme(createDefaultScheme()).ok).toBe(true);
    const scheme = createDefaultScheme();
    scheme.examScaleMax = 40;
    expect(validateReportScheme(scheme).ok).toBe(false);
  });

  it('builds a report without inventing marks or positions', () => {
    const workspace = workspaceWith('UPPER PRIMARY');
    const data = buildReportSheet(workspace, 'class1', 'l1', {
      manual: { ...emptyManualFields(), classTeacherRemarks: 'Good progress.' },
      signature: 'data:image/png;base64,AAA',
      signatureVersion: '1',
    });
    expect(data).not.toBeNull();
    const english = data!.subjects.find((row) => row.name === 'ENGLISH LANGUAGE')!;
    expect(english.classHomework).toBe(47);
    expect(english.exam).toBe(40);
    expect(english.total).toBe(87);
    expect(english.remark).toBe('ADVANCE (A)');
    expect(english.position).toBe(1);
    const maths = data!.subjects.find((row) => row.name === 'MATHS')!;
    expect(maths.total).toBeNull();
    expect(maths.remark).toBeNull();
    expect(maths.position).toBeNull();
    expect(canIssueReport(data!).ok).toBe(false);
  });

  it('gives no total, position or remark for a partially marked subject', () => {
    const workspace = workspaceWith('UPPER PRIMARY');
    // One exam component is missing: blanks must not become zero.
    delete workspace.marks['s_eng::l1::scheme1_exam'];
    const data = buildReportSheet(workspace, 'class1', 'l1', {
      manual: { ...emptyManualFields(), classTeacherRemarks: 'Good progress.' },
      signature: 'data:image/png;base64,AAA',
      signatureVersion: '1',
    })!;
    const english = data.subjects.find((row) => row.name === 'ENGLISH LANGUAGE')!;
    expect(english.classHomework).toBe(47);
    expect(english.total).toBeNull();
    expect(english.position).toBeNull();
    expect(english.remark).toBeNull();
    expect(canIssueReport(data).ok).toBe(false);
  });

  it('blocks issue without signature or remarks', () => {
    const workspace = workspaceWith('UPPER PRIMARY');
    const data = buildReportSheet(workspace, 'class1', 'l1')!;
    expect(canIssueReport(data).ok).toBe(false);
    for (const subjectId of ['s_math', 's_owop']) {
      for (const [index, component] of createDefaultScheme('scheme1').components.entries()) {
        const value = component.kind === 'exam' ? 80 : 10;
        workspace.marks[`${subjectId}::l1::${component.id}`] = {
          subjectId,
          learnerId: 'l1',
          componentId: component.id,
          value: index === 0 ? value : value,
          updatedAt: nowIso(),
        };
      }
    }
    const complete = buildReportSheet(workspace, 'class1', 'l1', {
      manual: {
        ...emptyManualFields(),
        attendance: '90',
        outOf: '100',
        attitudeConduct: 'Good',
        interest: 'High',
        classTeacherRemarks: 'Well done.',
        promotedTo: 'Basic 7',
      },
      signature: 'data:image/png;base64,AAA',
    })!;
    expect(canIssueReport(complete).ok).toBe(true);
  });
});
