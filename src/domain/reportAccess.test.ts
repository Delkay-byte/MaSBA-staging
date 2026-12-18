import { describe, expect, it } from 'vitest';
import { reportCapabilities } from './reportAccess';

const permissions = { view: true, enterMarks: true, edit: false, finalize: false };

describe('report role capabilities', () => {
  it('gives the Class Teacher full reporting access', () => {
    expect(
      reportCapabilities({
        loading: false,
        localOnly: false,
        shared: true,
        role: 'class_teacher',
        permissions: { view: true, enterMarks: false, edit: false, finalize: false },
      }),
    ).toMatchObject({
      canView: true,
      canManage: true,
      canEditFields: true,
      canManageSignature: true,
      canIssue: true,
      canReissue: true,
    });
  });

  it('keeps Subject Teachers and viewers read-only on official reports', () => {
    for (const role of ['subject_teacher', 'viewer'] as const) {
      const capabilities = reportCapabilities({
        loading: false,
        localOnly: false,
        shared: true,
        role,
        permissions: {
          view: true,
          enterMarks: role === 'subject_teacher',
          edit: false,
          finalize: false,
        },
      });
      expect(capabilities).toEqual({
        canView: true,
        canManage: false,
        canEditFields: false,
        canManageSignature: false,
        canIssue: false,
        canReissue: false,
      });
    }
  });

  it('denies read access when the backend view permission is missing and waits while loading', () => {
    expect(
      reportCapabilities({
        loading: false,
        localOnly: false,
        shared: true,
        role: 'viewer',
        permissions: { view: false, enterMarks: false, edit: false, finalize: false },
      }).canView,
    ).toBe(false);
    expect(
      reportCapabilities({
        loading: true,
        localOnly: false,
        shared: true,
        role: 'class_teacher',
        permissions,
      }).canManage,
    ).toBe(false);
  });

  it('allows local-only device classes to manage their own reports', () => {
    expect(
      reportCapabilities({
        loading: false,
        localOnly: true,
        shared: false,
        role: null,
        permissions: null,
      }).canManage,
    ).toBe(true);
  });
});
