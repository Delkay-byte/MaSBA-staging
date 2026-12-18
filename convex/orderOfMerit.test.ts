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
  saveMark: makeFunctionReference<'mutation'>('marks:save'),
  finalizeSubject: makeFunctionReference<'mutation'>('results:finalizeSubject'),
  finalizeOverall: makeFunctionReference<'mutation'>('results:finalizeOverall'),
  invite: makeFunctionReference<'mutation'>('invitations:invite'),
  accept: makeFunctionReference<'mutation'>('invitations:accept'),
  schoolIdentity: makeFunctionReference<'query'>('schools:schoolIdentity'),
  saveSchoolIdentity: makeFunctionReference<'mutation'>('schools:saveSchoolIdentity'),
  issueOrderOfMerit: makeFunctionReference<'mutation'>('orderOfMerit:issueOrderOfMerit'),
  issuedPdf: makeFunctionReference<'query'>('orderOfMerit:issuedOrderOfMeritPdf'),
  listOrderOfMerit: makeFunctionReference<'query'>('orderOfMerit:listOrderOfMerit'),
  setRankingPolicy: makeFunctionReference<'mutation'>('schools:setRankingPolicy'),
  overallResults: makeFunctionReference<'query'>('results:overallResults'),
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

async function setupClass(asTeacher: IdentityTester, name = 'Basic 5') {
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

async function storedPdf(
  t: Base,
  content = '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n',
) {
  const bytes = new TextEncoder().encode(content);
  const storageId = await t.run(
    async (ctx) => await ctx.storage.store(new Blob([bytes], { type: 'application/pdf' })),
  );
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const pdfChecksum = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  return { pdfStorageId: storageId as string, pdfChecksum };
}

/** Complete, finalized class ready for an official document. */
async function readyClass(t: Base, owner: IdentityTester) {
  const { termId, classId } = await setupClass(owner);
  const learnerId = await owner.mutation(refs.addLearner, {
    classId,
    fullName: 'Ama Serwaa',
  });
  const first = await addSubject(owner, classId, 'Mathematics');
  const second = await addSubject(owner, classId, 'English Language');
  for (const subject of [first, second]) {
    await fillSubject(owner, subject.subjectId, learnerId, subject.scheme.components);
    await owner.mutation(refs.finalizeSubject, { subjectId: subject.subjectId });
  }
  await owner.mutation(refs.finalizeOverall, { classId });
  await owner.mutation(refs.saveSchoolIdentity, {
    classId,
    schoolName: 'Test School',
    schoolSubheading: '',
    operationId: `identity-${classId}`,
  });
  return { termId, classId, learnerId, first, second };
}

type Ready = Awaited<ReturnType<typeof readyClass>>;

function snapshotFor(ready: Ready, overrides: Record<string, unknown> = {}) {
  const row = {
    learnerId: ready.learnerId,
    learnerName: 'Ama Serwaa',
    scores: [100, 100],
    total: 200,
    average: 100,
    position: 1,
    positionIsFinal: true,
    positionLabel: '1ST',
    complete: true,
    missingSubjects: [],
  };
  return {
    templateVersion: 'masba-order-of-merit-a4-landscape-v1',
    schoolName: 'Test School',
    schoolSubheading: '',
    classTitle: 'ORDER OF MERIT BASIC 5',
    className: 'Basic 5',
    classLevel: 'Basic 5',
    termLabel: '1',
    academicYear: '2026/2027',
    numberInClass: 1,
    issueDate: '2026-12-17',
    dateLabel: '17 DECEMBER 2026',
    subjects: [
      {
        subjectId: ready.second.subjectId,
        name: 'English Language',
        label: 'ENG. LANG',
        includedInOverall: true,
        totalMax: 100,
      },
      {
        subjectId: ready.first.subjectId,
        name: 'Mathematics',
        label: 'MATHS',
        includedInOverall: true,
        totalMax: 100,
      },
    ],
    rows: [row],
    pages: [[row]],
    blankRows: 24,
    status: 'official',
    statusReasons: [],
    rankingPolicy: 'weighted_average',
    resultSignature: 'sig-1',
    excludedFromTotal: [],
    totalPositionConsistent: true,
    totalPositionMismatches: [],
    ...overrides,
  };
}

const issueArgs = (
  ready: Ready,
  pdf: { pdfStorageId: string; pdfChecksum: string },
  overrides: Record<string, unknown> = {},
) => ({
  classId: ready.classId,
  termId: ready.termId,
  issueDate: '2026-12-17',
  snapshotJson: JSON.stringify(snapshotFor(ready)),
  templateVersion: 'masba-order-of-merit-a4-landscape-v1',
  resultSignature: 'sig-1',
  operationId: 'issue-1',
  ...pdf,
  ...overrides,
});

describe('Order of Merit backend authorization', () => {
  it('lets the Class Teacher issue and reissue, idempotently with stored PDFs', async () => {
    const t = convexTest(schema, modules);
    const owner = await newTeacher(t, 'owner');
    const ready = await readyClass(t, owner);
    const pdf = await storedPdf(t);

    const first = await owner.mutation(refs.issueOrderOfMerit, issueArgs(ready, pdf));
    expect(first.version).toBe(1);
    const replay = await owner.mutation(refs.issueOrderOfMerit, issueArgs(ready, pdf));
    expect(replay.duplicate).toBe(true);
    expect(replay.issueId).toBe(first.issueId);
    // A retry with a fresh upload still references the original issue only.
    const secondUpload = await storedPdf(t, '%PDF-1.4\n%second upload\n%%EOF\n');
    const replayFresh = await owner.mutation(
      refs.issueOrderOfMerit,
      issueArgs(ready, secondUpload),
    );
    expect(replayFresh.duplicate).toBe(true);
    expect(replayFresh.issueId).toBe(first.issueId);

    await expect(
      owner.mutation(
        refs.issueOrderOfMerit,
        issueArgs(ready, pdf, {
          previousIssueId: first.issueId,
          operationId: 'issue-2',
        }),
      ),
    ).rejects.toThrow(/reason/i);

    const second = await owner.mutation(
      refs.issueOrderOfMerit,
      issueArgs(ready, pdf, {
        previousIssueId: first.issueId,
        reason: 'Corrected class list',
        operationId: 'issue-2',
      }),
    );
    expect(second.version).toBe(2);
    expect(second.pdfChecksum).toBe(pdf.pdfChecksum);

    const rows = await owner.query(refs.listOrderOfMerit, { classId: ready.classId });
    expect(rows.map((row: { version: number }) => row.version)).toEqual([1, 2]);
    const stored = await owner.query(refs.issuedPdf, { issueId: first.issueId });
    expect(stored).toMatchObject({ version: 1, checksum: pdf.pdfChecksum });
    expect(stored.url).toContain('https://');
  });

  it('refuses a draft, an inconsistent snapshot or tampered authoritative values', async () => {
    const t = convexTest(schema, modules);
    const owner = await newTeacher(t, 'owner');
    const ready = await readyClass(t, owner);
    const pdf = await storedPdf(t);
    await expect(
      owner.mutation(
        refs.issueOrderOfMerit,
        issueArgs(ready, pdf, {
          snapshotJson: JSON.stringify(snapshotFor(ready, { status: 'draft' })),
          operationId: 'draft-1',
        }),
      ),
    ).rejects.toThrow(/official/i);
    await expect(
      owner.mutation(
        refs.issueOrderOfMerit,
        issueArgs(ready, pdf, {
          snapshotJson: JSON.stringify(snapshotFor(ready, { totalPositionConsistent: false })),
          operationId: 'inconsistent-1',
        }),
      ),
    ).rejects.toThrow(/authoritative/i);
    const badRows = snapshotFor(ready);
    badRows.rows[0]!.total = 199;
    badRows.pages = [[badRows.rows[0]!]];
    await expect(
      owner.mutation(
        refs.issueOrderOfMerit,
        issueArgs(ready, pdf, {
          snapshotJson: JSON.stringify(badRows),
          operationId: 'tampered-values',
        }),
      ),
    ).rejects.toThrow(/authoritative/i);
    const noIssues = await owner.query(refs.listOrderOfMerit, { classId: ready.classId });
    expect(noIssues).toHaveLength(0);
  });

  it('rejects a missing, non-PDF or checksum-mismatched artifact and leaves no issue', async () => {
    const t = convexTest(schema, modules);
    const owner = await newTeacher(t, 'owner');
    const ready = await readyClass(t, owner);
    const pdf = await storedPdf(t);
    await expect(
      owner.mutation(
        refs.issueOrderOfMerit,
        issueArgs(ready, { ...pdf, pdfChecksum: '0'.repeat(64) }),
      ),
    ).rejects.toThrow(/checksum/i);
    const bad = await storedPdf(t, 'not a pdf');
    await expect(owner.mutation(refs.issueOrderOfMerit, issueArgs(ready, bad))).rejects.toThrow(
      /valid PDF/i,
    );
    const deleted = await storedPdf(t);
    await t.run(async (ctx) => {
      await ctx.storage.delete(deleted.pdfStorageId as never);
    });
    await expect(owner.mutation(refs.issueOrderOfMerit, issueArgs(ready, deleted))).rejects.toThrow(
      /not uploaded/i,
    );
    const noIssues = await owner.query(refs.listOrderOfMerit, { classId: ready.classId });
    expect(noIssues).toHaveLength(0);
  });

  it('refuses official issue before results are finalized', async () => {
    const t = convexTest(schema, modules);
    const owner = await newTeacher(t, 'owner');
    const { termId, classId } = await setupClass(owner);
    const learnerId = await owner.mutation(refs.addLearner, {
      classId,
      fullName: 'Ama Serwaa',
    });
    const math = await addSubject(owner, classId, 'Mathematics');
    const english = await addSubject(owner, classId, 'English Language');
    for (const subject of [math, english]) {
      await fillSubject(owner, subject.subjectId, learnerId, subject.scheme.components);
    }
    const pdf = await storedPdf(t);
    await expect(
      owner.mutation(refs.issueOrderOfMerit, {
        classId,
        termId,
        issueDate: '2026-12-17',
        snapshotJson: JSON.stringify({ status: 'official', totalPositionConsistent: true }),
        templateVersion: 'masba-order-of-merit-a4-landscape-v1',
        resultSignature: 'sig-1',
        operationId: 'unfinalized',
        ...pdf,
      }),
    ).rejects.toThrow(/finalize/i);
  });

  it('refuses a Subject Teacher and a Viewer, and protects PDF retrieval', async () => {
    const t = convexTest(schema, modules);
    const owner = await newTeacher(t, 'owner');
    const outsider = await newTeacher(t, 'outsider');
    const subjectTeacher = await newTeacher(t, 'subject-teacher');
    const viewer = await newTeacher(t, 'viewer');
    const ready = await readyClass(t, owner);

    for (const [invited, role, email] of [
      [subjectTeacher, 'subject_teacher', 'subject-teacher@example.com'],
      [viewer, 'viewer', 'viewer@example.com'],
    ] as const) {
      const invitationId = await owner.mutation(refs.invite, {
        classId: ready.classId,
        email,
        role,
        permissions: {
          view: true,
          enterMarks: role === 'subject_teacher',
          edit: false,
          finalize: false,
        },
      });
      await invited.mutation(refs.accept, { invitationId });
    }

    const pdf = await storedPdf(t);
    const args = issueArgs(ready, pdf);
    await expect(subjectTeacher.mutation(refs.issueOrderOfMerit, args)).rejects.toThrow();
    await expect(viewer.mutation(refs.issueOrderOfMerit, args)).rejects.toThrow();
    // A Viewer is read-only but may still read an issued document and its PDF.
    const issued = await owner.mutation(refs.issueOrderOfMerit, args);
    const rows = await viewer.query(refs.listOrderOfMerit, { classId: ready.classId });
    expect(rows).toHaveLength(1);
    expect(await viewer.query(refs.issuedPdf, { issueId: issued.issueId })).toMatchObject({
      checksum: pdf.pdfChecksum,
    });
    await expect(outsider.query(refs.issuedPdf, { issueId: issued.issueId })).rejects.toThrow(
      /not found|not accessible/i,
    );
  });

  it("does not leak another school's class through issue or list", async () => {
    const t = convexTest(schema, modules);
    const owner = await newTeacher(t, 'owner');
    const outsider = await newTeacher(t, 'outsider');
    const ready = await readyClass(t, owner);
    const pdf = await storedPdf(t);
    await expect(outsider.mutation(refs.issueOrderOfMerit, issueArgs(ready, pdf))).rejects.toThrow(
      /not found|not accessible/i,
    );
    await expect(outsider.query(refs.listOrderOfMerit, { classId: ready.classId })).rejects.toThrow(
      /not found|not accessible/i,
    );
  });

  it('detects a tampered issued snapshot or PDF checksum', async () => {
    const t = convexTest(schema, modules);
    const owner = await newTeacher(t, 'owner');
    const ready = await readyClass(t, owner);
    const pdf = await storedPdf(t);
    const issued = await owner.mutation(refs.issueOrderOfMerit, issueArgs(ready, pdf));
    await t.run(async (ctx) => {
      const row = (await ctx.db.query('orderOfMeritIssues').collect())[0]!;
      await ctx.db.patch(row._id, { pdfChecksum: 'f'.repeat(64) });
    });
    await expect(owner.query(refs.issuedPdf, { issueId: issued.issueId })).rejects.toThrow(
      /checksum/i,
    );
    await t.run(async (ctx) => {
      const row = (await ctx.db.query('orderOfMeritIssues').collect())[0]!;
      await ctx.db.patch(row._id, { snapshotJson: '{"tampered":true}' });
    });
    await expect(owner.query(refs.listOrderOfMerit, { classId: ready.classId })).rejects.toThrow(
      /checksum/i,
    );
  });
});

describe('School identity backend', () => {
  it('stores the school identity against the workspace owner and reads it back', async () => {
    const t = convexTest(schema, modules);
    const owner = await newTeacher(t, 'owner');
    const { classId } = await setupClass(owner);
    expect(await owner.query(refs.schoolIdentity, { classId })).toBeNull();
    await owner.mutation(refs.saveSchoolIdentity, {
      classId,
      schoolName: 'Kpogede Community School',
      schoolSubheading: 'Walter Pimpong Educational Foundation',
      operationId: 'identity-1',
    });
    const row = await owner.query(refs.schoolIdentity, { classId });
    expect(row).toMatchObject({
      schoolName: 'Kpogede Community School',
      schoolSubheading: 'Walter Pimpong Educational Foundation',
    });
    // Retried operation is acknowledged, not duplicated.
    const replay = await owner.mutation(refs.saveSchoolIdentity, {
      classId,
      schoolName: 'Kpogede Community School',
      schoolSubheading: 'Walter Pimpong Educational Foundation',
      operationId: 'identity-1',
    });
    expect(replay.duplicate).toBe(true);
  });

  it("keeps two owners' school identities separate", async () => {
    const t = convexTest(schema, modules);
    const first = await newTeacher(t, 'first');
    const second = await newTeacher(t, 'second');
    const a = await setupClass(first, 'Basic 1');
    const b = await setupClass(second, 'Basic 5');
    await first.mutation(refs.saveSchoolIdentity, {
      classId: a.classId,
      schoolName: 'School One',
      schoolSubheading: 'Foundation One',
      operationId: 'a-1',
    });
    await second.mutation(refs.saveSchoolIdentity, {
      classId: b.classId,
      schoolName: 'School Two',
      schoolSubheading: '',
      operationId: 'b-1',
    });
    expect(await first.query(refs.schoolIdentity, { classId: a.classId })).toMatchObject({
      schoolName: 'School One',
    });
    expect(await second.query(refs.schoolIdentity, { classId: b.classId })).toMatchObject({
      schoolName: 'School Two',
    });
    // The other owner's class stays inaccessible.
    await expect(first.query(refs.schoolIdentity, { classId: b.classId })).rejects.toThrow(
      /not found|not accessible/i,
    );
  });

  it('lets only the Class Teacher change the school identity', async () => {
    const t = convexTest(schema, modules);
    const owner = await newTeacher(t, 'owner');
    const subjectTeacher = await newTeacher(t, 'subject-teacher');
    const viewer = await newTeacher(t, 'viewer');
    const { classId } = await setupClass(owner);
    for (const [invited, role, email] of [
      [subjectTeacher, 'subject_teacher', 'subject-teacher@example.com'],
      [viewer, 'viewer', 'viewer@example.com'],
    ] as const) {
      const invitationId = await owner.mutation(refs.invite, {
        classId,
        email,
        role,
        permissions: {
          view: true,
          enterMarks: role === 'subject_teacher',
          edit: false,
          finalize: false,
        },
      });
      await invited.mutation(refs.accept, { invitationId });
    }
    const args = {
      classId,
      schoolName: 'Changed',
      schoolSubheading: '',
      operationId: 'change-1',
    };
    await expect(subjectTeacher.mutation(refs.saveSchoolIdentity, args)).rejects.toThrow();
    await expect(viewer.mutation(refs.saveSchoolIdentity, args)).rejects.toThrow();
    await owner.mutation(refs.saveSchoolIdentity, args);
  });

  it('stores the approved ranking policy with an audit and resets positions', async () => {
    const t = convexTest(schema, modules);
    const owner = await newTeacher(t, 'owner');
    const subjectTeacher = await newTeacher(t, 'subject-teacher');
    const { classId, termId } = await setupClass(owner);
    const learnerId = await owner.mutation(refs.addLearner, {
      classId,
      fullName: 'Ama Serwaa',
    });
    const subjects = [
      await addSubject(owner, classId, 'Mathematics'),
      await addSubject(owner, classId, 'English Language'),
    ];
    for (const subject of subjects) {
      await fillSubject(owner, subject.subjectId, learnerId, subject.scheme.components);
      await owner.mutation(refs.finalizeSubject, { subjectId: subject.subjectId });
    }
    await owner.mutation(refs.finalizeOverall, { classId });
    await owner.mutation(refs.saveSchoolIdentity, {
      classId,
      schoolName: 'Kpogede Community School',
      schoolSubheading: '',
      operationId: 'id-1',
    });
    const invitationId = await owner.mutation(refs.invite, {
      classId,
      email: 'subject-teacher@example.com',
      role: 'subject_teacher',
      permissions: { view: true, enterMarks: true, edit: false, finalize: false },
    });
    await subjectTeacher.mutation(refs.accept, { invitationId });
    await expect(
      subjectTeacher.mutation(refs.setRankingPolicy, {
        classId,
        rankingPolicy: 'sum_of_subject_totals',
        operationId: 'policy-denied',
      }),
    ).rejects.toThrow();
    await owner.mutation(refs.setRankingPolicy, {
      classId,
      rankingPolicy: 'sum_of_subject_totals',
      reason: 'School approved additive total policy',
      operationId: 'policy-1',
    });
    const identity = await owner.query(refs.schoolIdentity, { classId });
    expect(identity?.rankingPolicy).toBe('sum_of_subject_totals');
    const replay = await owner.mutation(refs.setRankingPolicy, {
      classId,
      rankingPolicy: 'sum_of_subject_totals',
      reason: 'School approved additive total policy',
      operationId: 'policy-1',
    });
    expect(replay.duplicate).toBe(true);
    const overall = await owner.query(refs.overallResults, { classId });
    expect(overall.rows[0].finalPosition).toBe(1);
    expect(overall.rows[0].total).toBe(200);
    void termId;
  });

  it('rejects an empty school name', async () => {
    const t = convexTest(schema, modules);
    const owner = await newTeacher(t, 'owner');
    const { classId } = await setupClass(owner);
    await expect(
      owner.mutation(refs.saveSchoolIdentity, {
        classId,
        schoolName: '   ',
        schoolSubheading: '',
        operationId: 'empty',
      }),
    ).rejects.toThrow(/required/i);
  });
});
