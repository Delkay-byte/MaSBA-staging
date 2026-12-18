import { describe, expect, it } from 'vitest';
import { makeLearner, makeWorkspace } from '../test/factories';
import {
  cleanAdmissionNumber,
  findAdmissionConflict,
  formatAdmissionNumber,
  localDateKey,
  normalizeAdmissionNumber,
  planGeneratedAdmissionNumbers,
  previewGeneratedAdmissionNumber,
  schoolPrefixFromName,
  validateAdmissionNumberFormat,
} from './admissionNumbers';
import { resolveGeneratedAdmissionNumbers } from '../cloud/admissionReservation';

const DATE = new Date(2026, 11, 17, 10, 0, 0);

function workspaceWithAdmissions() {
  const workspace = makeWorkspace({ learnerNames: [] });
  workspace.learners.push(
    { ...makeLearner('learner_1', 'ALPHA ONE'), admissionNumber: 'KCS-20261217-0001' },
    { ...makeLearner('learner_2', 'BETA TWO'), admissionNumber: 'KCS-20261217-0002' },
  );
  return workspace;
}

describe('admission number formatting and validation', () => {
  it('derives readable school prefixes from the school name', () => {
    expect(schoolPrefixFromName('Kings College School')).toBe('KCS');
    expect(schoolPrefixFromName('Bright Star')).toBe('BS');
    expect(schoolPrefixFromName('Ridge')).toBe('RID');
    expect(schoolPrefixFromName('The School of Hope')).toBe('SH');
    expect(schoolPrefixFromName('   ')).toBeNull();
  });

  it('formats prefix, local date and zero-padded unique sequence', () => {
    expect(localDateKey(DATE)).toBe('20261217');
    expect(formatAdmissionNumber('KCS', '20261217', 1)).toBe('KCS-20261217-0001');
    expect(formatAdmissionNumber('KCS', '20261217', 12345)).toBe('KCS-20261217-12345');
  });

  it('trims whitespace, accepts safe characters and rejects unsafe or empty values', () => {
    expect(cleanAdmissionNumber('  KCS - 001  ')).toBe('KCS - 001');
    expect(normalizeAdmissionNumber(' kcs-001 ')).toBe('KCS-001');
    expect(validateAdmissionNumberFormat('KCS-20261217-0001')).toBeNull();
    expect(validateAdmissionNumberFormat('KCS/2026.1_A')).toBeNull();
    expect(validateAdmissionNumberFormat('')).toMatch(/Enter/);
    expect(validateAdmissionNumberFormat('A')).toMatch(/too short/i);
    expect(validateAdmissionNumberFormat('X'.repeat(41))).toMatch(/too long/i);
    expect(validateAdmissionNumberFormat('KCS;DROP TABLE')).toMatch(/Use letters/i);
    expect(validateAdmissionNumberFormat('-leading')).toMatch(/Use letters/i);
  });
});

describe('admission number generation and uniqueness', () => {
  it('previews the next stable number without changing the workspace', () => {
    const workspace = workspaceWithAdmissions();
    const preview = previewGeneratedAdmissionNumber(workspace, 'Kings College School', {
      date: DATE,
    });
    expect(preview.ok).toBe(true);
    if (preview.ok) expect(preview.admissionNumber).toBe('KCS-20261217-0003');
    expect(workspace.learners).toHaveLength(2);
  });

  it('prompts for school configuration when the school name is missing', () => {
    const preview = previewGeneratedAdmissionNumber(makeWorkspace(), '   ', { date: DATE });
    expect(preview.ok).toBe(false);
    if (!preview.ok) expect(preview.error).toMatch(/school name/i);
  });

  it('plans several non-colliding sequential numbers and skips already used values', () => {
    const workspace = workspaceWithAdmissions();
    workspace.learners.push({
      ...makeLearner('learner_3', 'GAMMA THREE'),
      admissionNumber: 'KCS-20261217-0004',
    });
    const plan = planGeneratedAdmissionNumbers(workspace, 'Kings College School', 3, {
      date: DATE,
    });
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.admissionNumbers).toEqual([
        'KCS-20261217-0005',
        'KCS-20261217-0006',
        'KCS-20261217-0007',
      ]);
      expect(new Set(plan.admissionNumbers).size).toBe(3);
    }
  });

  it('generates collision-resistant provisional numbers for offline devices', () => {
    const workspace = workspaceWithAdmissions();
    const plan = planGeneratedAdmissionNumbers(workspace, 'Kings College School', 3, {
      date: DATE,
      provisional: true,
    });
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.provisional).toBe(true);
      expect(plan.admissionNumbers).toHaveLength(3);
      expect(new Set(plan.admissionNumbers).size).toBe(3);
      for (const value of plan.admissionNumbers) {
        expect(value).toMatch(/^KCS-20261217-P[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/);
        expect(findAdmissionConflict(workspace, value)).toBeUndefined();
      }
    }
  });

  it('detects duplicates case-insensitively and across classes for different learners', () => {
    const workspace = workspaceWithAdmissions();
    expect(findAdmissionConflict(workspace, ' kcs-20261217-0001 ')?.id).toBe('learner_1');
    const otherClass = makeLearner('learner_9', 'OTHER LEARNER', 'class_2');
    workspace.learners.push({ ...otherClass, admissionNumber: 'kcs-20261217-0002' });
    expect(findAdmissionConflict(workspace, 'KCS-20261217-0002')?.id).toBe('learner_2');
    expect(
      findAdmissionConflict(workspace, 'KCS-20261217-0002', {
        excludeLearnerId: 'learner_9',
        masterId: 'learner_9',
        classId: 'class_2',
      })?.id,
    ).toBe('learner_2');
    expect(
      findAdmissionConflict(workspace, 'KCS-20261217-0001', {
        excludeLearnerId: 'learner_1',
        masterId: 'learner_1',
        classId: 'class_1',
      }),
    ).toBeUndefined();
  });

  it('allows the same learner (same masterId) to keep a number across promoted classes', () => {
    const workspace = workspaceWithAdmissions();
    workspace.classes.push({ ...workspace.classes[0]!, id: 'class_2', name: 'Promoted' });
    workspace.learners.push({
      ...makeLearner('learner_1b', 'ALPHA ONE', 'class_2'),
      masterId: 'learner_1',
      admissionNumber: 'KCS-20261217-0001',
    });
    expect(
      findAdmissionConflict(workspace, 'KCS-20261217-0001', {
        excludeLearnerId: 'learner_1',
        masterId: 'learner_1',
        classId: 'class_1',
      }),
    ).toBeUndefined();
    // The same masterId in the same class is still a conflict.
    expect(
      findAdmissionConflict(workspace, 'KCS-20261217-0001', {
        masterId: 'learner_1',
        classId: 'class_2',
      })?.id,
    ).toBe('learner_1b');
  });
});

describe('server-backed admission reservation resolution', () => {
  it('uses the authoritative server reservation when signed in and online', async () => {
    const workspace = workspaceWithAdmissions();
    let called: { prefix: string; dateKey: string; count: number } | null = null;
    const resolved = await resolveGeneratedAdmissionNumbers(
      workspace,
      'Kings College School',
      2,
      {
        signedIn: true,
        online: true,
        reserve: async (prefix, dateKey, count) => {
          called = { prefix, dateKey, count };
          return {
            prefix,
            dateKey,
            admissionNumbers: ['KCS-20261217-0003', 'KCS-20261217-0004'],
          };
        },
      },
      { date: DATE },
    );
    expect(called).toEqual({ prefix: 'KCS', dateKey: '20261217', count: 2 });
    expect(resolved).toEqual({
      ok: true,
      admissionNumbers: ['KCS-20261217-0003', 'KCS-20261217-0004'],
      provisional: false,
    });
  });

  it('falls back to stable provisional numbers when the server is unavailable', async () => {
    const workspace = workspaceWithAdmissions();
    const resolved = await resolveGeneratedAdmissionNumbers(
      workspace,
      'Kings College School',
      1,
      {
        signedIn: true,
        online: true,
        reserve: async () => {
          throw new Error('offline');
        },
      },
      { date: DATE },
    );
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.provisional).toBe(true);
      expect(resolved.admissionNumbers[0]).toMatch(/^KCS-20261217-P/);
    }
  });

  it('rejects server results that duplicate each other or an existing number', async () => {
    const workspace = workspaceWithAdmissions();
    const resolved = await resolveGeneratedAdmissionNumbers(
      workspace,
      'Kings College School',
      2,
      {
        signedIn: true,
        online: true,
        reserve: async () => ({
          prefix: 'KCS',
          dateKey: '20261217',
          admissionNumbers: ['KCS-20261217-0001', 'KCS-20261217-0001'],
        }),
      },
      { date: DATE },
    );
    expect(resolved.ok).toBe(true);
    if (resolved.ok) expect(resolved.provisional).toBe(true);
  });

  it('uses readable local sequential values when not signed in and provisional when signed in offline', async () => {
    const workspace = workspaceWithAdmissions();
    const local = await resolveGeneratedAdmissionNumbers(
      workspace,
      'Kings College School',
      1,
      { signedIn: false, online: false },
      { date: DATE },
    );
    expect(local).toEqual({
      ok: true,
      admissionNumbers: ['KCS-20261217-0003'],
      provisional: false,
    });
    const offline = await resolveGeneratedAdmissionNumbers(
      workspace,
      'Kings College School',
      1,
      { signedIn: true, online: false },
      { date: DATE },
    );
    expect(offline.ok).toBe(true);
    if (offline.ok) expect(offline.provisional).toBe(true);
  });
});
