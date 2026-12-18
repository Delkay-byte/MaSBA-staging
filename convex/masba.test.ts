// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import type { TestConvex } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import { describe, expect, it } from 'vitest';
import schema from './schema';

export const modules = import.meta.glob(['./**/*.ts', '!./**/*.test.ts']);

type Base = TestConvex<typeof schema>;
type IdentityTester = ReturnType<Base['withIdentity']>;

const refs = {
  bootstrap: makeFunctionReference<'mutation'>('users:bootstrap'),
  me: makeFunctionReference<'query'>('users:me'),
  createYear: makeFunctionReference<'mutation'>('academic:createYear'),
  createTerm: makeFunctionReference<'mutation'>('academic:createTerm'),
  createClass: makeFunctionReference<'mutation'>('classes:create'),
  getClass: makeFunctionReference<'query'>('classes:get'),
  listClasses: makeFunctionReference<'query'>('classes:list'),
  addLearner: makeFunctionReference<'mutation'>('learners:create'),
  listLearners: makeFunctionReference<'query'>('learners:listByClass'),
  updateLearner: makeFunctionReference<'mutation'>('learners:update'),
  addSubject: makeFunctionReference<'mutation'>('subjects:create'),
  getScheme: makeFunctionReference<'query'>('subjects:getScheme'),
  updateSubject: makeFunctionReference<'mutation'>('subjects:update'),
  saveMark: makeFunctionReference<'mutation'>('marks:save'),
  saveBulk: makeFunctionReference<'mutation'>('marks:saveBulk'),
  listMarks: makeFunctionReference<'query'>('marks:listBySubject'),
  subjectResults: makeFunctionReference<'query'>('results:subjectResults'),
  overallResults: makeFunctionReference<'query'>('results:overallResults'),
  finalizeOverall: makeFunctionReference<'mutation'>('results:finalizeOverall'),
  finalizeSubject: makeFunctionReference<'mutation'>('results:finalizeSubject'),
  invite: makeFunctionReference<'mutation'>('invitations:invite'),
  accept: makeFunctionReference<'mutation'>('invitations:accept'),
  assignTeacher: makeFunctionReference<'mutation'>('subjects:assignTeacher'),
  genderAnalysis: makeFunctionReference<'query'>('analytics:genderAnalysis'),
  createIntervention: makeFunctionReference<'mutation'>('interventions:create'),
  updateIntervention: makeFunctionReference<'mutation'>('interventions:update'),
  pushWorkspace: makeFunctionReference<'mutation'>('sync:pushWorkspace'),
  pullWorkspace: makeFunctionReference<'query'>('sync:pullWorkspace'),
  classProgress: makeFunctionReference<'query'>('collab:classProgress'),
  applyOperations: makeFunctionReference<'mutation'>('collab:applyOperations'),
};

function identity(subject: string, email: string) {
  return {
    subject,
    issuer: 'https://accounts.google.com',
    tokenIdentifier: `https://accounts.google.com|${subject}`,
    name: subject,
    email,
  };
}

async function newTeacher(t: Base, subject: string) {
  const asTeacher = t.withIdentity(identity(subject, `${subject}@example.com`));
  await asTeacher.mutation(refs.bootstrap, {});
  return asTeacher;
}

async function setupClass(asTeacher: IdentityTester, name = 'Basic One') {
  const yearId = await asTeacher.mutation(refs.createYear, { name: '2026/2027' });
  const termId = await asTeacher.mutation(refs.createTerm, {
    academicYearId: yearId,
    name: 'First Term',
  });
  const classId = await asTeacher.mutation(refs.createClass, {
    termId,
    name,
    level: name,
  });
  return { yearId, termId, classId };
}

async function addSubject(asTeacher: IdentityTester, classId: string, name: string) {
  const subjectId = await asTeacher.mutation(refs.addSubject, { classId, name });
  const scheme = await asTeacher.query(refs.getScheme, { subjectId });
  return { subjectId, scheme: scheme! };
}

async function fillSubject(
  asTeacher: IdentityTester,
  subjectId: string,
  learnerId: string,
  components: { _id: string; max: number }[],
) {
  for (const component of components) {
    await asTeacher.mutation(refs.saveMark, {
      subjectId,
      learnerId,
      componentId: component._id,
      value: component.max,
    });
  }
}

const now = '2026-12-14T12:00:00.000Z';

function workspaceJson(
  options: {
    markValue?: number;
    learnerName?: string;
    includeSubject?: boolean;
    owopEnabled?: boolean;
  } = {},
) {
  const components = [
    { id: 'c1', name: 'Test 1', kind: 'ca', max: 20, order: 1 },
    { id: 'c2', name: 'Group Work', kind: 'ca', max: 10, order: 2 },
    { id: 'c3', name: 'Test 2', kind: 'ca', max: 10, order: 3 },
    { id: 'c4', name: 'Project Work', kind: 'ca', max: 10, order: 4 },
    { id: 'c5', name: 'Terminal Exam', kind: 'exam', max: 100, order: 5 },
  ];
  const marks =
    options.includeSubject === false
      ? {}
      : Object.fromEntries(
          components.map((component) => [
            `subject_1::learner_1::${component.id}`,
            {
              learnerId: 'learner_1',
              subjectId: 'subject_1',
              componentId: component.id,
              value: options.markValue ?? Math.min(component.max, 10),
              updatedAt: now,
            },
          ]),
        );
  return JSON.stringify({
    schemaVersion: 1,
    revision: 0,
    academicYears: [{ id: 'year_1', name: '2026/2027', createdAt: now, updatedAt: now }],
    terms: [
      {
        id: 'term_1',
        academicYearId: 'year_1',
        name: 'First Term',
        sequence: 1,
        createdAt: now,
        updatedAt: now,
      },
    ],
    classes: [
      {
        id: 'class_1',
        termId: 'term_1',
        name: 'Basic One',
        level: 'Basic One',
        ...(options.owopEnabled !== undefined ? { owopEnabled: options.owopEnabled } : {}),
        createdAt: now,
        updatedAt: now,
      },
    ],
    learners: [
      {
        id: 'learner_1',
        classId: 'class_1',
        fullName: options.learnerName ?? 'Synthetic Learner',
        normalizedName: 'SYNTHETIC LEARNER',
        masterId: 'person_1',
        gender: 'unspecified',
        status: 'active',
        createdAt: now,
        updatedAt: now,
      },
    ],
    schemes: [
      {
        id: 'scheme_1',
        name: 'Workbook scheme',
        examScaleMax: 50,
        components,
        createdAt: now,
        updatedAt: now,
      },
    ],
    subjects:
      options.includeSubject === false
        ? []
        : [
            {
              id: 'subject_1',
              classId: 'class_1',
              name: 'English Language',
              code: 'ENG',
              schemeId: 'scheme_1',
              includeInOverall: true,
              assignedToMe: true,
              teacherLabel: '',
              createdAt: now,
              updatedAt: now,
            },
          ],
    marks,
    finalizations: {},
    audits: [],
    interventions: [],
    observations: [],
    riskAcknowledgements: [],
    settings: {
      teacherName: 'Teacher',
      schoolName: 'School',
      passThreshold: null,
      defaultSchemeId: 'scheme_1',
      overallWeighting: 'equal',
      subjectWeights: {},
      strengthThreshold: 70,
      supportThreshold: 40,
      targetThreshold: 60,
      declineThreshold: 5,
      lockTimeoutMinutes: 15,
      activeAcademicYearId: 'year_1',
      activeTermId: 'term_1',
      activeClassId: 'class_1',
    },
    createdAt: now,
    updatedAt: now,
  });
}

const change = [{ entityType: 'workspace', entityId: 'class_1', action: 'create' as const }];

describe('authentication and class isolation', () => {
  it('rejects unauthenticated mutations', async () => {
    const t = convexTest(schema, modules);
    await expect(t.mutation(refs.createYear, { name: '2026' })).rejects.toThrow();
  });

  it('bootstraps one profile and one settings row per user', async () => {
    const t = convexTest(schema, modules);
    const asTeacher = await newTeacher(t, 'teacher-a');
    const me = await asTeacher.query(refs.me, {});
    expect(me?.displayName).toBe('teacher-a');
    const second = await asTeacher.mutation(refs.bootstrap, {});
    expect(second.userId).toBe(me?.userId);
  });

  it('does not expose another user’s class by ID', async () => {
    const t = convexTest(schema, modules);
    const a = await newTeacher(t, 'teacher-a');
    const b = await newTeacher(t, 'teacher-b');
    const { classId } = await setupClass(a);
    await expect(b.query(refs.getClass, { classId })).rejects.toThrow(/not found/i);
    await expect(b.query(refs.listLearners, { classId })).rejects.toThrow(/not found/i);
    expect(await b.query(refs.listClasses, {})).toEqual([]);
  });

  it('requires an accepted invitation and a subject assignment', async () => {
    const t = convexTest(schema, modules);
    const a = await newTeacher(t, 'teacher-a');
    const b = await newTeacher(t, 'teacher-b');
    const { classId } = await setupClass(a);
    const learnerId = await a.mutation(refs.addLearner, { classId, fullName: 'Learner One' });
    const { subjectId, scheme } = await addSubject(a, classId, 'Mathematics');
    const examComponent = scheme.components.find(
      (component: { kind: string; _id: string }) => component.kind === 'exam',
    )!;

    const invitationId = await a.mutation(refs.invite, {
      classId,
      email: 'teacher-b@example.com',
      role: 'subject_teacher',
      permissions: { view: true, enterMarks: true, edit: false, finalize: false },
    });
    const acceptedClassId = await b.mutation(refs.accept, { invitationId });
    expect(acceptedClassId).toBe(classId);

    await expect(
      b.mutation(refs.saveMark, {
        subjectId,
        learnerId,
        componentId: examComponent._id,
        value: 50,
      }),
    ).rejects.toThrow(/not assigned/i);

    await a.mutation(refs.assignTeacher, {
      subjectId,
      teacherUserId: (await b.query(refs.me, {}))!.userId,
      canEnterMarks: true,
      canFinalize: false,
    });
    await b.mutation(refs.saveMark, {
      subjectId,
      learnerId,
      componentId: examComponent._id,
      value: 50,
    });
    const marks = await b.query(refs.listMarks, { subjectId });
    expect(marks.marks).toHaveLength(1);
  });

  it('only lets the invited user accept an invitation', async () => {
    const t = convexTest(schema, modules);
    const a = await newTeacher(t, 'teacher-a');
    const b = await newTeacher(t, 'teacher-b');
    const c = await newTeacher(t, 'teacher-c');
    const { classId } = await setupClass(a);
    const invitationId = await a.mutation(refs.invite, {
      classId,
      email: 'teacher-b@example.com',
      role: 'viewer',
      permissions: { view: true, enterMarks: false, edit: false, finalize: false },
    });
    await expect(c.mutation(refs.accept, { invitationId })).rejects.toThrow(/not found/i);
    await b.mutation(refs.accept, { invitationId });
  });
});

describe('authoritative marks and results', () => {
  it('validates marks, is idempotent and detects stale revisions', async () => {
    const t = convexTest(schema, modules);
    const asTeacher = await newTeacher(t, 'teacher-a');
    const { classId } = await setupClass(asTeacher);
    const learnerId = await asTeacher.mutation(refs.addLearner, {
      classId,
      fullName: 'Learner One',
    });
    const { subjectId, scheme } = await addSubject(asTeacher, classId, 'English');
    const component = scheme.components[0];

    await expect(
      asTeacher.mutation(refs.saveMark, {
        subjectId,
        learnerId,
        componentId: component._id,
        value: component.max + 1,
      }),
    ).rejects.toThrow(/maximum/i);

    const first = await asTeacher.mutation(refs.saveMark, {
      subjectId,
      learnerId,
      componentId: component._id,
      value: 10,
    });
    expect(first.changed).toBe(1);
    const same = await asTeacher.mutation(refs.saveMark, {
      subjectId,
      learnerId,
      componentId: component._id,
      value: 10,
    });
    expect(same.changed).toBe(0);
    await asTeacher.mutation(refs.saveMark, {
      subjectId,
      learnerId,
      componentId: component._id,
      value: 11,
    });
    await expect(
      asTeacher.mutation(refs.saveMark, {
        subjectId,
        learnerId,
        componentId: component._id,
        value: 12,
        baseRevision: 1,
      }),
    ).rejects.toThrow(/changed on another device/i);
  });

  it('never creates an overall position from one subject', async () => {
    const t = convexTest(schema, modules);
    const asTeacher = await newTeacher(t, 'teacher-a');
    const { classId } = await setupClass(asTeacher);
    const learnerId = await asTeacher.mutation(refs.addLearner, {
      classId,
      fullName: 'Learner One',
    });
    const { subjectId, scheme } = await addSubject(asTeacher, classId, 'English');
    await fillSubject(asTeacher, subjectId, learnerId, scheme.components);
    const overall = await asTeacher.query(refs.overallResults, { classId });
    expect(overall.blockingReason).toBe('fewer-than-two-subjects');
    expect(overall.finalReady).toBe(false);
    expect(overall.rows[0].provisionalPosition).toBeNull();
    await expect(asTeacher.mutation(refs.finalizeOverall, { classId })).rejects.toThrow(
      /at least two/i,
    );

    const second = await addSubject(asTeacher, classId, 'Mathematics');
    await fillSubject(asTeacher, second.subjectId, learnerId, second.scheme.components);
    const complete = await asTeacher.query(refs.overallResults, { classId });
    expect(complete.finalReady).toBe(true);
    expect(complete.rows[0].finalPosition).toBe(1);
    await asTeacher.mutation(refs.finalizeOverall, { classId });
  });

  it('computes subject positions and blocks incomplete finalization', async () => {
    const t = convexTest(schema, modules);
    const asTeacher = await newTeacher(t, 'teacher-a');
    const { classId } = await setupClass(asTeacher);
    const first = await asTeacher.mutation(refs.addLearner, { classId, fullName: 'Alpha' });
    const second = await asTeacher.mutation(refs.addLearner, { classId, fullName: 'Beta' });
    const { subjectId, scheme } = await addSubject(asTeacher, classId, 'English');
    await fillSubject(asTeacher, subjectId, first, scheme.components);
    await expect(asTeacher.mutation(refs.finalizeSubject, { subjectId })).rejects.toThrow(
      /incomplete/i,
    );
    await fillSubject(asTeacher, subjectId, second, scheme.components);
    const results = await asTeacher.query(refs.subjectResults, { subjectId });
    expect(results.map((row: { finalPosition: number | null }) => row.finalPosition)).toEqual([
      1, 1,
    ]);
    await asTeacher.mutation(refs.finalizeSubject, { subjectId });
  });

  it('records gender only when supplied and excludes unspecified from group comparison', async () => {
    const t = convexTest(schema, modules);
    const asTeacher = await newTeacher(t, 'teacher-a');
    const { classId } = await setupClass(asTeacher);
    const boy = await asTeacher.mutation(refs.addLearner, {
      classId,
      fullName: 'Boy Learner',
      gender: 'boy',
    });
    const girl = await asTeacher.mutation(refs.addLearner, {
      classId,
      fullName: 'Girl Learner',
      gender: 'girl',
    });
    const unspecified = await asTeacher.mutation(refs.addLearner, {
      classId,
      fullName: 'Unspecified Learner',
    });
    const a = await addSubject(asTeacher, classId, 'English');
    const b = await addSubject(asTeacher, classId, 'Mathematics');
    for (const learnerId of [boy, girl, unspecified]) {
      await fillSubject(asTeacher, a.subjectId, learnerId, a.scheme.components);
      await fillSubject(asTeacher, b.subjectId, learnerId, b.scheme.components);
    }
    const analysis = await asTeacher.query(refs.genderAnalysis, { classId });
    expect(analysis.boys.count).toBe(1);
    expect(analysis.girls.count).toBe(1);
    expect(analysis.unspecified.count).toBe(1);
    expect(analysis.boys.average).toBeCloseTo(100, 6);
    expect(analysis.girls.average).toBeCloseTo(100, 6);
  });
});

describe('offline sync contract', () => {
  it('applies once, survives replay and rejects a stale base revision', async () => {
    const t = convexTest(schema, modules);
    const asTeacher = await newTeacher(t, 'teacher-a');
    const first = await asTeacher.mutation(refs.pushWorkspace, {
      clientId: 'device-1',
      operationId: 'op-1',
      baseRevision: 0,
      workspaceJson: workspaceJson(),
      changes: change,
    });
    expect(first.duplicate).toBe(false);
    expect(first.serverRevision).toBe(1);

    const replay = await asTeacher.mutation(refs.pushWorkspace, {
      clientId: 'device-1',
      operationId: 'op-1',
      baseRevision: 0,
      workspaceJson: workspaceJson({ markValue: 20 }),
      changes: change,
    });
    expect(replay.duplicate).toBe(true);
    expect(replay.serverRevision).toBe(1);

    await expect(
      asTeacher.mutation(refs.pushWorkspace, {
        clientId: 'device-1',
        operationId: 'op-stale',
        baseRevision: 0,
        workspaceJson: workspaceJson(),
        changes: change,
      }),
    ).rejects.toThrow(/revision/i);

    const second = await asTeacher.mutation(refs.pushWorkspace, {
      clientId: 'device-1',
      operationId: 'op-2',
      baseRevision: 1,
      workspaceJson: workspaceJson({ markValue: 8, learnerName: 'Renamed Learner' }),
      changes: [{ entityType: 'learner', entityId: 'learner_1', action: 'update' }],
    });
    expect(second.serverRevision).toBe(2);

    const pulled = await asTeacher.query(refs.pullWorkspace, { clientId: 'device-1' });
    expect(pulled.revision).toBe(2);
    expect(pulled.classes[0].id).toBe('class_1');
    expect(pulled.learners[0].fullName).toBe('Renamed Learner');
    expect(Object.keys(pulled.marks)).toHaveLength(5);
  });

  it('preserves the Nursery/KG OWOP opt-in through workspace push and pull', async () => {
    const t = convexTest(schema, modules);
    const asTeacher = await newTeacher(t, 'owop-teacher');
    await asTeacher.mutation(refs.pushWorkspace, {
      clientId: 'device-owop',
      operationId: 'op-owop-1',
      baseRevision: 0,
      workspaceJson: workspaceJson({ owopEnabled: true }),
      changes: [{ entityType: 'class', entityId: 'class_1', action: 'update' }],
    });
    const pulled = await asTeacher.query(refs.pullWorkspace, { clientId: 'device-owop' });
    expect(pulled.classes[0].owopEnabled).toBe(true);
    await asTeacher.mutation(refs.pushWorkspace, {
      clientId: 'device-owop',
      operationId: 'op-owop-2',
      baseRevision: 1,
      workspaceJson: workspaceJson({ owopEnabled: false }),
      changes: [{ entityType: 'class', entityId: 'class_1', action: 'update' }],
    });
    const after = await asTeacher.query(refs.pullWorkspace, { clientId: 'device-owop' });
    expect(after.classes[0].owopEnabled).toBe(false);
  });

  it('does not let an owner snapshot erase another teacher’s subject or marks', async () => {
    const t = convexTest(schema, modules);
    const owner = await newTeacher(t, 'owner');
    await owner.mutation(refs.pushWorkspace, {
      clientId: 'device-owner',
      operationId: 'op-owner-1',
      baseRevision: 0,
      workspaceJson: workspaceJson(),
      changes: change,
    });
    const other = await newTeacher(t, 'english-teacher');
    const classId = (await owner.query(refs.listClasses, {}))[0]!.classId as string;
    const invitationId = await owner.mutation(refs.invite, {
      classId,
      email: 'english-teacher@example.com',
      role: 'subject_teacher',
      permissions: { view: true, enterMarks: true, edit: false, finalize: false },
    });
    await other.mutation(refs.accept, { invitationId });
    const progress = await owner.query(refs.classProgress, { classId });
    const subjectId = progress.subjects[0]!.subjectId as string;
    const otherUserId = (await other.query(refs.me, {}))!.userId as string;
    await owner.mutation(refs.assignTeacher, {
      subjectId,
      teacherUserId: otherUserId,
      canEnterMarks: true,
      canFinalize: false,
    });

    await owner.mutation(refs.pushWorkspace, {
      clientId: 'device-owner',
      operationId: 'op-owner-2',
      baseRevision: 1,
      workspaceJson: workspaceJson({ includeSubject: false }),
      changes: change,
    });

    const pulled = await owner.query(refs.pullWorkspace, { clientId: 'device-owner' });
    expect(pulled.subjects).toHaveLength(1);
    expect(pulled.subjects[0]!.id).toBe('subject_1');
    expect(Object.keys(pulled.marks)).toHaveLength(5);
  });

  it('rejects malformed or out-of-range workspace payloads', async () => {
    const t = convexTest(schema, modules);
    const asTeacher = await newTeacher(t, 'teacher-a');
    await expect(
      asTeacher.mutation(refs.pushWorkspace, {
        clientId: 'device-1',
        operationId: 'op-bad-json',
        baseRevision: 0,
        workspaceJson: '{not json',
        changes: change,
      }),
    ).rejects.toThrow(/invalid workspace/i);
    await expect(
      asTeacher.mutation(refs.pushWorkspace, {
        clientId: 'device-1',
        operationId: 'op-bad-mark',
        baseRevision: 0,
        workspaceJson: workspaceJson({ markValue: 999 }),
        changes: change,
      }),
    ).rejects.toThrow(/outside/i);
  });
});

describe('intervention evidence', () => {
  it('refuses to mark an intervention improved without later evidence', async () => {
    const t = convexTest(schema, modules);
    const asTeacher = await newTeacher(t, 'teacher-a');
    const { classId } = await setupClass(asTeacher);
    const learnerId = await asTeacher.mutation(refs.addLearner, {
      classId,
      fullName: 'Learner One',
    });
    const interventionId = await asTeacher.mutation(refs.createIntervention, {
      classId,
      learnerId,
      topic: 'Fractions',
      observedDifficulty: 'Cannot compare unlike denominators',
      suggestedIntervention: 'Concrete fraction strips',
      actionTaken: 'Small-group session',
      startedAt: '2026-12-01',
      followUpAt: '2026-12-10',
      teacherNotes: '',
    });
    await expect(
      asTeacher.mutation(refs.updateIntervention, {
        interventionId,
        improvementStatus: 'improved',
      }),
    ).rejects.toThrow(/evidence/i);
    await asTeacher.mutation(refs.updateIntervention, {
      interventionId,
      improvementStatus: 'improved',
      subsequentPerformance: 72,
      evidence: 'Follow-up test improved from 40% to 72%.',
    });
  });
});

describe('subject creation authority', () => {
  it('allows the Class Teacher but rejects duplicate names and invalid scales', async () => {
    const t = convexTest(schema, modules);
    const teacher = await newTeacher(t, 'subject-owner');
    const { classId } = await setupClass(teacher, 'Subject Class');
    await teacher.mutation(refs.addSubject, { classId, name: 'Mathematics' });
    await expect(
      teacher.mutation(refs.addSubject, { classId, name: ' mathematics ' }),
    ).rejects.toThrow(/already exists/i);
    await expect(
      teacher.mutation(refs.addSubject, { classId, name: 'English', examScaleMax: 0 }),
    ).rejects.toThrow(/greater than zero/i);
  });

  it('denies subject creation to a subject teacher even with edit permission', async () => {
    const t = convexTest(schema, modules);
    const owner = await newTeacher(t, 'subject-owner-2');
    const helper = await newTeacher(t, 'subject-helper');
    const { classId } = await setupClass(owner, 'Shared Subject Class');
    const invitationId = await owner.mutation(refs.invite, {
      classId,
      email: 'subject-helper@example.com',
      role: 'subject_teacher',
      permissions: { view: true, enterMarks: true, edit: true, finalize: false },
    });
    await helper.mutation(refs.accept, { invitationId });
    await expect(
      helper.mutation(refs.addSubject, { classId, name: 'Illegal Subject' }),
    ).rejects.toThrow(/only the Class Teacher/i);
  });
});

describe('stale whole-workspace snapshots', () => {
  it('rejects a Class Teacher snapshot that started before a newer collaboration change', async () => {
    const t = convexTest(schema, modules);
    const owner = await newTeacher(t, 'owner');
    await owner.mutation(refs.pushWorkspace, {
      clientId: 'device-owner',
      operationId: 'op-owner-1',
      baseRevision: 0,
      workspaceJson: workspaceJson(),
      changes: change,
    });
    const other = await newTeacher(t, 'english-teacher');
    const classId = (await owner.query(refs.listClasses, {}))[0]!.classId as string;
    const invitationId = await owner.mutation(refs.invite, {
      classId,
      email: 'english-teacher@example.com',
      role: 'subject_teacher',
      permissions: { view: true, enterMarks: true, edit: false, finalize: false },
    });
    await other.mutation(refs.accept, { invitationId });
    const progress = await owner.query(refs.classProgress, { classId });
    const subjectId = progress.subjects[0]!.subjectId as string;
    const otherUserId = (await other.query(refs.me, {}))!.userId as string;
    await owner.mutation(refs.assignTeacher, {
      subjectId,
      teacherUserId: otherUserId,
      canEnterMarks: true,
      canFinalize: false,
    });
    const results = await other.mutation(refs.applyOperations, {
      operations: [
        {
          entityType: 'mark',
          operationId: 'mark-op-1',
          classId,
          entityId: 'subject_1::learner_1::c1',
          action: 'upsert',
          subjectClientId: 'subject_1',
          learnerClientId: 'learner_1',
          componentClientId: 'c1',
          value: 15,
          baseValue: 10,
        },
      ],
    });
    expect(results[0].status).toBe('applied');
    await expect(
      owner.mutation(refs.pushWorkspace, {
        clientId: 'device-owner',
        operationId: 'op-owner-stale',
        baseRevision: 1,
        workspaceJson: workspaceJson({ markValue: 12 }),
        changes: change,
      }),
    ).rejects.toThrow(/cloud copy is at revision/i);
    const pulled = await owner.query(refs.pullWorkspace, { clientId: 'device-owner' });
    const c1 = pulled.marks['subject_1::learner_1::c1'];
    expect(c1?.value).toBe(15);
  });
});
