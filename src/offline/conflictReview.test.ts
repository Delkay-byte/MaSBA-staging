import { describe, expect, it } from 'vitest';
import { makeWorkspace, setMark } from '../test/factories';
import type { SyncConflict } from './types';
import { buildConflictReview, fingerprintText } from './conflictReview';

function conflictFor(
  local: ReturnType<typeof makeWorkspace>,
  extra: Partial<SyncConflict> = {},
): SyncConflict {
  return {
    operationId: 'op-1',
    localWorkspaceJson: JSON.stringify(local),
    serverRevision: 4,
    detectedAt: '2026-12-15T19:38:00.000Z',
    baseRevision: 1,
    changes: [{ entityType: 'mark', entityId: 'subject_1::learner_1::c_test1', action: 'update' }],
    ...extra,
  };
}

describe('buildConflictReview', () => {
  it('shows base, local and cloud values for a mark changed on both sides', () => {
    const base = makeWorkspace({ learnerNames: ['Ada Lovelace'] });
    setMark(base, 'learner_1', 'c_test1', 5);
    const local = structuredClone(base);
    setMark(local, 'learner_1', 'c_test1', 10);
    const cloud = structuredClone(base);
    setMark(cloud, 'learner_1', 'c_test1', 18);

    const review = buildConflictReview({
      conflict: conflictFor(local, { baseWorkspaceJson: JSON.stringify(base) }),
      cloudWorkspace: cloud,
    });

    expect(review.baseAvailable).toBe(true);
    expect(review.records).toHaveLength(1);
    const record = review.records[0];
    expect(record.title).toContain('Ada Lovelace');
    expect(record.title).toContain('Test 1');
    expect(record.context.join(' ')).toContain('English Language');
    expect(record.context.join(' ')).toContain('Basic One');
    expect(record.context.join(' ')).toContain('2026/2027');
    const value = record.fields.find((field) => field.key === 'value');
    expect(value).toMatchObject({ base: '5', local: '10', cloud: '18', differs: true });
    expect(value?.localChangedFromBase).toBe(true);
    expect(value?.cloudChangedFromBase).toBe(true);
  });

  it('distinguishes a blank mark from zero', () => {
    const base = makeWorkspace({ learnerNames: ['A'] });
    setMark(base, 'learner_1', 'c_test1', 0);
    const local = structuredClone(base);
    setMark(local, 'learner_1', 'c_test1', null);
    const cloud = structuredClone(base);
    const review = buildConflictReview({
      conflict: conflictFor(local, { baseWorkspaceJson: JSON.stringify(base) }),
      cloudWorkspace: cloud,
    });
    const value = review.records[0].fields.find((field) => field.key === 'value');
    expect(value?.base).toBe('0');
    expect(value?.local).toBe('Blank (no mark entered)');
    expect(value?.cloud).toBe('0');
  });

  it('reports a missing base instead of inventing one', () => {
    const local = makeWorkspace({ learnerNames: ['Grace Hopper'] });
    local.learners[0].fullName = 'Grace M. Hopper';
    const cloud = makeWorkspace({ learnerNames: ['Grace Hopper'] });
    cloud.learners[0].fullName = 'Grace Brewster Hopper';
    const review = buildConflictReview({
      conflict: conflictFor(local, {
        changes: [{ entityType: 'learner', entityId: 'learner_1', action: 'update' }],
      }),
      cloudWorkspace: cloud,
    });
    expect(review.baseAvailable).toBe(false);
    expect(review.explanation).toMatch(/not stored/i);
    const name = review.records[0].fields.find((field) => field.key === 'fullName');
    expect(name?.base).toBeUndefined();
    expect(name?.local).toBe('Grace M. Hopper');
    expect(name?.cloud).toBe('Grace Brewster Hopper');
  });

  it('shows multiple differing learner fields individually', () => {
    const base = makeWorkspace({ learnerNames: ['A'] });
    const local = structuredClone(base);
    local.learners[0].fullName = 'Local Name';
    local.learners[0].gender = 'girl';
    const cloud = structuredClone(base);
    cloud.learners[0].fullName = 'Cloud Name';
    cloud.learners[0].status = 'inactive';
    const review = buildConflictReview({
      conflict: conflictFor(local, {
        baseWorkspaceJson: JSON.stringify(base),
        changes: [{ entityType: 'learner', entityId: 'learner_1', action: 'update' }],
      }),
      cloudWorkspace: cloud,
    });
    const differing = review.records[0].fields.filter((field) => field.differs).map((f) => f.key);
    expect(differing).toEqual(expect.arrayContaining(['fullName', 'gender', 'status']));
  });

  it('compares settings fields by label', () => {
    const base = makeWorkspace({ learnerNames: ['A'] });
    const local = structuredClone(base);
    local.settings.strengthThreshold = 75;
    const cloud = structuredClone(base);
    cloud.settings.strengthThreshold = 65;
    const review = buildConflictReview({
      conflict: conflictFor(local, {
        baseWorkspaceJson: JSON.stringify(base),
        changes: [{ entityType: 'settings', entityId: 'settings', action: 'update' }],
      }),
      cloudWorkspace: cloud,
    });
    expect(review.records[0].title).toBe('School settings');
    const field = review.records[0].fields.find((f) => f.key === 'strengthThreshold');
    expect(field).toMatchObject({
      label: 'Strength threshold',
      base: '70',
      local: '75',
      cloud: '65',
    });
  });

  it('marks a record deleted on the cloud as not present there', () => {
    const base = makeWorkspace({ learnerNames: ['A', 'B'] });
    setMark(base, 'learner_1', 'c_test1', 5);
    const local = structuredClone(base);
    setMark(local, 'learner_1', 'c_test1', 9);
    const cloud = structuredClone(base);
    delete cloud.marks['subject_1::learner_1::c_test1'];
    const review = buildConflictReview({
      conflict: conflictFor(local, { baseWorkspaceJson: JSON.stringify(base) }),
      cloudWorkspace: cloud,
    });
    expect(review.records[0].cloudExists).toBe(false);
    expect(review.records[0].fields.find((f) => f.key === 'value')?.cloud).toBeUndefined();
  });

  it('says the cloud copy is unavailable when it could not be loaded', () => {
    const local = makeWorkspace({ learnerNames: ['A'] });
    const review = buildConflictReview({ conflict: conflictFor(local), cloudWorkspace: null });
    expect(review.hasCloudVersion).toBe(false);
    expect(review.explanation).toMatch(/could not be loaded/i);
  });

  it('describes a subject finalization with subject and class context', () => {
    const base = makeWorkspace({ learnerNames: ['A'] });
    const local = structuredClone(base);
    const finId = 'final_subject_subject_1';
    local.finalizations[finId] = {
      id: finId,
      scope: 'subject',
      subjectId: 'subject_1',
      classId: 'class_1',
      finalizedAt: '2026-12-15T12:37:41.370Z',
      finalizedBy: 'teacher',
    };
    const cloud = structuredClone(base);
    cloud.finalizations[finId] = {
      id: finId,
      scope: 'subject',
      subjectId: 'subject_1',
      classId: 'class_1',
      finalizedAt: '2026-12-14T09:00:00.000Z',
      finalizedBy: 'teacher',
      note: 'Cloud note',
    };
    const review = buildConflictReview({
      conflict: conflictFor(local, {
        changes: [{ entityType: 'finalization', entityId: finId, action: 'create' }],
      }),
      cloudWorkspace: cloud,
    });
    expect(review.records[0].title).toContain('finalization');
    expect(review.records[0].title).toContain('English Language');
    expect(review.records[0].context.join(' ')).toContain('Basic One');
    const at = review.records[0].fields.find((f) => f.key === 'finalizedAt');
    expect(at?.local).toBe('2026-12-15T12:37:41.370Z');
    expect(at?.cloud).toBe('2026-12-14T09:00:00.000Z');
  });

  it('explains an auth-caused cloud load failure without claiming absence', () => {
    const local = makeWorkspace({ learnerNames: ['A'] });
    const review = buildConflictReview({
      conflict: conflictFor(local),
      cloudWorkspace: null,
      cloudUnavailableReason: 'auth-required',
    });
    expect(review.cloudUnavailableReason).toBe('auth-required');
    expect(review.explanation).toMatch(/not signed in/i);
    expect(review.explanation).toMatch(/does not mean/i);
    expect(review.records[0].cloudExists).toBe(false);
  });

  it('fingerprint changes when the local copy changes', () => {
    expect(fingerprintText('{"a":1}')).not.toBe(fingerprintText('{"a":2}'));
    expect(fingerprintText('same')).toBe(fingerprintText('same'));
  });
});
