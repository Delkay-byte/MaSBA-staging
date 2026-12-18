import { describe, expect, it } from 'vitest';
import { createEmptyWorkspace } from '../data/seed';
import type { Workspace } from '../domain/types';
import { planCollabOperations } from './collabOps';

function workspace(): Workspace {
  const base = createEmptyWorkspace();
  return {
    ...base,
    academicYears: [
      {
        id: 'year_1',
        name: '2026/2027',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    terms: [
      {
        id: 'term_1',
        academicYearId: 'year_1',
        name: 'Term 1',
        sequence: 1,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    classes: [
      {
        id: 'class_1',
        termId: 'term_1',
        name: 'Synthetic Class',
        level: 'Basic One',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    learners: [
      {
        id: 'learner_1',
        classId: 'class_1',
        fullName: 'Synthetic Learner',
        normalizedName: 'synthetic learner',
        gender: 'girl',
        status: 'active',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    subjects: [
      {
        id: 'subject_1',
        classId: 'class_1',
        name: 'Mathematics',
        code: 'MATH',
        schemeId: base.schemes[0]!.id,
        includeInOverall: true,
        assignedToMe: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    schemes: [
      {
        ...base.schemes[0]!,
        components: [{ id: 'c1', name: 'Test 1', kind: 'ca', max: 20, order: 1 }],
      },
    ],
    marks: {},
  };
}

describe('collaboration operation planning', () => {
  it('treats a class-level OWOP opt-in change as a workspace snapshot change', () => {
    const previous = workspace();
    const next = structuredClone(previous);
    next.classes[0]!.owopEnabled = true;
    const plan = planCollabOperations(previous, next);
    expect(plan.structuralChange).toBe(true);
  });

  it('turns a mark edit into one record operation with its base value', () => {
    const previous = workspace();
    previous.marks['subject_1::learner_1::c1'] = {
      learnerId: 'learner_1',
      subjectId: 'subject_1',
      componentId: 'c1',
      value: 8,
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const next = structuredClone(previous);
    next.marks['subject_1::learner_1::c1']!.value = 12;
    const plan = planCollabOperations(previous, next);
    expect(plan.structuralChange).toBe(false);
    expect(plan.operations).toHaveLength(1);
    const op = plan.operations[0]!;
    expect(op.entityType).toBe('mark');
    if (op.entityType !== 'mark') return;
    expect(op.classId).toBe('class_1');
    expect(op.learnerClientId).toBe('learner_1');
    expect(op.componentClientId).toBe('c1');
    expect(op.baseValue).toBe(8);
    expect(op.value).toBe(12);
    expect(op.operationId).toMatch(/[0-9a-f-]{36}/);
  });

  it('clears a deleted mark to null without losing the previous value', () => {
    const previous = workspace();
    previous.marks['subject_1::learner_1::c1'] = {
      learnerId: 'learner_1',
      subjectId: 'subject_1',
      componentId: 'c1',
      value: 9,
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const next = structuredClone(previous);
    delete next.marks['subject_1::learner_1::c1'];
    const op = planCollabOperations(previous, next).operations[0]!;
    if (op.entityType !== 'mark') throw new Error('expected mark');
    expect(op.value).toBeNull();
    expect(op.baseValue).toBe(9);
  });

  it('sends a learner rename with the base name for conflict detection', () => {
    const previous = workspace();
    const next = structuredClone(previous);
    next.learners[0]!.fullName = 'Renamed Synthetic Learner';
    const plan = planCollabOperations(previous, next);
    expect(plan.structuralChange).toBe(false);
    const op = plan.operations[0]!;
    if (op.entityType !== 'learner') throw new Error('expected learner');
    expect(op.action).toBe('update');
    expect(op.baseName).toBe('Synthetic Learner');
    expect(op.fullName).toBe('Renamed Synthetic Learner');
  });

  it('flags structural additions instead of inventing unsupported operations', () => {
    const previous = workspace();
    const next = structuredClone(previous);
    next.learners.push({
      ...previous.learners[0]!,
      id: 'learner_2',
      fullName: 'Second Synthetic Learner',
    });
    const plan = planCollabOperations(previous, next);
    expect(plan.structuralChange).toBe(true);
    expect(plan.operations).toHaveLength(0);
  });

  it('does not queue new-mark operations for a structural import (snapshot carries them)', () => {
    const previous = workspace();
    const next = structuredClone(previous);
    next.learners.push({
      ...previous.learners[0]!,
      id: 'learner_2',
      fullName: 'Imported Synthetic Learner',
    });
    next.marks['subject_1::learner_2::c1'] = {
      learnerId: 'learner_2',
      subjectId: 'subject_1',
      componentId: 'c1',
      value: 15,
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const plan = planCollabOperations(previous, next);
    expect(plan.structuralChange).toBe(true);
    expect(plan.operations).toHaveLength(0);
  });

  it('still queues a first mark entered without structural change', () => {
    const previous = workspace();
    const next = structuredClone(previous);
    next.marks['subject_1::learner_1::c1'] = {
      learnerId: 'learner_1',
      subjectId: 'subject_1',
      componentId: 'c1',
      value: 15,
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const plan = planCollabOperations(previous, next);
    expect(plan.structuralChange).toBe(false);
    expect(plan.operations).toHaveLength(1);
  });

  it('does not queue a mark value with more than two decimal places', () => {
    const previous = workspace();
    const next = structuredClone(previous);
    next.marks['subject_1::learner_1::c1'] = {
      learnerId: 'learner_1',
      subjectId: 'subject_1',
      componentId: 'c1',
      value: 12.345,
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const plan = planCollabOperations(previous, next);
    expect(plan.operations).toHaveLength(0);
    expect(plan.invalidMarks).toEqual(['subject_1::learner_1::c1']);
  });

  it('produces nothing when the workspace did not change', () => {
    const previous = workspace();
    const plan = planCollabOperations(previous, structuredClone(previous));
    expect(plan.operations).toHaveLength(0);
    expect(plan.structuralChange).toBe(false);
  });

  it('queues a Subject Teacher first mark as a single-record operation even with a structural edit', () => {
    const previous = workspace();
    const next = structuredClone(previous);
    next.learners.push({
      ...previous.learners[0]!,
      id: 'learner_2',
      fullName: 'Second Synthetic Learner',
    });
    next.marks['subject_1::learner_1::c1'] = {
      learnerId: 'learner_1',
      subjectId: 'subject_1',
      componentId: 'c1',
      value: 15,
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const plan = planCollabOperations(previous, next, { snapshotFallback: false });
    expect(plan.structuralChange).toBe(true);
    expect(plan.operations).toHaveLength(1);
    expect(plan.operations[0]!.entityType).toBe('mark');
  });

  it('keeps Class Teacher structural planning unchanged by default', () => {
    const previous = workspace();
    const next = structuredClone(previous);
    next.learners.push({
      ...previous.learners[0]!,
      id: 'learner_2',
      fullName: 'Second Synthetic Learner',
    });
    next.marks['subject_1::learner_1::c1'] = {
      learnerId: 'learner_1',
      subjectId: 'subject_1',
      componentId: 'c1',
      value: 15,
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const plan = planCollabOperations(previous, next, { snapshotFallback: true });
    expect(plan.structuralChange).toBe(true);
    expect(plan.operations).toHaveLength(0);
  });
});
