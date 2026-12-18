// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import type { TestConvex } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import { describe, expect, it } from 'vitest';
import schema from './schema';

const modules = import.meta.glob(['./**/*.ts', '!./**/*.test.ts']);
type Base = TestConvex<typeof schema>;

const refs = {
  bootstrap: makeFunctionReference<'mutation'>('users:bootstrap'),
  createYear: makeFunctionReference<'mutation'>('academic:createYear'),
  createTerm: makeFunctionReference<'mutation'>('academic:createTerm'),
  createClass: makeFunctionReference<'mutation'>('classes:create'),
  addLearner: makeFunctionReference<'mutation'>('learners:create'),
  addSubject: makeFunctionReference<'mutation'>('subjects:create'),
  getScheme: makeFunctionReference<'query'>('subjects:getScheme'),
  saveMarksBulk: makeFunctionReference<'mutation'>('marks:saveBulk'),
  invite: makeFunctionReference<'mutation'>('invitations:invite'),
  accept: makeFunctionReference<'mutation'>('invitations:accept'),
  pullPage: makeFunctionReference<'query'>('sync:pullWorkspacePage'),
  legacyPull: makeFunctionReference<'query'>('sync:pullWorkspace'),
  handoverInitiate: makeFunctionReference<'mutation'>('handovers:initiate'),
  handoverAccept: makeFunctionReference<'mutation'>('handovers:accept'),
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

type Teacher = Awaited<ReturnType<typeof newTeacher>>;

async function setupClass(asTeacher: Teacher, name = 'Basic One') {
  const yearId = await asTeacher.mutation(refs.createYear, { name: '2026/2027' });
  const termId = await asTeacher.mutation(refs.createTerm, {
    academicYearId: yearId,
    name: 'First Term',
  });
  const classId = await asTeacher.mutation(refs.createClass, { termId, name, level: name });
  return { yearId, termId, classId };
}

interface Page {
  snapshot: string;
  revision: number;
  group: string;
  pageIndex: number;
  next: string | null;
  done: boolean;
  marks?: { id: string }[];
  learners?: { id: string }[];
  structure?: { classes: { id: string }[] };
}

async function pullAll(asTeacher: Teacher, clientId = 'client-1'): Promise<Page[]> {
  const pages: Page[] = [];
  let token: string | null = null;
  let snapshot: string | null = null;
  for (let index = 0; index < 500; index += 1) {
    const page = (await asTeacher.query(refs.pullPage, {
      clientId,
      token,
      snapshot,
    })) as Page;
    expect(page.pageIndex).toBe(index);
    pages.push(page);
    token = page.next;
    snapshot = page.snapshot;
    if (page.done) return pages;
  }
  throw new Error('pull did not finish');
}

function maxObjectFields(value: unknown): number {
  if (Array.isArray(value)) {
    return Math.max(0, ...value.map((item) => maxObjectFields(item)));
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    return Math.max(entries.length, ...entries.map(([, item]) => maxObjectFields(item)));
  }
  return 0;
}

describe('bounded workspace pull', () => {
  it('reproduces the old 1334-field failure and returns bounded pages instead', async () => {
    const t = convexTest(schema, modules);
    const teacher = await newTeacher(t, 'pull-owner');
    const { classId } = await setupClass(teacher);
    const subjectId = await teacher.mutation(refs.addSubject, {
      classId,
      name: 'Mathematics',
    });
    const scheme = (await teacher.query(refs.getScheme, { subjectId }))!;
    const components = scheme.components as { _id: string }[];
    // 205 learners x 5 components = 1025 marks, past the 1024-field limit.
    const learnerIds: string[] = [];
    for (let index = 0; index < 205; index += 1) {
      learnerIds.push(
        await teacher.mutation(refs.addLearner, {
          classId,
          fullName: `Synthetic Learner ${index}`,
        }),
      );
    }
    // One bulk save keeps the production validation and result recomputation
    // while avoiding 1025 class-wide recomputes during fixture setup.
    await teacher.mutation(refs.saveMarksBulk, {
      subjectId,
      entries: learnerIds.flatMap((learnerId) =>
        components.map((component) => ({
          learnerId,
          componentId: component._id,
          value: 10,
        })),
      ),
    });

    const legacy = (await teacher.query(refs.legacyPull, { clientId: 'client-1' })) as {
      marks: Record<string, unknown>;
    };
    expect(Object.keys(legacy.marks)).toHaveLength(1025);
    expect(maxObjectFields(legacy)).toBeGreaterThan(1024);

    const pages = await pullAll(teacher);
    const markIds = pages.flatMap((page) => (page.marks ?? []).map((mark) => mark.id));
    expect(markIds).toHaveLength(1025);
    expect(new Set(markIds).size).toBe(1025);
    expect(Math.max(...pages.map((page) => (page.marks ?? []).length))).toBeLessThanOrEqual(100);
    for (const page of pages) expect(maxObjectFields(page)).toBeLessThan(1024);
    expect(pages.flatMap((page) => page.learners ?? [])).toHaveLength(205);
    expect(pages.flatMap((page) => page.structure?.classes ?? [])).toHaveLength(1);
    // Seeding 205 learners x 5 marks through individual mutations (each one
    // recomputes class results) takes ~110s alone on a typical machine and
    // longer under full-suite parallel contention. The generous timeout covers
    // seeding cost only; all assertions above remain unchanged.
  }, 300_000);

  it('enforces the 1024-field boundary in the test helper', () => {
    const atLimit = Object.fromEntries(Array.from({ length: 1024 }, (_, i) => [`k${i}`, i]));
    const overLimit = { ...atLimit, extra: 1 };
    expect(maxObjectFields(atLimit)).toBe(1024);
    expect(maxObjectFields(overLimit)).toBe(1025);
  });

  it('aborts a pull when the workspace changes during pagination', async () => {
    const t = convexTest(schema, modules);
    const teacher = await newTeacher(t, 'pull-stale');
    const { classId } = await setupClass(teacher);
    const first = (await teacher.query(refs.pullPage, {
      clientId: 'client-1',
      token: null,
      snapshot: null,
    })) as Page;
    await teacher.mutation(refs.addLearner, { classId, fullName: 'Synthetic New Learner' });
    await expect(
      teacher.query(refs.pullPage, {
        clientId: 'client-1',
        token: first.next,
        snapshot: first.snapshot,
      }),
    ).rejects.toThrow(/changed while downloading|SNAPSHOT_STALE/);
  });

  it('rejects a malformed cursor without touching data', async () => {
    const t = convexTest(schema, modules);
    const teacher = await newTeacher(t, 'pull-cursor');
    await setupClass(teacher);
    await expect(
      teacher.query(refs.pullPage, { clientId: 'client-1', token: '{broken', snapshot: null }),
    ).rejects.toThrow(/cursor/i);
  });

  it('includes a class for an invited teacher and after membership changes', async () => {
    const t = convexTest(schema, modules);
    const owner = await newTeacher(t, 'pull-co-owner');
    const helper = await newTeacher(t, 'pull-co-helper');
    const { classId } = await setupClass(owner, 'Shared Pull Class');
    const invitationId = await owner.mutation(refs.invite, {
      classId,
      email: 'pull-co-helper@example.com',
      role: 'subject_teacher',
      permissions: { view: true, enterMarks: true, edit: false, finalize: false },
    });
    await helper.mutation(refs.accept, { invitationId });
    const pages = await pullAll(helper);
    expect(pages.flatMap((page) => page.structure?.classes ?? [])).toHaveLength(1);
    expect(pages.flatMap((page) => page.structure?.classes ?? [])[0].id).toBeTruthy();
  });

  it('gives the new Class Teacher the full pull after a handover', async () => {
    const t = convexTest(schema, modules);
    const owner = await newTeacher(t, 'pull-handover-owner');
    const receiver = await newTeacher(t, 'pull-handover-receiver');
    const { classId } = await setupClass(owner, 'Handover Pull Class');
    await owner.mutation(refs.addSubject, { classId, name: 'Mathematics' });
    const invitationId = await owner.mutation(refs.invite, {
      classId,
      email: 'pull-handover-receiver@example.com',
      role: 'subject_teacher',
      permissions: { view: true, enterMarks: true, edit: false, finalize: false },
    });
    await receiver.mutation(refs.accept, { invitationId });
    const handoverId = await owner.mutation(refs.handoverInitiate, {
      classId,
      toEmail: 'pull-handover-receiver@example.com',
      previousTeacherDisposition: 'subject_teacher',
    });
    await receiver.mutation(refs.handoverAccept, { handoverId });

    const pages = await pullAll(receiver);
    expect(pages.flatMap((page) => page.structure?.classes ?? [])).toHaveLength(1);
    // The new Class Teacher can administer subjects, which proves the role.
    await expect(
      receiver.mutation(refs.addSubject, { classId, name: 'Science' }),
    ).resolves.toBeTruthy();
  });
});
