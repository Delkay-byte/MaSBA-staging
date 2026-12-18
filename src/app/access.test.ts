import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useClassAccess } from './access';
import type { Subject } from '../domain/types';

const state = vi.hoisted(() => ({
  collabState: { status: 'idle' as string },
  sharedClasses: {
    status: 'ready' as string,
    loading: false,
    classes: [] as {
      clientId: string;
      role: 'class_teacher' | 'subject_teacher' | 'viewer';
      permissions: { view: boolean; enterMarks: boolean; edit: boolean; finalize: boolean };
    }[],
  },
}));

vi.mock('./hooks', () => ({
  useSync: () => ({ collabState: state.collabState }),
  useSharedClasses: () => state.sharedClasses,
}));

function subject(assignedToMe?: boolean): Subject {
  return {
    id: 's1',
    classId: 'c1',
    name: 'MATHS',
    code: 'MAT',
    schemeId: 'scheme',
    includeInOverall: true,
    assignedToMe,
    createdAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
  };
}

function setRole(
  role: 'class_teacher' | 'subject_teacher' | 'viewer',
  permissions: { view: boolean; enterMarks: boolean; edit: boolean; finalize: boolean },
  loading = false,
) {
  state.collabState.status = 'idle';
  state.sharedClasses.loading = loading;
  state.sharedClasses.classes = [{ clientId: 'c1', role, permissions }];
}

beforeEach(() => {
  state.collabState.status = 'idle';
  state.sharedClasses.loading = false;
  state.sharedClasses.classes = [];
});

describe('authoritative class access', () => {
  it('requires permissions.enterMarks for a Subject Teacher even when assignedToMe is true', () => {
    setRole('subject_teacher', { view: true, enterMarks: false, edit: false, finalize: false });
    const { result } = renderHook(() => useClassAccess('c1'));
    expect(result.current.canEditSubject(subject(true))).toBe(false);
    expect(result.current.editBlockReason(subject(true))).toMatch(/not assigned|permission/i);
  });

  it('allows a Subject Teacher only assigned subjects with enterMarks permission', () => {
    setRole('subject_teacher', { view: true, enterMarks: true, edit: false, finalize: false });
    const { result } = renderHook(() => useClassAccess('c1'));
    expect(result.current.canEditSubject(subject(true))).toBe(true);
    expect(result.current.canEditSubject(subject(false))).toBe(false);
    expect(result.current.canEditSubject(subject(undefined))).toBe(true);
  });

  it('keeps viewers read-only and gives Class Teachers full subject access', () => {
    setRole('viewer', { view: true, enterMarks: false, edit: false, finalize: false });
    let { result } = renderHook(() => useClassAccess('c1'));
    expect(result.current.canEditSubject(subject(true))).toBe(false);
    expect(result.current.canFinalizeSubject(subject(true))).toBe(false);
    setRole('class_teacher', { view: false, enterMarks: false, edit: false, finalize: false });
    ({ result } = renderHook(() => useClassAccess('c1')));
    expect(result.current.canEditSubject(subject(false))).toBe(true);
    expect(result.current.canFinalizeSubject(subject(false))).toBe(true);
  });

  it('denies editing while shared membership is loading and allows local-only classes', () => {
    state.collabState.status = 'idle';
    state.sharedClasses.classes = [];
    state.sharedClasses.loading = true;
    let { result } = renderHook(() => useClassAccess('c1'));
    expect(result.current.loading).toBe(true);
    expect(result.current.canEditSubject(subject(true))).toBe(false);
    state.collabState.status = 'local-only';
    state.sharedClasses.classes = [];
    state.sharedClasses.loading = false;
    ({ result } = renderHook(() => useClassAccess('c1')));
    expect(result.current.localOnly).toBe(true);
    expect(result.current.canEditSubject(subject(false))).toBe(true);
  });
});
