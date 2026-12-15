import { describe, expect, it } from 'vitest';
import { findGenderColumn, parseGenderCell } from './excelImport';
import { addLearner } from '../data/actions';
import { createEmptyWorkspace } from '../data/seed';
import { createAcademicYear, createTerm, createClass } from '../data/actions';

describe('learner gender data rules', () => {
  it('maps only unambiguous gender values and leaves unknown values for correction', () => {
    expect(parseGenderCell('male')).toBe('boy');
    expect(parseGenderCell('M')).toBe('boy');
    expect(parseGenderCell('Boy')).toBe('boy');
    expect(parseGenderCell('female')).toBe('girl');
    expect(parseGenderCell('F')).toBe('girl');
    expect(parseGenderCell('girl')).toBe('girl');
    expect(parseGenderCell('')).toBe('unspecified');
    expect(parseGenderCell('unknown')).toBe('unspecified');
    expect(parseGenderCell('7')).toBe('unspecified');
  });

  it('finds a gender column only from an explicit header', () => {
    expect(findGenderColumn(['STUDENT NAME', 'GENDER', 'CA (/20)'])).toBe(1);
    expect(findGenderColumn(['STUDENT NAME', 'SEX', 'CA (/20)'])).toBe(1);
    expect(findGenderColumn(['STUDENT NAME', 'M', 'F', 'CA (/20)'])).toBeUndefined();
    expect(findGenderColumn(['STUDENT NAME', 'CA (/20)'])).toBeUndefined();
  });

  it('requires Boy or Girl when a learner is registered', () => {
    let workspace = createEmptyWorkspace();
    workspace = createAcademicYear(workspace, '2026');
    workspace = createTerm(workspace, workspace.academicYears[0].id, 'First Term');
    workspace = createClass(workspace, workspace.terms[0].id, 'Class A', 'Class A');

    expect(() =>
      addLearner(workspace, workspace.classes[0].id, 'Synthetic Learner', 'boy'),
    ).not.toThrow();
    const next = addLearner(workspace, workspace.classes[0].id, 'Synthetic Learner', 'girl');
    expect(next.learners[0].gender).toBe('girl');
    expect(() =>
      addLearner(workspace, workspace.classes[0].id, 'Synthetic Learner', 'unspecified' as 'boy'),
    ).toThrow(/Boy or Girl/);
  });
});
