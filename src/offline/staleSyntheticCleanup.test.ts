import { describe, expect, it } from 'vitest';
import { makeWorkspace, makeLearner } from '../test/factories';
import { markKey } from '../domain/types';
import {
  REMOVED_SYNTHETIC_CLASS_CLIENT_IDS,
  stripRemovedSyntheticClasses,
} from './staleSyntheticCleanup';

const REMOVED_ONE = REMOVED_SYNTHETIC_CLASS_CLIENT_IDS[0];
const REMOVED_QA = REMOVED_SYNTHETIC_CLASS_CLIENT_IDS[2];

describe('targeted stale synthetic class cleanup', () => {
  it('removes only the exact synthetic classes and their dependent records', () => {
    const workspace = makeWorkspace({ learnerNames: ['Preserved Learner'] });
    // Preserve the original Basic 5 records and add stale synthetic ones.
    workspace.academicYears.push({
      id: 'year_qa',
      name: '2025/2026',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    workspace.terms.push({
      id: 'term_qa',
      academicYearId: 'year_qa',
      name: 'Stale Term',
      sequence: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    workspace.classes.push(
      {
        id: REMOVED_ONE!,
        termId: 'term_qa',
        name: 'ONE',
        level: 'Basic 1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: REMOVED_QA!,
        termId: 'term_1',
        name: 'MaSBA LIVE COLLAB QA',
        level: 'QA',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    );
    workspace.learners.push({
      ...makeLearner('learner_stale', 'Synthetic Stale', REMOVED_ONE!),
      admissionNumber: 'OLD-1',
    });
    workspace.subjects.push({
      id: 'subject_stale',
      classId: REMOVED_ONE!,
      name: 'Stale Subject',
      code: 'STL',
      schemeId: 'scheme_1',
      includeInOverall: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    workspace.marks[markKey('subject_stale', 'learner_stale', 'c_test1')] = {
      learnerId: 'learner_stale',
      subjectId: 'subject_stale',
      componentId: 'c_test1',
      value: 15,
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    // A preserved mark in Basic 5 must survive untouched.
    workspace.marks[markKey('subject_1', 'learner_1', 'c_test1')] = {
      learnerId: 'learner_1',
      subjectId: 'subject_1',
      componentId: 'c_test1',
      value: 18,
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    workspace.audits.push(
      {
        id: 'audit_stale',
        at: '2026-01-01T00:00:00.000Z',
        actor: 'teacher',
        action: 'learner.create',
        entityType: 'learner',
        entityId: 'learner_stale',
        summary: 'stale',
      },
      {
        id: 'audit_keep',
        at: '2026-01-01T00:00:00.000Z',
        actor: 'teacher',
        action: 'learner.create',
        entityType: 'learner',
        entityId: 'learner_1',
        summary: 'keep',
      },
    );
    workspace.settings.activeClassId = REMOVED_QA!;

    const result = stripRemovedSyntheticClasses(workspace);
    expect(result.changed).toBe(true);
    expect(result.removedClassIds.sort()).toEqual([REMOVED_ONE, REMOVED_QA].sort());
    expect(result.workspace.classes.map((cls) => cls.name)).toEqual(['Basic One']);
    expect(result.workspace.learners.map((learner) => learner.fullName)).toEqual([
      'Preserved Learner',
    ]);
    expect(result.workspace.terms.map((term) => term.id)).not.toContain('term_qa');
    expect(result.workspace.academicYears.map((year) => year.id)).not.toContain('year_qa');
    expect(result.workspace.subjects.map((subject) => subject.id)).toEqual(['subject_1']);
    expect(Object.keys(result.workspace.marks)).toEqual([
      markKey('subject_1', 'learner_1', 'c_test1'),
    ]);
    expect(result.workspace.audits.map((audit) => audit.id)).toEqual(['audit_keep']);
    // The preserved class and its data stay available and active selection is repaired.
    expect(result.workspace.settings.activeClassId).toBe('class_1');
    expect(result.workspace.settings.activeTermId).toBe('term_1');
    expect(result.workspace.settings.activeAcademicYearId).toBe('year_1');
  });

  it('never changes workspaces that contain no removed synthetic classes', () => {
    const workspace = makeWorkspace();
    const result = stripRemovedSyntheticClasses(workspace);
    expect(result.changed).toBe(false);
    expect(result.removedClassIds).toEqual([]);
    expect(result.workspace).toBe(workspace);
  });

  it('keeps a shared term or academic year referenced by a preserved class', () => {
    const workspace = makeWorkspace({ learnerNames: [] });
    workspace.classes.push({
      id: REMOVED_ONE!,
      termId: 'term_1',
      name: 'ONE',
      level: 'Basic 1',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const result = stripRemovedSyntheticClasses(workspace);
    expect(result.workspace.classes.map((cls) => cls.name)).toEqual(['Basic One']);
    expect(result.workspace.terms.map((term) => term.id)).toContain('term_1');
    expect(result.workspace.academicYears.map((year) => year.id)).toContain('year_1');
  });
});
