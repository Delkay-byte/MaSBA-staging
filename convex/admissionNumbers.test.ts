// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import type { TestConvex } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import { describe, expect, it } from 'vitest';
import schema from './schema';

export const modules = import.meta.glob(['./**/*.ts', '!./**/*.test.ts']);

type Base = TestConvex<typeof schema>;

const refs = {
  bootstrap: makeFunctionReference<'mutation'>('users:bootstrap'),
  createYear: makeFunctionReference<'mutation'>('academic:createYear'),
  createTerm: makeFunctionReference<'mutation'>('academic:createTerm'),
  createClass: makeFunctionReference<'mutation'>('classes:create'),
  addLearner: makeFunctionReference<'mutation'>('learners:create'),
  updateLearner: makeFunctionReference<'mutation'>('learners:update'),
  listLearners: makeFunctionReference<'query'>('learners:listByClass'),
  reserve: makeFunctionReference<'mutation'>('admissionNumbers:reserve'),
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

async function owner(t: Base) {
  const asOwner = t.withIdentity(identity('owner'));
  await asOwner.mutation(refs.bootstrap, {});
  const yearId = await asOwner.mutation(refs.createYear, { name: '2026/2027' });
  const termId = await asOwner.mutation(refs.createTerm, {
    academicYearId: yearId,
    name: 'Term 1',
  });
  const classId = await asOwner.mutation(refs.createClass, {
    termId,
    name: 'Basic 5',
    level: 'Basic 5',
  });
  return { asOwner, classId };
}

describe('admission number backend', () => {
  it('reserves serial, zero-padded numbers and skips numbers already in use', async () => {
    const t = convexTest(schema, modules);
    const { asOwner, classId } = await owner(t);
    await asOwner.mutation(refs.addLearner, {
      classId,
      fullName: 'Synthetic Learner 01',
      gender: 'boy',
      admissionNumber: 'KCS-20261217-0001',
    });
    const first = await asOwner.mutation(refs.reserve, {
      prefix: 'kcs',
      dateKey: '20261217',
      count: 3,
    });
    expect(first.admissionNumbers).toEqual([
      'KCS-20261217-0002',
      'KCS-20261217-0003',
      'KCS-20261217-0004',
    ]);
    const second = await asOwner.mutation(refs.reserve, {
      prefix: 'KCS',
      dateKey: '20261217',
    });
    expect(second.admissionNumbers).toEqual(['KCS-20261217-0005']);
  });

  it('rejects duplicate admission numbers school-wide and allows unique edit assignment', async () => {
    const t = convexTest(schema, modules);
    const { asOwner, classId } = await owner(t);
    await asOwner.mutation(refs.addLearner, {
      classId,
      fullName: 'Synthetic Learner 01',
      gender: 'girl',
      admissionNumber: 'KCS-20261217-0001',
    });
    await expect(
      asOwner.mutation(refs.addLearner, {
        classId,
        fullName: 'Synthetic Learner 02',
        gender: 'boy',
        admissionNumber: ' kcs-20261217-0001 ',
      }),
    ).rejects.toThrow(/already used/i);
    const learners = await asOwner.query(refs.listLearners, { classId });
    expect(learners).toHaveLength(1);
    expect(learners[0].admissionNumber).toBe('KCS-20261217-0001');

    await asOwner.mutation(refs.updateLearner, {
      learnerId: learners[0]._id,
      admissionNumber: 'KCS-20261217-0007',
    });
    const updated = await asOwner.query(refs.listLearners, { classId });
    expect(updated[0].admissionNumber).toBe('KCS-20261217-0007');
    expect(updated[0]._id).toBe(learners[0]._id);
  });

  it('rejects malformed admission numbers, prefixes, dates and reservation counts', async () => {
    const t = convexTest(schema, modules);
    const { asOwner, classId } = await owner(t);
    await expect(
      asOwner.mutation(refs.addLearner, {
        classId,
        fullName: 'Synthetic Learner 01',
        gender: 'boy',
        admissionNumber: 'bad;drop',
      }),
    ).rejects.toThrow(/letters, numbers/i);
    await expect(
      asOwner.mutation(refs.reserve, { prefix: 'K', dateKey: '20261217' }),
    ).rejects.toThrow(/prefix/i);
    await expect(
      asOwner.mutation(refs.reserve, { prefix: 'KCS', dateKey: '2026-12-17' }),
    ).rejects.toThrow(/date/i);
    await expect(
      asOwner.mutation(refs.reserve, { prefix: 'KCS', dateKey: '20261217', count: 0 }),
    ).rejects.toThrow(/between 1 and 500/i);
  });
});
