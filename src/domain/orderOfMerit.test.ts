import { describe, expect, it } from 'vitest';
import { createDefaultScheme, createEmptyWorkspace, normalizeWorkspace } from '../data/seed';
import { rankScores } from './ranking';
import type { ClassGroup, Learner, Subject, Workspace } from './types';
import {
  MIN_ORDER_OF_MERIT_ROWS,
  buildOrderOfMerit,
  formatOrderOfMeritScore,
  orderOfMeritDateLabel,
  orderOfMeritStatus,
  orderOfMeritSubjectLabel,
  orderOfMeritSubjects,
  ordinalLabel,
  todayLocalIsoDate,
  isValidIssueDate,
} from './orderOfMerit';

const at = '2026-01-01T00:00:00.000Z';

interface SetupOptions {
  level?: string;
  className?: string;
  owopEnabled?: boolean;
  subjectNames?: string[];
  learnerNames?: string[];
  schoolName?: string;
  schoolSubheading?: string;
  inactiveNames?: string[];
}

function makeWorkspace(options: SetupOptions = {}): Workspace {
  const workspace = createEmptyWorkspace();
  const year = { id: 'year1', name: '2026/2027', createdAt: at, updatedAt: at };
  const term = {
    id: 'term1',
    academicYearId: year.id,
    name: 'First Term',
    sequence: 1,
    createdAt: at,
    updatedAt: at,
  };
  const cls: ClassGroup = {
    id: 'class1',
    termId: term.id,
    name: options.className ?? 'Basic 5 A',
    level: options.level ?? 'Basic 5',
    owopEnabled: options.owopEnabled,
    createdAt: at,
    updatedAt: at,
  };
  workspace.academicYears = [year];
  workspace.terms = [term];
  workspace.classes = [cls];
  const scheme = createDefaultScheme('scheme1');
  workspace.schemes = [scheme];
  const names = options.learnerNames ?? ['Ama Serwaa', 'Kofi Mensah', 'Efua Asante'];
  workspace.learners = names.map<Learner>((name, index) => ({
    id: `learner_${index + 1}`,
    classId: cls.id,
    fullName: name,
    normalizedName: name.toLowerCase(),
    masterId: `master_${index + 1}`,
    status: 'active',
    createdAt: at,
    updatedAt: at,
  }));
  for (const [index, name] of (options.inactiveNames ?? []).entries()) {
    workspace.learners.push({
      id: `inactive_${index + 1}`,
      classId: cls.id,
      fullName: name,
      normalizedName: name.toLowerCase(),
      status: 'inactive',
      createdAt: at,
      updatedAt: at,
    });
  }
  const subjectNames = options.subjectNames ?? ['ENGLISH LANGUAGE', 'MATHEMATICS', 'SCIENCE'];
  workspace.subjects = subjectNames.map<Subject>((name, index) => ({
    id: `subject_${index + 1}`,
    classId: cls.id,
    name,
    code: name.slice(0, 3).toUpperCase(),
    schemeId: scheme.id,
    includeInOverall: true,
    assignedToMe: true,
    createdAt: at,
    updatedAt: at,
  }));
  workspace.settings.schoolName = options.schoolName ?? 'Synthetic Community School';
  if (options.schoolSubheading !== undefined) {
    workspace.settings.schoolSubheading = options.schoolSubheading;
  }
  return workspace;
}

/** CA is full (50); exam raw fills the rest so the subject total is exact. */
function setSubjectTotal(
  workspace: Workspace,
  learnerId: string,
  subjectId: string,
  total: number,
): void {
  const subject = workspace.subjects.find((entry) => entry.id === subjectId)!;
  const scheme = workspace.schemes.find((entry) => entry.id === subject.schemeId)!;
  const components = Object.fromEntries(scheme.components.map((c) => [c.id, c]));
  for (const component of scheme.components) {
    const key = `${subjectId}::${learnerId}::${component.id}`;
    if (component.kind === 'ca') {
      workspace.marks[key] = {
        learnerId,
        subjectId,
        componentId: component.id,
        value: components[component.id]!.max,
        updatedAt: at,
      };
    } else {
      workspace.marks[key] = {
        learnerId,
        subjectId,
        componentId: component.id,
        value: (total - 50) * 2,
        updatedAt: at,
      };
    }
  }
}

/** Sets the CA marks to an exact total and the exam to zero. */
function setCaTotal(
  workspace: Workspace,
  learnerId: string,
  subjectId: string,
  caTotal: number,
): void {
  const subject = workspace.subjects.find((entry) => entry.id === subjectId)!;
  const scheme = workspace.schemes.find((entry) => entry.id === subject.schemeId)!;
  let remaining = caTotal;
  for (const component of scheme.components) {
    const value = component.kind === 'ca' ? Math.min(component.max, remaining) : 0;
    if (component.kind === 'ca') remaining -= value;
    workspace.marks[`${subjectId}::${learnerId}::${component.id}`] = {
      learnerId,
      subjectId,
      componentId: component.id,
      value,
      updatedAt: at,
    };
  }
}

function setZero(workspace: Workspace, learnerId: string, subjectId: string): void {
  for (const component of workspace.schemes[0].components) {
    workspace.marks[`${subjectId}::${learnerId}::${component.id}`] = {
      learnerId,
      subjectId,
      componentId: component.id,
      value: 0,
      updatedAt: at,
    };
  }
}

function finalizeAll(workspace: Workspace): void {
  const cls = workspace.classes[0];
  for (const subject of workspace.subjects) {
    workspace.finalizations[`final_subject_${subject.id}`] = {
      id: `final_subject_${subject.id}`,
      scope: 'subject',
      subjectId: subject.id,
      classId: cls.id,
      finalizedAt: at,
      finalizedBy: 'teacher',
    };
  }
  workspace.finalizations[`final_overall_${cls.id}`] = {
    id: `final_overall_${cls.id}`,
    scope: 'overall',
    classId: cls.id,
    finalizedAt: at,
    finalizedBy: 'teacher',
  };
}

describe('Order of Merit context', () => {
  it('uses the selected class name, term and academic year', () => {
    const workspace = makeWorkspace({ className: 'Basic 1 A', level: 'Basic 1' });
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.classTitle).toBe('ORDER OF MERIT BASIC 1 A');
    expect(document.className).toBe('Basic 1 A');
    expect(document.termLabel).toBe('1');
    expect(document.academicYear).toBe('2026/2027');
  });

  it('uses the Basic 5 class name without hardcoding the reference class', () => {
    const workspace = makeWorkspace({ className: 'Basic 5 B', level: 'Basic 5' });
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.classTitle).toBe('ORDER OF MERIT BASIC 5 B');
  });

  it('uses the fuller class level when it contains the class name', () => {
    const workspace = makeWorkspace({ className: 'ONE', level: 'BASIC ONE' });
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.classTitle).toBe('ORDER OF MERIT BASIC ONE');
    expect(document.className).toBe('BASIC ONE');
  });

  it('keeps an unrelated class level out of the title', () => {
    const workspace = makeWorkspace({ className: 'Basic 5 A', level: 'UPPER PRIMARY' });
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.classTitle).toBe('ORDER OF MERIT BASIC 5 A');
    expect(document.className).toBe('Basic 5 A');
  });

  it('counts only active learners in the class roster', () => {
    const workspace = makeWorkspace({
      learnerNames: ['A', 'B', 'C'],
      inactiveNames: ['Gone', 'Left'],
    });
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.numberInClass).toBe(3);
    expect(document.rows).toHaveLength(3);
  });

  it('keeps two schools separate', () => {
    const first = makeWorkspace({ schoolName: 'School One', schoolSubheading: 'Foundation One' });
    const second = makeWorkspace({ schoolName: 'School Two', schoolSubheading: '' });
    const one = buildOrderOfMerit(first, 'class1')!;
    const two = buildOrderOfMerit(second, 'class1')!;
    expect(one.schoolName).toBe('School One');
    expect(one.schoolSubheading).toBe('Foundation One');
    expect(two.schoolName).toBe('School Two');
    expect(two.schoolSubheading).toBe('');
  });

  it('accepts an authoritative identity override without touching the workspace', () => {
    const workspace = makeWorkspace({ schoolName: 'Local Cached School' });
    const document = buildOrderOfMerit(workspace, 'class1', {
      schoolName: 'Backend School',
      schoolSubheading: 'Backend Foundation',
    })!;
    expect(document.schoolName).toBe('Backend School');
    expect(document.schoolSubheading).toBe('Backend Foundation');
    expect(workspace.settings.schoolName).toBe('Local Cached School');
  });

  it('defaults the issue date to today and preserves an explicit date', () => {
    const workspace = makeWorkspace();
    const today = buildOrderOfMerit(workspace, 'class1')!;
    expect(today.issueDate).toBe(todayLocalIsoDate());
    const explicit = buildOrderOfMerit(workspace, 'class1', { issueDate: '2026-12-17' })!;
    expect(explicit.issueDate).toBe('2026-12-17');
    expect(explicit.dateLabel).toBe('17 DEC 2026');
  });

  it('formats and validates dates', () => {
    expect(orderOfMeritDateLabel('2026-02-03')).toBe('03 FEB 2026');
    expect(isValidIssueDate('2026-02-03')).toBe(true);
    expect(isValidIssueDate('2026-02-31')).toBe(false);
    expect(isValidIssueDate('')).toBe(false);
  });
});

describe('Order of Merit subject columns', () => {
  it('follows the reference subject order', () => {
    const workspace = makeWorkspace({
      subjectNames: [
        'FRENCH',
        'HISTORY',
        'CREATIVE ARTS',
        'COMPUTING',
        'EWE',
        'RELIGIOUS AND MORAL EDUCATION',
        'SCIENCE',
        'MATHEMATICS',
        'ENGLISH LANGUAGE',
      ],
    });
    const cls = workspace.classes[0];
    expect(orderOfMeritSubjects(workspace, cls).map((s) => orderOfMeritSubjectLabel(s))).toEqual([
      'ENG. LANG',
      'MATHS',
      'SCIENCE',
      'RME',
      'EWE',
      'COMPTG',
      'CR. ARTS',
      'HISTORY',
      'FRENCH',
    ]);
  });

  it('never prints OWOP for Basic 1-9 even when a historical OWOP subject exists', () => {
    const workspace = makeWorkspace({
      level: 'Basic 3',
      subjectNames: ['ENGLISH LANGUAGE', 'OUR WORLD OUR PEOPLE (OWOP)', 'MATHEMATICS'],
    });
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.subjects.map((s) => s.label)).toEqual(['ENG. LANG', 'MATHS']);
  });

  it('allows OWOP for Nursery/KG only when the teacher enabled it', () => {
    const enabled = makeWorkspace({
      level: 'KG 2',
      owopEnabled: true,
      subjectNames: ['ENGLISH LANGUAGE', 'OUR WORLD OUR PEOPLE (OWOP)', 'MATHEMATICS'],
    });
    const disabled = makeWorkspace({
      level: 'KG 2',
      owopEnabled: false,
      subjectNames: ['ENGLISH LANGUAGE', 'OUR WORLD OUR PEOPLE (OWOP)', 'MATHEMATICS'],
    });
    expect(buildOrderOfMerit(enabled, 'class1')!.subjects.map((s) => s.label)).toEqual([
      'ENG. LANG',
      'MATHS',
      'OWOP',
    ]);
    expect(buildOrderOfMerit(disabled, 'class1')!.subjects.map((s) => s.label)).toEqual([
      'ENG. LANG',
      'MATHS',
    ]);
  });

  it('keeps custom configured subjects with their existing abbreviation', () => {
    const workspace = makeWorkspace({
      subjectNames: ['ENGLISH LANGUAGE', 'GHANAIAN LANGUAGE', 'MATHEMATICS'],
    });
    workspace.subjects[1].code = 'GHL';
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.subjects.map((s) => s.label)).toEqual(['ENG. LANG', 'MATHS', 'GHL']);
  });
});

describe('Order of Merit scores and ranking', () => {
  it('preserves decimal subject scores', () => {
    const workspace = makeWorkspace({ learnerNames: ['Ama'], subjectNames: ['SCIENCE'] });
    setSubjectTotal(workspace, 'learner_1', 'subject_1', 84.5);
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.rows[0].scores).toEqual([84.5]);
    expect(formatOrderOfMeritScore(84.5)).toBe('84.5');
    expect(formatOrderOfMeritScore(90)).toBe('90');
    expect(formatOrderOfMeritScore(82.5)).toBe('82.5');
  });

  it('validates the reference arithmetic: 715', () => {
    const workspace = makeWorkspace({
      learnerNames: ['Reference Learner'],
      subjectNames: [
        'ENGLISH LANGUAGE',
        'MATHEMATICS',
        'SCIENCE',
        'RELIGIOUS AND MORAL EDUCATION',
        'EWE',
        'COMPUTING',
        'CREATIVE ARTS',
        'HISTORY',
      ],
    });
    const values = [90, 82, 84.5, 91, 98, 82.5, 95, 92];
    values.forEach((value, index) => {
      setSubjectTotal(workspace, 'learner_1', `subject_${index + 1}`, value);
    });
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.rows[0].scores).toEqual(values);
    expect(document.rows[0].total).toBe(715);
  });

  it('keeps blank and genuine zero distinguishable', () => {
    const workspace = makeWorkspace({ learnerNames: ['Blank', 'Zero'], subjectNames: ['SCIENCE'] });
    setZero(workspace, 'learner_2', 'subject_1');
    const document = buildOrderOfMerit(workspace, 'class1')!;
    const blank = document.rows.find((row) => row.learnerName === 'Blank')!;
    const zero = document.rows.find((row) => row.learnerName === 'Zero')!;
    expect(blank.scores[0]).toBeNull();
    expect(blank.total).toBeNull();
    expect(zero.scores[0]).toBe(0);
    expect(zero.total).toBe(0);
    expect(formatOrderOfMeritScore(zero.total)).toBe('0');
  });

  it('does not fabricate a total when one required subject is missing', () => {
    const workspace = makeWorkspace({ learnerNames: ['Ama'], subjectNames: ['SCIENCE', 'MATHS'] });
    setSubjectTotal(workspace, 'learner_1', 'subject_1', 70);
    const document = buildOrderOfMerit(workspace, 'class1')!;
    const science = document.subjects.findIndex((subject) => subject.label === 'SCIENCE');
    expect(document.subjects.map((subject) => subject.label)).toEqual(['MATHS', 'SCIENCE']);
    expect(document.rows[0].scores[science]).toBe(70);
    expect(document.rows[0].scores[1 - science]).toBeNull();
    expect(document.rows[0].total).toBeNull();
    expect(document.rows[0].position).toBeNull();
  });

  it('matches the canonical overall positions, including ties', () => {
    const workspace = makeWorkspace({
      learnerNames: ['A', 'B', 'C', 'D'],
      subjectNames: ['SCIENCE', 'MATHS'],
    });
    const scores = [
      [90, 80],
      [90, 80],
      [70, 60],
      [60, 50],
    ];
    scores.forEach((pair, index) => {
      pair.forEach((value, subjectIndex) => {
        setSubjectTotal(workspace, `learner_${index + 1}`, `subject_${subjectIndex + 1}`, value);
      });
    });
    const document = buildOrderOfMerit(workspace, 'class1')!;
    const canonical = rankScores(
      document.rows.map((row) => ({ id: row.learnerId, score: row.average ?? 0 })),
    );
    for (const row of document.rows) {
      expect(row.position).toBe(canonical.get(row.learnerId));
    }
    expect(document.rows.map((row) => row.position)).toEqual([1, 1, 3, 4]);
    expect(document.rows.map((row) => row.positionLabel)).toEqual(['1ST', '1ST', '3RD', '4TH']);
  });

  it('formats competition ordinals correctly', () => {
    expect(ordinalLabel(1)).toBe('1ST');
    expect(ordinalLabel(2)).toBe('2ND');
    expect(ordinalLabel(3)).toBe('3RD');
    expect(ordinalLabel(4)).toBe('4TH');
    expect(ordinalLabel(11)).toBe('11TH');
    expect(ordinalLabel(12)).toBe('12TH');
    expect(ordinalLabel(13)).toBe('13TH');
    expect(ordinalLabel(21)).toBe('21ST');
    expect(ordinalLabel(null)).toBe('');
  });

  it('uses the additive total for display and the canonical average for position', () => {
    const workspace = makeWorkspace({
      learnerNames: ['A', 'B'],
      subjectNames: ['SCIENCE', 'MATHS'],
    });
    setSubjectTotal(workspace, 'learner_1', 'subject_1', 90);
    setSubjectTotal(workspace, 'learner_1', 'subject_2', 90);
    setSubjectTotal(workspace, 'learner_2', 'subject_1', 100);
    setSubjectTotal(workspace, 'learner_2', 'subject_2', 80);
    const document = buildOrderOfMerit(workspace, 'class1')!;
    // Both totals are 180; the canonical average is equal too, so the tie stands.
    expect(document.rows.map((row) => row.total)).toEqual([180, 180]);
    expect(document.rows.map((row) => row.position)).toEqual([1, 1]);
  });
});

describe('Order of Merit rows and pages', () => {
  it('keeps a genuine blank-row block for a small class', () => {
    const workspace = makeWorkspace({ learnerNames: ['A', 'B', 'C'] });
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.pages).toHaveLength(1);
    expect(document.blankRows).toBe(MIN_ORDER_OF_MERIT_ROWS - 3);
  });

  it('fits 25 learners on one page with no blank rows', () => {
    const workspace = makeWorkspace({
      learnerNames: Array.from({ length: 25 }, (_, index) => `Learner ${index + 1}`),
    });
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.pages).toHaveLength(1);
    expect(document.pages[0]).toHaveLength(25);
    expect(document.blankRows).toBe(0);
  });

  it('continues a larger class without losing or duplicating learners', () => {
    const workspace = makeWorkspace({
      learnerNames: Array.from({ length: 41 }, (_, index) => `Learner ${index + 1}`),
    });
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.pages).toHaveLength(2);
    const flattened = document.pages.flat().map((row) => row.learnerId);
    expect(flattened).toHaveLength(41);
    expect(new Set(flattened).size).toBe(41);
  });

  it('keeps long learner names untruncated', () => {
    const longName = 'Nana Kwabena Osei-Bonsu Mensah-Agyeman Boateng';
    const workspace = makeWorkspace({ learnerNames: [longName] });
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.rows[0].learnerName).toBe(longName);
  });
});

describe('Order of Merit status', () => {
  it('is a draft with reasons until subject and overall results are finalized', () => {
    const workspace = makeWorkspace();
    const status = orderOfMeritStatus(workspace, 'class1');
    expect(status.official).toBe(false);
    expect(status.reasons.join(' ')).toMatch(/missing marks/i);
    expect(status.reasons.join(' ')).toMatch(/not finalized/i);
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.status).toBe('draft');
  });

  it('is official only when every result is complete and finalized', () => {
    const workspace = makeWorkspace({ learnerNames: ['A'], subjectNames: ['SCIENCE', 'MATHS'] });
    setSubjectTotal(workspace, 'learner_1', 'subject_1', 80);
    setSubjectTotal(workspace, 'learner_1', 'subject_2', 70);
    finalizeAll(workspace);
    const status = orderOfMeritStatus(workspace, 'class1');
    expect(status.reasons).toEqual([]);
    expect(status.official).toBe(true);
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.status).toBe('official');
    expect(document.rows[0].positionIsFinal).toBe(true);
  });

  it('returns to draft when a finalization is reopened', () => {
    const workspace = makeWorkspace({ learnerNames: ['A'], subjectNames: ['SCIENCE', 'MATHS'] });
    setSubjectTotal(workspace, 'learner_1', 'subject_1', 80);
    setSubjectTotal(workspace, 'learner_1', 'subject_2', 70);
    finalizeAll(workspace);
    workspace.finalizations['final_overall_class1']!.reopenedAt = at;
    expect(orderOfMeritStatus(workspace, 'class1').official).toBe(false);
    expect(orderOfMeritStatus(workspace, 'class1').reasons.join(' ')).toMatch(/not finalized/i);
  });

  it('blocks official issue without a configured school name', () => {
    const workspace = makeWorkspace({ learnerNames: ['A'], subjectNames: ['SCIENCE', 'MATHS'] });
    workspace.settings.schoolName = '  ';
    setSubjectTotal(workspace, 'learner_1', 'subject_1', 80);
    setSubjectTotal(workspace, 'learner_1', 'subject_2', 70);
    finalizeAll(workspace);
    const status = orderOfMeritStatus(workspace, 'class1');
    expect(status.official).toBe(false);
    expect(status.reasons.join(' ')).toMatch(/school name/i);
  });

  it('accepts the authoritative school identity when the local cache is empty', () => {
    const workspace = makeWorkspace({ learnerNames: ['A'], subjectNames: ['SCIENCE', 'MATHS'] });
    workspace.settings.schoolName = '';
    setSubjectTotal(workspace, 'learner_1', 'subject_1', 80);
    setSubjectTotal(workspace, 'learner_1', 'subject_2', 70);
    finalizeAll(workspace);
    expect(orderOfMeritStatus(workspace, 'class1').official).toBe(false);
    expect(orderOfMeritStatus(workspace, 'class1', 'Backend School').official).toBe(true);
    const document = buildOrderOfMerit(workspace, 'class1', { schoolName: 'Backend School' })!;
    expect(document.status).toBe('official');
    expect(document.schoolName).toBe('Backend School');
  });

  it('changes the result signature after an authorized result change', () => {
    const workspace = makeWorkspace({ learnerNames: ['A'], subjectNames: ['SCIENCE'] });
    setSubjectTotal(workspace, 'learner_1', 'subject_1', 80);
    const before = buildOrderOfMerit(workspace, 'class1')!.resultSignature;
    setSubjectTotal(workspace, 'learner_1', 'subject_1', 81);
    const after = buildOrderOfMerit(workspace, 'class1')!.resultSignature;
    expect(before).not.toBe(after);
  });
});

describe('Order of Merit TOTAL and POSITION consistency', () => {
  it('agrees for equal weights and equal maximum scores', () => {
    const workspace = makeWorkspace({
      learnerNames: ['A', 'B', 'C'],
      subjectNames: ['SCIENCE', 'MATHS'],
    });
    setSubjectTotal(workspace, 'learner_1', 'subject_1', 90);
    setSubjectTotal(workspace, 'learner_1', 'subject_2', 80);
    setSubjectTotal(workspace, 'learner_2', 'subject_1', 85);
    setSubjectTotal(workspace, 'learner_2', 'subject_2', 85);
    setSubjectTotal(workspace, 'learner_3', 'subject_1', 70);
    setSubjectTotal(workspace, 'learner_3', 'subject_2', 75);
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.totalPositionConsistent).toBe(true);
    expect(document.totalPositionMismatches).toEqual([]);
  });

  it('keeps tied overall results consistent', () => {
    const workspace = makeWorkspace({
      learnerNames: ['A', 'B'],
      subjectNames: ['SCIENCE', 'MATHS'],
    });
    for (const learnerId of ['learner_1', 'learner_2']) {
      setSubjectTotal(workspace, learnerId, 'subject_1', 80);
      setSubjectTotal(workspace, learnerId, 'subject_2', 70);
    }
    const document = buildOrderOfMerit(workspace, 'class1')!;
    expect(document.rows.map((row) => row.position)).toEqual([1, 1]);
    expect(document.rows.map((row) => row.total)).toEqual([150, 150]);
    expect(document.totalPositionConsistent).toBe(true);
  });

  it('detects a divergence with custom subject weights and blocks official issue', () => {
    const workspace = makeWorkspace({
      learnerNames: ['A', 'B'],
      subjectNames: ['SCIENCE', 'MATHS'],
    });
    workspace.settings.overallWeighting = 'custom';
    workspace.settings.subjectWeights = { subject_1: 3, subject_2: 1 };
    setSubjectTotal(workspace, 'learner_1', 'subject_1', 90);
    setSubjectTotal(workspace, 'learner_1', 'subject_2', 50);
    setSubjectTotal(workspace, 'learner_2', 'subject_1', 70);
    setSubjectTotal(workspace, 'learner_2', 'subject_2', 90);
    const document = buildOrderOfMerit(workspace, 'class1')!;
    const a = document.rows.find((row) => row.learnerId === 'learner_1')!;
    const b = document.rows.find((row) => row.learnerId === 'learner_2')!;
    // Weighted average puts A first; the additive total puts B first.
    expect(a.position!).toBeLessThan(b.position!);
    expect(a.total!).toBeLessThan(b.total!);
    expect(document.totalPositionConsistent).toBe(false);
    expect(document.totalPositionMismatches.length).toBeGreaterThan(0);

    finalizeAll(workspace);
    const finalized = buildOrderOfMerit(workspace, 'class1')!;
    expect(finalized.status).toBe('draft');
    expect(finalized.statusReasons.join(' ')).toMatch(/TOTAL and POSITION/i);
  });

  it('agrees under the approved SUM_OF_SUBJECT_TOTALS policy with custom weights', () => {
    const workspace = makeWorkspace({
      learnerNames: ['A', 'B'],
      subjectNames: ['SCIENCE', 'MATHS'],
    });
    workspace.settings.rankingPolicy = 'sum_of_subject_totals';
    workspace.settings.overallWeighting = 'custom';
    workspace.settings.subjectWeights = { subject_1: 3, subject_2: 1 };
    setSubjectTotal(workspace, 'learner_1', 'subject_1', 90);
    setSubjectTotal(workspace, 'learner_1', 'subject_2', 50);
    setSubjectTotal(workspace, 'learner_2', 'subject_1', 70);
    setSubjectTotal(workspace, 'learner_2', 'subject_2', 90);
    finalizeAll(workspace);
    const document = buildOrderOfMerit(workspace, 'class1')!;
    const a = document.rows.find((row) => row.learnerId === 'learner_1')!;
    const b = document.rows.find((row) => row.learnerId === 'learner_2')!;
    expect(b.total!).toBe(160);
    expect(a.total!).toBe(140);
    expect(b.position).toBe(1);
    expect(a.position).toBe(2);
    expect(document.rankingPolicy).toBe('sum_of_subject_totals');
    expect(document.totalPositionConsistent).toBe(true);
    expect(document.status).toBe('official');
  });

  it('detects a divergence when subject maximum scores differ', () => {
    const workspace = makeWorkspace({
      learnerNames: ['A', 'B'],
      subjectNames: ['SCIENCE', 'MATHS'],
    });
    const secondScheme = createDefaultScheme('scheme2');
    secondScheme.examScaleMax = 0; // this subject totals 50, not 100
    workspace.schemes.push(secondScheme);
    workspace.subjects[1].schemeId = secondScheme.id;
    setSubjectTotal(workspace, 'learner_1', 'subject_1', 100);
    setCaTotal(workspace, 'learner_1', 'subject_2', 10);
    setSubjectTotal(workspace, 'learner_2', 'subject_1', 60);
    setCaTotal(workspace, 'learner_2', 'subject_2', 50);
    const document = buildOrderOfMerit(workspace, 'class1')!;
    // Identical printed totals, different official positions.
    expect(document.rows.map((row) => row.total)).toEqual([110, 110]);
    expect(new Set(document.rows.map((row) => row.position)).size).toBe(2);
    expect(document.totalPositionConsistent).toBe(false);
  });
});

describe('Order of Merit workspace normalization', () => {
  it('keeps existing workspaces valid when the subheading is absent', () => {
    const workspace = makeWorkspace();
    delete workspace.settings.schoolSubheading;
    const normalized = normalizeWorkspace(workspace);
    expect(normalized.settings.schoolSubheading).toBe('');
    expect(normalized.settings.schoolName).toBe('Synthetic Community School');
  });
});
