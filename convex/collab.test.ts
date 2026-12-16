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
  addLearner: makeFunctionReference<'mutation'>('learners:create'),
  addSubject: makeFunctionReference<'mutation'>('subjects:create'),
  getScheme: makeFunctionReference<'query'>('subjects:getScheme'),
  listMarks: makeFunctionReference<'query'>('marks:listBySubject'),
  invite: makeFunctionReference<'mutation'>('invitations:invite'),
  accept: makeFunctionReference<'mutation'>('invitations:accept'),
  assignTeacher: makeFunctionReference<'mutation'>('subjects:assignTeacher'),
  applyOperations: makeFunctionReference<'mutation'>('collab:applyOperations'),
  classesForMe: makeFunctionReference<'query'>('collab:classesForMe'),
  classProgress: makeFunctionReference<'query'>('collab:classProgress'),
  revokeMembership: makeFunctionReference<'mutation'>('collab:revokeMembership'),
  sendMessage: makeFunctionReference<'mutation'>('messages:send'),
  listMessages: makeFunctionReference<'query'>('messages:list'),
  notifications: makeFunctionReference<'query'>('notifications:listMine'),
  listMembers: makeFunctionReference<'query'>('invitations:listMembers'),
  listSubjects: makeFunctionReference<'query'>('subjects:listByClass'),
  updateSubject: makeFunctionReference<'mutation'>('subjects:update'),
  initiateHandover: makeFunctionReference<'mutation'>('handovers:initiate'),
  acceptHandover: makeFunctionReference<'mutation'>('handovers:accept'),
  cancelHandover: makeFunctionReference<'mutation'>('handovers:cancel'),
  listHandovers: makeFunctionReference<'query'>('handovers:listForClass'),
  finalizeSubject: makeFunctionReference<'mutation'>('results:finalizeSubject'),
  reopen: makeFunctionReference<'mutation'>('results:reopen'),
};

function identity(subject: string) {
  return {
    subject,
    issuer: 'https://accounts.google.com',
    tokenIdentifier: `https://accounts.google.com|${subject}`,
    name: subject,
    email: `${subject}@example.com`,
  };
}

async function teacher(t: Base, subject: string) {
  const asTeacher = t.withIdentity(identity(subject));
  await asTeacher.mutation(refs.bootstrap, {});
  return asTeacher;
}

async function setup(t: Base) {
  const owner = await teacher(t, 'owner');
  const yearId = await owner.mutation(refs.createYear, { name: '2026/2027' });
  const termId = await owner.mutation(refs.createTerm, { academicYearId: yearId, name: 'Term 1' });
  const classId = await owner.mutation(refs.createClass, {
    termId,
    name: 'Synthetic Class',
    level: 'Synthetic Class',
  });
  const learnerId = await owner.mutation(refs.addLearner, {
    classId,
    fullName: 'Synthetic Learner',
  });
  const first = await addSubject(owner, classId, 'Mathematics');
  const second = await addSubject(owner, classId, 'Literacy');
  const secondTester = await teacher(t, 'subject-teacher');
  const asSecond = await addSubject(owner, classId, 'Science');
  const secondUserId = (await secondTester.query(refs.me, {}))!.userId;
  const invitationId = await owner.mutation(refs.invite, {
    classId,
    email: 'subject-teacher@example.com',
    role: 'subject_teacher',
    permissions: { view: true, enterMarks: true, edit: false, finalize: true },
  });
  await secondTester.mutation(refs.accept, { invitationId });
  const secondSubjectId = (await owner.query(refs.listMarks, { subjectId: asSecond.subjectId }))
    .subject._id as string;
  await owner.mutation(refs.assignTeacher, {
    subjectId: secondSubjectId,
    teacherUserId: secondUserId,
    canEnterMarks: true,
    canFinalize: true,
  });
  return { owner, classId, learnerId, first, second, secondTester, secondSubject: asSecond };
}

async function addSubject(asTeacher: IdentityTester, classId: string, name: string) {
  const subjectId = await asTeacher.mutation(refs.addSubject, { classId, name });
  const scheme = (await asTeacher.query(refs.getScheme, { subjectId }))!;
  return { subjectId: subjectId as string, scheme };
}

interface MarkOperation {
  operationId: string;
  classId: string;
  entityType: 'mark';
  entityId: string;
  action: 'upsert';
  subjectClientId: string;
  learnerClientId: string;
  componentClientId: string;
  value: number | null;
  baseValue: number | null;
}

async function markOp(
  asTeacher: IdentityTester,
  classId: string,
  subjectId: string,
  learnerId: string,
  componentIndex: number,
  value: number | null,
  baseValue: number | null,
  operationId: string,
): Promise<MarkOperation> {
  const rows = await asTeacher.query(refs.listMarks, { subjectId });
  return {
    operationId,
    classId,
    entityType: 'mark',
    entityId: `${subjectId}:${learnerId}:${componentIndex}`,
    action: 'upsert',
    subjectClientId: rows.subject.clientId as string,
    learnerClientId: rows.learners[0]!.clientId as string,
    componentClientId: rows.components[componentIndex]!.clientId as string,
    value,
    baseValue,
  };
}

describe('incremental collaboration', () => {
  it('lets two teachers edit different subjects without overwriting each other', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, learnerId, first, secondTester, secondSubject } = await setup(t);
    const firstOp = await markOp(
      owner,
      classId,
      first.subjectId,
      learnerId,
      0,
      12,
      null,
      'op-first',
    );
    const secondOp = await markOp(
      secondTester,
      classId,
      secondSubject.subjectId,
      learnerId,
      0,
      17,
      null,
      'op-second',
    );
    const firstResult = await owner.mutation(refs.applyOperations, { operations: [firstOp] });
    const secondResult = await secondTester.mutation(refs.applyOperations, {
      operations: [secondOp],
    });
    expect(firstResult[0].status).toBe('applied');
    expect(secondResult[0].status).toBe('applied');
    const firstMarks = (await owner.query(refs.listMarks, { subjectId: first.subjectId })).marks;
    const secondMarks = (await owner.query(refs.listMarks, { subjectId: secondSubject.subjectId }))
      .marks;
    expect(firstMarks.find((mark: { value: number | null }) => mark.value === 12)).toBeDefined();
    expect(secondMarks.find((mark: { value: number | null }) => mark.value === 17)).toBeDefined();
    expect(secondMarks.some((mark: { value: number | null }) => mark.value === 12)).toBe(false);
  });

  it('detects conflicting edits to the same mark and keeps the server value', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, learnerId, first } = await setup(t);
    const initial = await markOp(owner, classId, first.subjectId, learnerId, 0, 9, null, 'op-init');
    await owner.mutation(refs.applyOperations, { operations: [initial] });
    const staleA = await markOp(owner, classId, first.subjectId, learnerId, 0, 11, 9, 'op-stale-a');
    const staleB = await markOp(owner, classId, first.subjectId, learnerId, 0, 13, 9, 'op-stale-b');
    const results = await owner.mutation(refs.applyOperations, {
      operations: [staleA, staleB],
    });
    expect(results.map((result: { status: string }) => result.status)).toEqual([
      'applied',
      'conflict',
    ]);
    expect(results[1].currentValue).toBe(11);
    const marks = (await owner.query(refs.listMarks, { subjectId: first.subjectId })).marks;
    expect(marks.filter((mark: { value: number | null }) => mark.value === 13)).toHaveLength(0);
  });

  it('is idempotent for replayed operation IDs', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, learnerId, first } = await setup(t);
    const op = await markOp(owner, classId, first.subjectId, learnerId, 0, 8, null, 'op-replay');
    await owner.mutation(refs.applyOperations, { operations: [op] });
    const replay = await owner.mutation(refs.applyOperations, { operations: [op] });
    expect(replay[0].status).toBe('duplicate');
    expect(replay[0].changed).toBe(false);
  });

  it('treats an already-achieved value with a stale base as an applied no-op', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, learnerId, first } = await setup(t);
    const initial = await markOp(
      owner,
      classId,
      first.subjectId,
      learnerId,
      0,
      9,
      null,
      'op-sv-init',
    );
    await owner.mutation(refs.applyOperations, { operations: [initial] });
    // Same value reaching the server twice (e.g. snapshot then collab replay):
    // base is stale, but the desired value already exists, so no conflict.
    const replayValue = await markOp(
      owner,
      classId,
      first.subjectId,
      learnerId,
      0,
      9,
      4,
      'op-sv-replay',
    );
    const result = await owner.mutation(refs.applyOperations, { operations: [replayValue] });
    expect(result[0].status).toBe('applied');
    expect(result[0].changed).toBe(false);
  });

  it('allows a same-value no-op after finalization but rejects a real change', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, learnerId, first } = await setup(t);
    const scheme = first.scheme as { components: unknown[] };
    const ops = [];
    for (let index = 0; index < scheme.components.length; index += 1) {
      ops.push(
        await markOp(
          owner,
          classId,
          first.subjectId,
          learnerId,
          index,
          10,
          null,
          `op-fin-${index}`,
        ),
      );
    }
    await owner.mutation(refs.applyOperations, { operations: ops });
    await owner.mutation(refs.finalizeSubject, { subjectId: first.subjectId });
    const same = await markOp(
      owner,
      classId,
      first.subjectId,
      learnerId,
      0,
      10,
      null,
      'op-fin-same',
    );
    const sameResult = await owner.mutation(refs.applyOperations, { operations: [same] });
    expect(sameResult[0].status).toBe('applied');
    expect(sameResult[0].changed).toBe(false);
    const changed = await markOp(
      owner,
      classId,
      first.subjectId,
      learnerId,
      0,
      12,
      10,
      'op-fin-changed',
    );
    const changedResult = await owner.mutation(refs.applyOperations, { operations: [changed] });
    expect(changedResult[0].status).toBe('rejected');
    expect(changedResult[0].message).toMatch(/finalized/i);
  });

  it('resolves the workspace client class ID the way real clients send it', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, learnerId, first } = await setup(t);
    // Real clients never know Convex document IDs: operations carry the
    // workspace (client) class ID. The server must resolve and authorise it.
    const shared = (await owner.query(refs.classesForMe, {})) as { clientId: string }[];
    const clientClassId = shared.find((row) => row.clientId)?.clientId;
    expect(clientClassId).toBeDefined();
    expect(clientClassId).not.toBe(classId);
    const op = await markOp(
      owner,
      classId,
      first.subjectId,
      learnerId,
      0,
      12,
      null,
      'op-client-class',
    );
    const result = await owner.mutation(refs.applyOperations, {
      operations: [{ ...op, classId: clientClassId! }],
    });
    expect(result[0].status).toBe('applied');
    const marks = (await owner.query(refs.listMarks, { subjectId: first.subjectId })).marks;
    expect(marks.some((mark: { value: number | null }) => mark.value === 12)).toBe(true);
  });

  it('rejects one inaccessible-class operation without failing its batch mates', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, learnerId, first } = await setup(t);
    const good = await markOp(
      owner,
      classId,
      first.subjectId,
      learnerId,
      0,
      12,
      null,
      'op-batch-good',
    );
    const bad = await markOp(
      owner,
      classId,
      first.subjectId,
      learnerId,
      1,
      7,
      null,
      'op-batch-bad',
    );
    const result = await owner.mutation(refs.applyOperations, {
      operations: [{ ...bad, classId: 'class_does_not_exist' }, good],
    });
    expect(result.map((row: { status: string }) => row.status)).toEqual(['rejected', 'applied']);
  });

  it('protects a finalized subject and reopens only with authority and an audit note', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, learnerId, first, secondTester } = await setup(t);
    const scheme = first.scheme as { components: unknown[] };
    const marks = [];
    for (let index = 0; index < scheme.components.length; index += 1) {
      marks.push(
        await markOp(
          owner,
          classId,
          first.subjectId,
          learnerId,
          index,
          10,
          null,
          `op-fin2-${index}`,
        ),
      );
    }
    await owner.mutation(refs.applyOperations, { operations: marks });
    await owner.mutation(refs.finalizeSubject, { subjectId: first.subjectId });
    const finalizations = await t.run(async (ctx) =>
      (await ctx.db.query('finalizations').collect()).filter(
        (row) => String(row.subjectId) === first.subjectId && !row.reopenedAt,
      ),
    );
    expect(finalizations).toHaveLength(1);
    const changed = await markOp(
      owner,
      classId,
      first.subjectId,
      learnerId,
      0,
      12,
      10,
      'op-fin2-change',
    );
    const blocked = await owner.mutation(refs.applyOperations, { operations: [changed] });
    expect(blocked[0].status).toBe('rejected');
    expect(String(blocked[0].message)).toMatch(/finalized/i);

    const outsider = await teacher(t, 'unauthorised-reopen');
    await expect(
      outsider.mutation(refs.reopen, {
        finalizationId: finalizations[0]._id,
        note: 'Synthetic reopen attempt',
      }),
    ).rejects.toThrow();
    await expect(
      owner.mutation(refs.reopen, {
        finalizationId: finalizations[0]._id,
        note: '   ',
      }),
    ).rejects.toThrow(/reason/i);
    await expect(
      owner.mutation(refs.reopen, {
        finalizationId: finalizations[0]._id,
        note: 'Synthetic reopen with authority',
      }),
    ).resolves.toBeDefined();
    const audit = await t.run(async (ctx) =>
      (await ctx.db.query('auditRecords').collect()).filter(
        (row) => row.action === 'results.reopen',
      ),
    );
    expect(audit).toHaveLength(1);
    // A Subject Teacher may reopen a subject finalization only when granted
    // finalize authority; the Class Teacher always can.
    void secondTester;
  });

  it('rejects writes after assignment revocation, including old pending operations', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, learnerId, secondTester, secondSubject } = await setup(t);
    const pending = await markOp(
      secondTester,
      classId,
      secondSubject.subjectId,
      learnerId,
      0,
      15,
      null,
      'op-pending-revoked',
    );
    const me = await secondTester.query(refs.me, {});
    await owner.mutation(refs.revokeMembership, {
      classId,
      userId: me!.userId as string,
    });
    const result = await secondTester.mutation(refs.applyOperations, {
      operations: [pending],
    });
    expect(result[0].status).toBe('rejected');
    expect(result[0].message).toMatch(/not accessible|not assigned|Permission/i);
  });

  it('requires authentication for collaboration operations', async () => {
    const t = convexTest(schema, modules);
    const { classId } = await setup(t);
    await expect(
      t.mutation(refs.applyOperations, {
        operations: [
          {
            operationId: 'op-anon',
            classId,
            entityType: 'mark' as const,
            entityId: 'mark-anon',
            action: 'upsert' as const,
            subjectClientId: 'subject',
            learnerClientId: 'learner',
            componentClientId: 'component',
            value: 1,
            baseValue: null,
          },
        ],
      }),
    ).rejects.toThrow(/Sign in|Unauthenticated/i);
  });

  it('exposes shared classes and a class-teacher progress view', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, secondTester, secondSubject } = await setup(t);
    const classes = await secondTester.query(refs.classesForMe, {});
    expect(classes.some((row: { classId: string }) => row.classId === classId)).toBe(true);
    const progress = await owner.query(refs.classProgress, { classId });
    expect(
      progress.subjects.some(
        (row: { subjectId: string }) => row.subjectId === secondSubject.subjectId,
      ),
    ).toBe(true);
    const subject = progress.subjects.find(
      (row: { subjectId: string }) => row.subjectId === secondSubject.subjectId,
    )!;
    expect(subject.state).toBe('draft');
    expect(subject.teachers.some((row: { name: string }) => row.name === 'subject-teacher')).toBe(
      true,
    );
  });

  it('retains parallel writes to different marks and detects a same-mark race', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, first } = await setup(t);
    const rows = await owner.query(refs.listMarks, { subjectId: first.subjectId });
    const subjectClientId = rows.subject.clientId as string;
    const learnerClientId = rows.learners[0]!.clientId as string;
    const components = rows.components as Array<{ clientId: string; max: number }>;
    const parallel = await Promise.all(
      components.map((component, index) =>
        owner.mutation(refs.applyOperations, {
          operations: [
            {
              operationId: `op-parallel-${index}`,
              classId,
              entityType: 'mark' as const,
              entityId: `parallel-${index}`,
              action: 'upsert' as const,
              subjectClientId,
              learnerClientId,
              componentClientId: component.clientId,
              value: Math.min(component.max, index + 1),
              baseValue: null,
            },
          ],
        }),
      ),
    );
    expect(parallel.every((result) => result[0].status === 'applied')).toBe(true);
    const afterParallel = (await owner.query(refs.listMarks, { subjectId: first.subjectId })).marks;
    expect(afterParallel).toHaveLength(components.length);

    const base =
      afterParallel.find(
        (mark: { componentId: string }) => mark.componentId === components[0]!.clientId,
      )?.value ?? null;
    const [firstWrite, secondWrite] = await Promise.all([
      owner.mutation(refs.applyOperations, {
        operations: [
          {
            operationId: 'op-race-a',
            classId,
            entityType: 'mark' as const,
            entityId: 'race',
            action: 'upsert' as const,
            subjectClientId,
            learnerClientId,
            componentClientId: components[0]!.clientId,
            value: 7,
            baseValue: base,
          },
        ],
      }),
      owner.mutation(refs.applyOperations, {
        operations: [
          {
            operationId: 'op-race-b',
            classId,
            entityType: 'mark' as const,
            entityId: 'race',
            action: 'upsert' as const,
            subjectClientId,
            learnerClientId,
            componentClientId: components[0]!.clientId,
            value: 9,
            baseValue: base,
          },
        ],
      }),
    ]);
    const raceStatuses = [firstWrite[0].status, secondWrite[0].status].sort();
    // Never two silent successes: a stale base must be reported.
    expect(raceStatuses).not.toEqual(['applied', 'applied']);
    expect(raceStatuses).toContain('conflict');
    const raced = (await owner.query(refs.listMarks, { subjectId: first.subjectId })).marks.find(
      (mark: { componentId: string }) => mark.componentId === components[0]!.clientId,
    );
    // The stored value is the base or one of the acknowledged writes, never a lost update.
    expect([base, 7, 9]).toContain(raced?.value ?? null);
  });

  it('shares class chat only with members', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, secondTester } = await setup(t);
    await owner.mutation(refs.sendMessage, { classId, body: 'Synthetic class note' });
    const seenBySecond = await secondTester.query(refs.listMessages, { classId });
    expect(seenBySecond).toHaveLength(1);
    expect(seenBySecond[0]!.body).toBe('Synthetic class note');
    expect(seenBySecond[0]!.mine).toBe(false);
    const seenByOwner = await owner.query(refs.listMessages, { classId });
    expect(seenByOwner[0]!.mine).toBe(true);

    const outsider = await teacher(t, 'outsider');
    await expect(outsider.query(refs.listMessages, { classId })).rejects.toThrow(/not accessible/i);
    await expect(
      outsider.mutation(refs.sendMessage, { classId, body: 'Should not be written' }),
    ).rejects.toThrow(/not accessible/i);
    await expect(owner.mutation(refs.sendMessage, { classId, body: '   ' })).rejects.toThrow(
      /message/i,
    );
  });

  it('lists pending invitations as notifications for the invited teacher only', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId } = await setup(t);
    const invited = await teacher(t, 'invited-only');
    await owner.mutation(refs.invite, {
      classId,
      email: 'invited-only@example.com',
      role: 'viewer',
      permissions: { view: true, enterMarks: false, edit: false, finalize: false },
    });
    const notices = await invited.query(refs.notifications, {});
    const invitation = notices.find((notice: { kind: string }) => notice.kind === 'invitation');
    expect(invitation).toBeTruthy();
    expect(invitation.title).toContain('Synthetic Class');

    const outsider = await teacher(t, 'no-invite');
    const outsiderNotices = await outsider.query(refs.notifications, {});
    expect(outsiderNotices).toHaveLength(0);
  });

  it('notifies every other class member when a message is sent, but not the sender', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, secondTester } = await setup(t);
    await owner.mutation(refs.sendMessage, { classId, body: 'Synthetic class note' });
    await secondTester.mutation(refs.sendMessage, { classId, body: 'Second note' });

    const ownerNotices = await owner.query(refs.notifications, {});
    const ownerMessages = ownerNotices.filter(
      (notice: { kind: string }) => notice.kind === 'message',
    );
    // The owner sees the teacher's message, not their own.
    expect(ownerMessages).toHaveLength(1);
    expect(ownerMessages[0].title).toBe('New message in Synthetic Class');
    expect(ownerMessages[0].detail).toContain('subject-teacher');
    expect(ownerMessages[0].detail).toContain('Second note');
    expect(ownerMessages[0].route).toBe('/messages');

    const secondNotices = await secondTester.query(refs.notifications, {});
    const secondMessages = secondNotices.filter(
      (notice: { kind: string }) => notice.kind === 'message',
    );
    expect(secondMessages).toHaveLength(1);
    expect(secondMessages[0].detail).toContain('Synthetic class note');

    // An outsider who is not a member gets no class notice.
    const outsider = await teacher(t, 'outsider');
    expect(await outsider.query(refs.notifications, {})).toHaveLength(0);
  });

  it('notifies the receiving teacher about a pending Class Teacher handover', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, secondTester } = await setup(t);
    await owner.mutation(refs.initiateHandover, {
      classId,
      toEmail: 'subject-teacher@example.com',
      previousTeacherDisposition: 'viewer',
    });
    const secondNotices = await secondTester.query(refs.notifications, {});
    const handover = secondNotices.find((notice: { kind: string }) => notice.kind === 'handover');
    expect(handover).toBeTruthy();
    expect(handover.title).toContain('Synthetic Class');
    expect(handover.route).toBe('/settings');
    const ownerNotices = await owner.query(refs.notifications, {});
    expect(ownerNotices.some((notice: { kind: string }) => notice.kind === 'handover')).toBe(false);
  });

  it('notifies other class members when a subject is finalized', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, learnerId, first, secondTester } = await setup(t);
    const ops = [];
    for (let index = 0; index < first.scheme.components.length; index += 1) {
      ops.push(
        await markOp(
          owner,
          classId,
          first.subjectId,
          learnerId,
          index,
          10,
          null,
          `op-fin-${index}`,
        ),
      );
    }
    await owner.mutation(refs.applyOperations, { operations: ops });
    await owner.mutation(refs.finalizeSubject, { subjectId: first.subjectId });
    const secondNotices = await secondTester.query(refs.notifications, {});
    const finalized = secondNotices.find(
      (notice: { kind: string }) => notice.kind === 'subject-finalization',
    );
    expect(finalized).toBeTruthy();
    expect(finalized.title).toContain('Mathematics');
    const ownerNotices = await owner.query(refs.notifications, {});
    expect(
      ownerNotices.some((notice: { kind: string }) => notice.kind === 'subject-finalization'),
    ).toBe(true);
  });

  it('moves Class Teacher authority only after the receiving teacher accepts', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, secondTester } = await setup(t);
    const handoverId = await owner.mutation(refs.initiateHandover, {
      classId,
      toEmail: 'subject-teacher@example.com',
      previousTeacherDisposition: 'viewer',
      note: 'Synthetic handover',
    });

    const before = await owner.query(refs.listMembers, { classId });
    const activeBefore = before.filter(
      (member: { role: string; status: string }) =>
        member.role === 'class_teacher' && member.status === 'active',
    );
    expect(activeBefore).toHaveLength(1);
    expect(activeBefore[0].email).toBe('owner@example.com');

    await secondTester.mutation(refs.acceptHandover, { handoverId });

    const after = await owner.query(refs.listMembers, { classId });
    const activeAfter = after.filter(
      (member: { role: string; status: string }) =>
        member.role === 'class_teacher' && member.status === 'active',
    );
    expect(activeAfter).toHaveLength(1);
    expect(activeAfter[0].email).toBe('subject-teacher@example.com');
    const previous = after.find(
      (member: { email: string }) => member.email === 'owner@example.com',
    );
    expect(previous.role).toBe('viewer');
    expect(previous.permissions.enterMarks).toBe(false);

    // The previous Class Teacher cannot start another handover.
    await expect(
      owner.mutation(refs.initiateHandover, {
        classId,
        toEmail: 'subject-teacher@example.com',
        previousTeacherDisposition: 'revoke',
      }),
    ).rejects.toThrow(/Class Teacher/i);

    // Duplicate acceptance stays idempotent.
    await expect(secondTester.mutation(refs.acceptHandover, { handoverId })).resolves.toBe(classId);
  });

  it('keeps authority unchanged while a handover is pending and allows cancellation', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId } = await setup(t);
    const handoverId = await owner.mutation(refs.initiateHandover, {
      classId,
      toEmail: 'subject-teacher@example.com',
      previousTeacherDisposition: 'subject_teacher',
    });
    const members = await owner.query(refs.listMembers, { classId });
    expect(
      members.filter(
        (member: { role: string; status: string }) =>
          member.role === 'class_teacher' && member.status === 'active',
      ),
    ).toHaveLength(1);
    await owner.mutation(refs.cancelHandover, { handoverId });
    const rows = await owner.query(refs.listHandovers, { classId });
    expect(rows[0].status).toBe('cancelled');
  });

  it('prevents anyone but the Class Teacher from starting a handover', async () => {
    const t = convexTest(schema, modules);
    const { secondTester, classId } = await setup(t);
    await expect(
      secondTester.mutation(refs.initiateHandover, {
        classId,
        toEmail: 'owner@example.com',
        previousTeacherDisposition: 'revoke',
      }),
    ).rejects.toThrow(/Class Teacher/i);
  });

  it('never leaks Class Teacher authority between classes', async () => {
    const t = convexTest(schema, modules);
    const { owner, secondTester, classId } = await setup(t);
    const yearId = await secondTester.mutation(refs.createYear, { name: '2027/2028' });
    const termId = await secondTester.mutation(refs.createTerm, {
      academicYearId: yearId,
      name: 'Second Term',
    });
    const otherClassId = await secondTester.mutation(refs.createClass, {
      termId,
      name: 'Another Class',
      level: 'Another Class',
    });
    const ownerId = (await owner.query(refs.me, {}))!.userId as string;
    const secondId = (await secondTester.query(refs.me, {}))!.userId as string;

    // The second teacher administers their own class but not the shared one.
    await expect(
      secondTester.mutation(refs.revokeMembership, { classId, userId: ownerId }),
    ).rejects.toThrow(/Class Teacher/i);
    // The first teacher administers the shared class but not the other one.
    await expect(
      owner.mutation(refs.revokeMembership, { classId: otherClassId, userId: secondId }),
    ).rejects.toThrow(/not accessible|Class Teacher/i);
  });

  it('records reviewed and submitted workflow states', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, secondTester, secondSubject } = await setup(t);
    const rows = await secondTester.query(refs.listMarks, { subjectId: secondSubject.subjectId });
    const learners = rows.learners as Array<{ clientId: string }>;
    const components = rows.components as Array<{ clientId: string; _id: string; max: number }>;
    const learnerClientId = learners[0]!.clientId;
    const subjectClientId = rows.subject.clientId as string;
    const review = {
      operationId: 'op-review',
      classId,
      entityType: 'subjectSubmission' as const,
      entityId: 'submission-1',
      action: 'review' as const,
      subjectClientId,
      baseState: 'draft' as const,
      note: 'Checked against the class register.',
    };
    const reviewed = await secondTester.mutation(refs.applyOperations, { operations: [review] });
    expect(reviewed[0].status).toBe('applied');
    const marks = components.map((component, index) => ({
      operationId: `op-mark-${index}`,
      classId,
      entityType: 'mark' as const,
      entityId: `mark-${index}`,
      action: 'upsert' as const,
      subjectClientId: subjectClientId,
      learnerClientId: learnerClientId,
      componentClientId: component.clientId,
      value: component.max,
      baseValue: null,
    }));
    await secondTester.mutation(refs.applyOperations, { operations: marks });
    const submit = {
      operationId: 'op-submit',
      classId,
      entityType: 'subjectSubmission' as const,
      entityId: 'submission-1',
      action: 'submit' as const,
      subjectClientId,
      baseState: 'reviewed' as const,
    };
    const submitted = await secondTester.mutation(refs.applyOperations, { operations: [submit] });
    expect(submitted[0].status).toBe('applied');
    const progress = await owner.query(refs.classProgress, { classId });
    const entry = progress.subjects.find(
      (row: { subjectId: string }) => row.subjectId === secondSubject.subjectId,
    )!;
    expect(entry.state).toBe('submitted');
    expect(entry.completionPercentage).toBe(100);
    await expect(
      owner.mutation(refs.finalizeSubject, { subjectId: secondSubject.subjectId }),
    ).resolves.toBeDefined();
  });
});

describe('verified subject assignment visibility', () => {
  it('shows a subject as assigned only while the verified teacher may enter marks', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, secondTester, secondSubject } = await setup(t);
    const before = await secondTester.query(refs.listSubjects, { classId });
    expect(
      before.find((subject: { name: string }) => subject.name === 'Science')?.assignedToMe,
    ).toBe(true);
    expect(
      before.find((subject: { name: string }) => subject.name === 'Mathematics')?.assignedToMe,
    ).toBe(false);
    const secondUserId = (await secondTester.query(refs.me, {}))!.userId as string;
    await owner.mutation(refs.assignTeacher, {
      subjectId: secondSubject.subjectId,
      teacherUserId: secondUserId,
      canEnterMarks: false,
      canFinalize: false,
    });
    const after = await secondTester.query(refs.listSubjects, { classId });
    expect(
      after.find((subject: { name: string }) => subject.name === 'Science')?.assignedToMe,
    ).toBe(false);
  });

  it('never treats a typed teacher label as verified access', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, secondTester, secondSubject } = await setup(t);
    await owner.mutation(refs.updateSubject, {
      subjectId: secondSubject.subjectId,
      teacherLabel: 'subject-teacher',
    });
    const secondUserId = (await secondTester.query(refs.me, {}))!.userId as string;
    await owner.mutation(refs.assignTeacher, {
      subjectId: secondSubject.subjectId,
      teacherUserId: secondUserId,
      canEnterMarks: false,
      canFinalize: false,
    });
    const subjects = await secondTester.query(refs.listSubjects, { classId });
    const science = subjects.find((subject: { name: string }) => subject.name === 'Science');
    expect(science?.teacherLabel).toBe('subject-teacher');
    expect(science?.assignedToMe).toBe(false);
  });
});
