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
  updateClass: makeFunctionReference<'mutation'>('classes:update'),
  addLearner: makeFunctionReference<'mutation'>('learners:create'),
  addSubject: makeFunctionReference<'mutation'>('subjects:create'),
  getScheme: makeFunctionReference<'query'>('subjects:getScheme'),
  saveMark: makeFunctionReference<'mutation'>('marks:save'),
  classProgress: makeFunctionReference<'query'>('collab:classProgress'),
  overallResults: makeFunctionReference<'query'>('results:overallResults'),
  migrate: makeFunctionReference<'mutation'>('owop:normalizeBasicOwop'),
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

async function teacher(t: Base, subject = 'owner') {
  const actor = t.withIdentity(identity(subject));
  await actor.mutation(refs.bootstrap, {});
  return actor;
}

let structureSequence = 0;

async function structure(
  owner: Awaited<ReturnType<typeof teacher>>,
  level: string,
  owopEnabled: boolean,
) {
  structureSequence += 1;
  const yearId = await owner.mutation(refs.createYear, {
    name: `2026/2027-${structureSequence}`,
  });
  const termId = await owner.mutation(refs.createTerm, {
    academicYearId: yearId,
    name: 'First Term',
  });
  const classId = await owner.mutation(refs.createClass, {
    termId,
    name: level,
    level,
    owopEnabled,
  });
  const learnerId = await owner.mutation(refs.addLearner, { classId, fullName: 'Ama Serwaa' });
  return { classId, learnerId };
}

async function addSubject(
  owner: Awaited<ReturnType<typeof teacher>>,
  classId: string,
  name: string,
) {
  const subjectId = await owner.mutation(refs.addSubject, { classId, name });
  const scheme = (await owner.query(refs.getScheme, { subjectId }))!;
  return { subjectId, scheme };
}

async function completeMarks(
  owner: Awaited<ReturnType<typeof teacher>>,
  subject: {
    subjectId: string;
    scheme: { components: { _id: string; kind: string; max: number }[] };
  },
  learnerId: string,
) {
  for (const component of subject.scheme.components) {
    await owner.mutation(refs.saveMark, {
      subjectId: subject.subjectId,
      learnerId,
      componentId: component._id,
      value: component.max,
    });
  }
}

describe('OWOP backend curriculum policy', () => {
  it('rejects creating OWOP for Basic 1-9 while allowing Nursery and KG opt-in', async () => {
    const t = convexTest(schema, modules);
    const owner = await teacher(t);
    const basic = await structure(owner, 'Basic 5', true);
    await expect(
      owner.mutation(refs.addSubject, { classId: basic.classId, name: 'OWOP' }),
    ).rejects.toThrow(/not assessed in Basic 1-9/i);
    const kg = await structure(owner, 'KG', true);
    const owop = await addSubject(owner, kg.classId, 'OUR WORLD OUR PEOPLE (OWOP)');
    expect(owop.subjectId).toBeTruthy();
    const kgDisabled = await structure(owner, 'KG', false);
    await expect(
      owner.mutation(refs.addSubject, {
        classId: kgDisabled.classId,
        name: 'OUR WORLD OUR PEOPLE (OWOP)',
      }),
    ).resolves.toBeTruthy();
  });

  it('excludes historical Basic 1-9 OWOP from overall results/progress and migrates it idempotently', async () => {
    const t = convexTest(schema, modules);
    const owner = await teacher(t);
    // Start as KG with OWOP enabled so an OWOP offering and marks can exist.
    const { classId, learnerId } = await structure(owner, 'KG', true);
    const owop = await addSubject(owner, classId, 'OUR WORLD OUR PEOPLE (OWOP)');
    await completeMarks(owner, owop, learnerId);
    const english = await addSubject(owner, classId, 'ENGLISH LANGUAGE');
    const maths = await addSubject(owner, classId, 'MATHS');
    await completeMarks(owner, english, learnerId);
    await completeMarks(owner, maths, learnerId);

    // KG with OWOP enabled counts it.
    const kgProgress = await owner.query(refs.classProgress, { classId });
    expect(kgProgress.subjects.map((row: { name: string }) => row.name)).toContain(
      'OUR WORLD OUR PEOPLE (OWOP)',
    );
    expect((await owner.query(refs.overallResults, { classId })).subjectCount).toBe(3);

    // Reclassify as Basic 5 without rewriting stored subjects; historical marks stay.
    await owner.mutation(refs.updateClass, { classId, name: 'Basic 5', level: 'Basic 5' });
    const before = await t.run(async (ctx) => {
      const subjects = await ctx.db.query('subjects').collect();
      const marks = await ctx.db.query('marks').collect();
      return {
        owop: subjects.find((row) => String(row._id) === String(owop.subjectId)),
        markCount: marks.filter((row) => row.subjectId === owop.subjectId).length,
      };
    });
    expect(before.owop?.includeInOverall).toBe(true);
    expect(before.markCount).toBe(5);
    const progress = await owner.query(refs.classProgress, { classId });
    expect(progress.subjects.map((row: { name: string }) => row.name)).toEqual([
      'ENGLISH LANGUAGE',
      'MATHS',
    ]);
    expect((await owner.query(refs.overallResults, { classId })).subjectCount).toBe(2);

    // OWOP is not a current Basic 1-9 assessed subject: new writes are refused.
    const examComponent = owop.scheme.components.find(
      (row: { kind: string }) => row.kind === 'exam',
    )!;
    await expect(
      owner.mutation(refs.saveMark, {
        subjectId: owop.subjectId,
        learnerId,
        componentId: examComponent._id,
        value: 10,
      }),
    ).rejects.toThrow(/not assessed in Basic 1-9/i);

    // Omitting dryRun is still a read-only preview.
    const defaultDry = await owner.mutation(refs.migrate, {});
    expect(defaultDry.dryRun).toBe(true);
    expect(defaultDry.changes).toHaveLength(1);
    expect(defaultDry.applied).toBe(0);
    expect(
      (
        await t.run(async (ctx) => {
          const subjects = await ctx.db.query('subjects').collect();
          return subjects.find((row) => String(row._id) === String(owop.subjectId));
        })
      )?.includeInOverall,
    ).toBe(true);

    // Dry run previews the change without mutating.
    const dry = await owner.mutation(refs.migrate, { dryRun: true });
    expect(dry.dryRun).toBe(true);
    expect(dry.applicableOfferings).toHaveLength(1);
    expect(dry.applicableOfferings[0]).toMatchObject({
      subjectName: 'OUR WORLD OUR PEOPLE (OWOP)',
      includeInOverall: true,
      marksPreserved: 5,
    });
    expect(dry.changes).toHaveLength(1);
    expect(dry.changes[0]).toMatchObject({
      subjectName: 'OUR WORLD OUR PEOPLE (OWOP)',
      from: true,
      to: false,
    });
    expect(dry.applied).toBe(0);
    const stillFlagged = await t.run(async (ctx) => {
      const subjects = await ctx.db.query('subjects').collect();
      const audits = await ctx.db.query('auditRecords').collect();
      return {
        subject: subjects.find((row) => String(row._id) === String(owop.subjectId)),
        migrationAudits: audits.filter((row) => row.action === 'owop.migration.includeInOverall')
          .length,
      };
    });
    expect(stillFlagged.subject?.includeInOverall).toBe(true);
    expect(stillFlagged.migrationAudits).toBe(0);

    // Apply: one change, audited, marks untouched.
    const applied = await owner.mutation(refs.migrate, { dryRun: false });
    expect(applied.applied).toBe(1);
    const after = await t.run(async (ctx) => {
      const subjects = await ctx.db.query('subjects').collect();
      const marks = await ctx.db.query('marks').collect();
      const audits = await ctx.db.query('auditRecords').collect();
      return {
        owop: subjects.find((row) => String(row._id) === String(owop.subjectId)),
        markCount: marks.filter((row) => row.subjectId === owop.subjectId).length,
        migrationAudit: audits.filter((row) => row.action === 'owop.migration.includeInOverall'),
      };
    });
    expect(after.owop?.includeInOverall).toBe(false);
    expect(after.markCount).toBe(5);
    expect(after.migrationAudit).toHaveLength(1);
    expect(after.migrationAudit[0]?.changedFields).toEqual(['includeInOverall']);
    // Re-running is a no-op.
    const again = await owner.mutation(refs.migrate, { dryRun: false });
    expect(again.changes).toHaveLength(0);
    expect(again.applied).toBe(0);
    expect((await owner.query(refs.overallResults, { classId })).subjectCount).toBe(2);
  });

  it('keeps Nursery/KG OWOP optional according to the class setting', async () => {
    const t = convexTest(schema, modules);
    const owner = await teacher(t);
    const disabled = await structure(owner, 'Nursery', false);
    await expect(
      owner.mutation(refs.addSubject, {
        classId: disabled.classId,
        name: 'OUR WORLD OUR PEOPLE (OWOP)',
      }),
    ).resolves.toBeTruthy();
    const progress = await owner.query(refs.classProgress, { classId: disabled.classId });
    expect(progress.subjects).toHaveLength(0);
    const enabled = await structure(owner, 'KG', true);
    await expect(
      owner.mutation(refs.addSubject, {
        classId: enabled.classId,
        name: 'OUR WORLD OUR PEOPLE (OWOP)',
      }),
    ).resolves.toBeTruthy();
    const enabledProgress = await owner.query(refs.classProgress, { classId: enabled.classId });
    expect(enabledProgress.subjects).toHaveLength(1);
  });
});
