import { describe, expect, it } from 'vitest';
import { makeWorkspace, setMark } from '../test/factories';
import type { Workspace } from '../domain/types';
import type { OutboxOperation } from './types';
import {
  assembleWorkspace,
  mergeRemoteWorkspace,
  validatePage,
  type PullPage,
} from './pullProtocol';

function toPages(workspace: Workspace): PullPage[] {
  const base = { snapshot: 'snap-1', revision: workspace.revision };
  const pages: Omit<PullPage, 'pageIndex' | 'next' | 'done'>[] = [
    {
      ...base,
      group: 'meta',
      meta: {
        settings: {
          passThreshold: workspace.settings.passThreshold,
          overallWeighting: workspace.settings.overallWeighting,
          strengthThreshold: workspace.settings.strengthThreshold,
          supportThreshold: workspace.settings.supportThreshold,
          targetThreshold: workspace.settings.targetThreshold,
          lockTimeoutMinutes: workspace.settings.lockTimeoutMinutes,
        },
      },
    },
    {
      ...base,
      group: 'structure',
      structure: {
        years: workspace.academicYears,
        terms: workspace.terms,
        classes: workspace.classes,
      },
    },
    { ...base, group: 'learners', learners: workspace.learners },
    { ...base, group: 'schemes', schemes: workspace.schemes },
    {
      ...base,
      group: 'subjects',
      subjects: workspace.subjects.map((subject) => ({
        ...subject,
        weight: workspace.settings.subjectWeights[subject.id] ?? null,
      })),
    },
    {
      ...base,
      group: 'marks',
      marks: Object.entries(workspace.marks).map(([id, mark]) => ({ id, ...mark })),
    },
    {
      ...base,
      group: 'finalizations',
      finalizations: Object.values(workspace.finalizations),
    },
    { ...base, group: 'interventions', interventions: workspace.interventions },
    { ...base, group: 'observations', observations: workspace.observations },
    {
      ...base,
      group: 'risk',
      riskAcknowledgements: workspace.riskAcknowledgements,
    },
    { ...base, group: 'audits', audits: workspace.audits },
  ];
  return pages.map((page, index) => ({
    ...page,
    pageIndex: index,
    next: index === pages.length - 1 ? null : `token-${index + 1}`,
    done: index === pages.length - 1,
  }));
}

function pending(overrides: Partial<OutboxOperation> = {}): OutboxOperation {
  return {
    operationId: 'op-1',
    clientId: 'client-1',
    baseRevision: 0,
    workspaceJson: '{}',
    changes: [],
    status: 'pending',
    retryCount: 0,
    createdAt: '2026-12-15T10:00:00.000Z',
    updatedAt: '2026-12-15T10:00:00.000Z',
    ...overrides,
  };
}

function populated(): Workspace {
  const workspace = makeWorkspace({ learnerNames: ['A', 'B'], subjects: 2 });
  setMark(workspace, 'learner_1', 'c_test1', 10);
  setMark(workspace, 'learner_1', 'c_test1', 5, 'subject_2');
  workspace.settings.subjectWeights = { subject_1: 2 };
  return workspace;
}

describe('pull assembly', () => {
  it('rebuilds the complete workspace from bounded pages', () => {
    const workspace = populated();
    const pages = toPages(workspace);
    for (const [index, page] of pages.entries()) validatePage(page, index);
    const assembled = assembleWorkspace(pages);
    expect(assembled.workspace.learners).toHaveLength(2);
    expect(assembled.workspace.subjects).toHaveLength(2);
    expect(Object.keys(assembled.workspace.marks)).toHaveLength(2);
    expect(assembled.workspace.settings.supportThreshold).toBe(workspace.settings.supportThreshold);
    expect(assembled.workspace.settings.subjectWeights).toEqual({ subject_1: 2 });
    expect(assembled.revision).toBe(workspace.revision);
    expect(assembled.counts.mark).toBe(2);
  });

  it('rejects repeated and out-of-order pages', () => {
    const pages = toPages(populated());
    expect(() => validatePage(pages[0], 1)).toThrow(/page 0 but page 1 was expected/);
    const repeated = [...pages, pages[2]];
    expect(() => assembleWorkspace(repeated)).toThrow(/repeated|incomplete/);
  });

  it('rejects an incomplete download', () => {
    const pages = toPages(populated()).slice(0, 3);
    expect(() => assembleWorkspace(pages)).toThrow(/incomplete/);
  });

  it('rejects a page with no next cursor', () => {
    const page = { ...toPages(populated())[1], next: null };
    expect(() => validatePage(page, 1)).toThrow(/next cursor/);
  });
});

describe('merging a cloud snapshot into local data', () => {
  it('keeps records named by pending operations even when the cloud copy is older', () => {
    const local = populated();
    local.marks['subject_1::learner_1::c_test1'].updatedAt = '2026-01-01T00:00:00.000Z';
    const remote = structuredClone(local);
    remote.marks['subject_1::learner_1::c_test1'].updatedAt = '2026-12-01T00:00:00.000Z';
    const operations = [
      pending({
        changes: [
          { entityType: 'mark', entityId: 'subject_1::learner_1::c_test1', action: 'update' },
        ],
      }),
    ];
    const merged = mergeRemoteWorkspace(local, remote, operations);
    expect(merged.marks['subject_1::learner_1::c_test1'].updatedAt).toBe(
      '2026-01-01T00:00:00.000Z',
    );
  });

  it('keeps a local record the cloud deleted only when pending work needs it', () => {
    const local = populated();
    const remote = structuredClone(local);
    remote.learners = remote.learners.filter((learner) => learner.id !== 'learner_2');
    const withoutPending = mergeRemoteWorkspace(local, remote, []);
    expect(withoutPending.learners.map((learner) => learner.id)).toEqual(['learner_1']);
    const withPending = mergeRemoteWorkspace(local, remote, [
      pending({ changes: [{ entityType: 'learner', entityId: 'learner_2', action: 'update' }] }),
    ]);
    expect(withPending.learners.map((learner) => learner.id)).toContain('learner_2');
  });

  it('takes the newer cloud value when nothing pending protects the record', () => {
    const local = populated();
    local.marks['subject_1::learner_1::c_test1'].value = 10;
    local.marks['subject_1::learner_1::c_test1'].updatedAt = '2026-01-01T00:00:00.000Z';
    const remote = structuredClone(local);
    remote.marks['subject_1::learner_1::c_test1'].value = 18;
    remote.marks['subject_1::learner_1::c_test1'].updatedAt = '2026-12-01T00:00:00.000Z';
    const merged = mergeRemoteWorkspace(local, remote, []);
    expect(merged.marks['subject_1::learner_1::c_test1'].value).toBe(18);
  });

  it('takes the cloud value for records explicitly resolved to the cloud', () => {
    const local = populated();
    const key = 'subject_1::learner_1::c_test1';
    local.marks[key].value = 10;
    local.marks[key].updatedAt = '2026-12-20T00:00:00.000Z';
    const remote = structuredClone(local);
    remote.marks[key].value = 18;
    remote.marks[key].updatedAt = '2026-01-01T00:00:00.000Z';
    const operations = [
      pending({ changes: [{ entityType: 'mark', entityId: key, action: 'update' }] }),
    ];
    const merged = mergeRemoteWorkspace(local, remote, operations, new Set([`mark:${key}`]));
    expect(merged.marks[key].value).toBe(18);
  });

  it('preserves local identity settings and the active class', () => {
    const local = populated();
    local.settings.teacherName = 'Synthetic Teacher';
    local.settings.schoolName = 'Synthetic School';
    const remote = structuredClone(local);
    remote.settings.teacherName = '';
    remote.settings.schoolName = '';
    remote.settings.supportThreshold = 35;
    const merged = mergeRemoteWorkspace(local, remote, []);
    expect(merged.settings.teacherName).toBe('Synthetic Teacher');
    expect(merged.settings.schoolName).toBe('Synthetic School');
    expect(merged.settings.supportThreshold).toBe(35);
    expect(merged.settings.activeClassId).toBe(local.settings.activeClassId);
  });

  it('preserves device-only classes and refreshes server subject access when requested', () => {
    const local = populated();
    local.classes.push({
      ...local.classes[0]!,
      id: 'class_local',
      name: 'Device-only Class',
    });
    local.subjects.push({
      ...local.subjects[0]!,
      id: 'subject_local',
      classId: 'class_local',
      name: 'Device-only Subject',
      assignedToMe: true,
    });
    const remote = populated();
    remote.subjects[0] = { ...remote.subjects[0]!, assignedToMe: false };
    remote.subjects[0]!.updatedAt = '2025-01-01T00:00:00.000Z';
    const merged = mergeRemoteWorkspace(local, remote, [], new Set(), {
      preserveLocalOnly: true,
    });
    expect(merged.classes.some((cls) => cls.id === 'class_local')).toBe(true);
    expect(merged.subjects.some((subject) => subject.id === 'subject_local')).toBe(true);
    expect(
      merged.subjects.find((subject) => subject.id === remote.subjects[0]!.id)?.assignedToMe,
    ).toBe(false);
  });
});
