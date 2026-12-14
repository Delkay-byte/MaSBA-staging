import { describe, expect, it } from 'vitest';
import { metaRevision, tabsToWorkspace, workspaceToTabs } from './serialize';
import { makeWorkspace, fillSubject } from '../../test/factories';

describe('Google Sheets serialization', () => {
  it('round-trips the workspace including marks, settings and audits', () => {
    const workspace = makeWorkspace({ learnerNames: ['A', 'B'] });
    fillSubject(workspace, 'learner_1', { test1: 10, exam: 50 });
    workspace.settings.passThreshold = 40;
    workspace.settings.subjectWeights = { subject_1: 2 };
    workspace.subjects[0].assignedToMe = false;
    workspace.subjects[0].teacherLabel = 'Another teacher';
    workspace.audits.push({
      id: 'audit_1',
      at: '2026-01-01T00:00:00.000Z',
      actor: 'teacher',
      action: 'mark.update',
      entityType: 'mark',
      entityId: 'x',
      summary: 'Changed a mark.',
    });
    const tabs = workspaceToTabs(workspace);
    const restored = tabsToWorkspace(tabs)!;
    expect(restored.learners.map((l) => l.fullName)).toEqual(['A', 'B']);
    expect(restored.subjects).toHaveLength(1);
    expect(restored.subjects[0].assignedToMe).toBe(false);
    expect(restored.subjects[0].teacherLabel).toBe('Another teacher');
    expect(restored.schemes[0].components).toHaveLength(5);
    expect(Object.keys(restored.marks)).toHaveLength(2);
    expect(restored.settings.passThreshold).toBe(40);
    expect(restored.settings.subjectWeights).toEqual({ subject_1: 2 });
    expect(restored.audits[0].summary).toBe('Changed a mark.');
  });

  it('reads the revision marker', () => {
    const workspace = makeWorkspace();
    workspace.revision = 17;
    const tabs = workspaceToTabs(workspace);
    expect(metaRevision(tabs)).toBe(17);
  });

  it('treats an empty workbook as no workspace', () => {
    expect(tabsToWorkspace({})).toBeNull();
  });
});
