import { describe, expect, it } from 'vitest';
import { createEmptyWorkspace } from '../data/seed';
import type { Workspace } from './types';
import {
  buildDraftBatch,
  cellIdentity,
  draftsForSubject,
  parseMarkInput,
  provisionalSubjectTotal,
} from './studentEntry';
import { draftKeyFor, type CellDraft } from '../offline/drafts';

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
        fullName: 'Synthetic One',
        normalizedName: 'synthetic one',
        gender: 'girl',
        status: 'active',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'learner_2',
        classId: 'class_1',
        fullName: 'Synthetic Two',
        normalizedName: 'synthetic two',
        gender: 'boy',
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
        code: 'MAT',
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
        components: [
          { id: 'c1', name: 'Test 1', kind: 'ca', max: 20, order: 1 },
          { id: 'c2', name: 'Exam', kind: 'exam', max: 100, order: 2 },
        ],
      },
    ],
    marks: {},
  };
}

const components = [
  { id: 'c1', max: 20 },
  { id: 'c2', max: 100 },
];

describe('student entry mark parsing', () => {
  it('keeps blank as null, never zero', () => {
    expect(parseMarkInput('   ', 20)).toEqual({ ok: true, value: null });
  });

  it('treats zero as a real mark', () => {
    expect(parseMarkInput('0', 20)).toEqual({ ok: true, value: 0 });
  });

  it('accepts two decimal places and comma decimals', () => {
    expect(parseMarkInput('12.25', 20)).toEqual({ ok: true, value: 12.25 });
    expect(parseMarkInput('7,5', 20)).toEqual({ ok: true, value: 7.5 });
  });

  it('rejects more than two decimal places, negatives, non-numbers and values above max', () => {
    expect(parseMarkInput('12.345', 20)).toEqual({
      ok: false,
      message: 'Use at most 2 decimal places.',
    });
    expect(parseMarkInput('-1', 20)).toEqual({
      ok: false,
      message: 'A mark cannot be negative.',
    });
    expect(parseMarkInput('abc', 20)).toEqual({ ok: false, message: 'Enter a number.' });
    expect(parseMarkInput('21', 20)).toEqual({ ok: false, message: 'Maximum is 20.' });
  });
});

describe('student entry draft batches', () => {
  const subject = workspace().subjects[0]!;
  const ws = workspace();
  const keyFor = (learnerId: string, componentId: string) =>
    draftKeyFor(cellIdentity(ws, subject, learnerId, componentId));

  it('builds a stable key across class, term, subject, learner and component', () => {
    expect(keyFor('learner_1', 'c1')).toBe('class_1::term_1::subject_1::learner_1::c1');
  });

  it('commits every valid learner and keeps only the invalid entry visible', () => {
    const drafts: Record<string, CellDraft> = {
      [keyFor('learner_1', 'c1')]: { value: '12.5' },
      [keyFor('learner_1', 'c2')]: { value: '80' },
      [keyFor('learner_2', 'c1')]: { value: '999' },
      [keyFor('learner_2', 'c2')]: { value: '55' },
    };
    const result = buildDraftBatch({
      workspace: ws,
      subjectId: 'subject_1',
      components,
      learners: ws.learners,
      drafts,
      keyFor,
    });
    expect(result.valid).toHaveLength(3);
    expect(result.invalid).toEqual([
      { learnerId: 'learner_2', componentId: 'c1', message: 'Maximum is 20.' },
    ]);
  });

  it('treats a blank draft as clearing to null, not zero', () => {
    const withMark = structuredClone(ws);
    withMark.marks['subject_1::learner_1::c1'] = {
      learnerId: 'learner_1',
      subjectId: 'subject_1',
      componentId: 'c1',
      value: 9,
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const result = buildDraftBatch({
      workspace: withMark,
      subjectId: 'subject_1',
      components,
      learners: withMark.learners,
      drafts: { [keyFor('learner_1', 'c1')]: { value: '' } },
      keyFor,
    });
    expect(result.valid).toEqual([
      { subjectId: 'subject_1', learnerId: 'learner_1', componentId: 'c1', value: null },
    ]);
  });

  it('does not queue a draft whose value equals the saved mark', () => {
    const withMark = structuredClone(ws);
    withMark.marks['subject_1::learner_1::c1'] = {
      learnerId: 'learner_1',
      subjectId: 'subject_1',
      componentId: 'c1',
      value: 12,
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const result = buildDraftBatch({
      workspace: withMark,
      subjectId: 'subject_1',
      components,
      learners: withMark.learners,
      drafts: { [keyFor('learner_1', 'c1')]: { value: '12.00' } },
      keyFor,
    });
    expect(result.valid).toHaveLength(0);
    expect(result.unchanged).toEqual([{ learnerId: 'learner_1', componentId: 'c1' }]);
  });

  it('keeps drafts for another subject separate', () => {
    const drafts: Record<string, CellDraft> = {
      [keyFor('learner_1', 'c1')]: { value: '10' },
      'class_1::term_1::subject_2::learner_1::c1': { value: '8' },
    };
    const filtered = draftsForSubject(drafts, 'subject_1');
    expect(Object.keys(filtered)).toEqual([keyFor('learner_1', 'c1')]);
  });

  it('computes a provisional total from saved marks and draft values', () => {
    const scheme = ws.schemes[0]!;
    expect(provisionalSubjectTotal(ws, subject, scheme, 'learner_1', { c1: '15', c2: '50' })).toBe(
      40,
    );
    expect(provisionalSubjectTotal(ws, subject, scheme, 'learner_1', { c1: '15' })).toBeNull();
  });
});
