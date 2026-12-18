// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import type { TestConvex } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import { describe, expect, it } from 'vitest';
import schema from './schema';
import type { Id } from './_generated/dataModel';

export const modules = import.meta.glob(['./**/*.ts', '!./**/*.test.ts']);

type Base = TestConvex<typeof schema>;

const refs = {
  bootstrap: makeFunctionReference<'mutation'>('users:bootstrap'),
  createYear: makeFunctionReference<'mutation'>('academic:createYear'),
  createTerm: makeFunctionReference<'mutation'>('academic:createTerm'),
  createClass: makeFunctionReference<'mutation'>('classes:create'),
  addLearner: makeFunctionReference<'mutation'>('learners:create'),
  saveFields: makeFunctionReference<'mutation'>('reports:saveReportFields'),
  listFields: makeFunctionReference<'query'>('reports:listReportFields'),
  uploadSignature: makeFunctionReference<'mutation'>('reports:uploadHeadSignature'),
  activeSignature: makeFunctionReference<'query'>('reports:activeHeadSignature'),
  issue: makeFunctionReference<'mutation'>('reports:issueReport'),
  issued: makeFunctionReference<'query'>('reports:issuedReportsForLearner'),
  issuedById: makeFunctionReference<'query'>('reports:issuedReport'),
  issuedPage: makeFunctionReference<'query'>('reports:issuedReportsPage'),
  artifact: makeFunctionReference<'query'>('reports:issuedReportArtifact'),
  storePdf: makeFunctionReference<'mutation'>('reports:storeIssuedReportPdf'),
  recordImport: makeFunctionReference<'mutation'>('reports:recordSbaImport'),
  invite: makeFunctionReference<'mutation'>('invitations:invite'),
  accept: makeFunctionReference<'mutation'>('invitations:accept'),
  me: makeFunctionReference<'query'>('users:me'),
  createSubject: makeFunctionReference<'mutation'>('subjects:create'),
  assignTeacher: makeFunctionReference<'mutation'>('subjects:assignTeacher'),
  updateLearner: makeFunctionReference<'mutation'>('learners:update'),
  listLearners: makeFunctionReference<'query'>('learners:listByClass'),
};

function crc32(bytes: number[]): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Builds a structurally valid PNG data URL for the given dimensions. */
function pngDataUrl(width: number, height: number): string {
  const chunk = (type: string, data: number[]): number[] => {
    const typeBytes = [...type].map((char) => char.charCodeAt(0));
    const body = [...typeBytes, ...data];
    const length = [
      data.length >>> 24,
      (data.length >>> 16) & 255,
      (data.length >>> 8) & 255,
      data.length & 255,
    ];
    const crc = crc32(body);
    return [...length, ...body, crc >>> 24, (crc >>> 16) & 255, (crc >>> 8) & 255, crc & 255];
  };
  const be32 = (value: number) => [
    value >>> 24,
    (value >>> 16) & 255,
    (value >>> 8) & 255,
    value & 255,
  ];
  const ihdr = [...be32(width), ...be32(height), 8, 2, 0, 0, 0];
  // Empty zlib stream; the server validates the PNG structure, not the pixels.
  const idat = [0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01];
  const bytes = [
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...chunk('IHDR', ihdr),
    ...chunk('IDAT', idat),
    ...chunk('IEND', []),
  ];
  return `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function a4Pdf(label = 'Original'): string {
  const text =
    `%PDF-1.4\n% synthetic ${label}\n` +
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n' +
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n' +
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] >>\nendobj\n' +
    'trailer\n<< /Root 1 0 R >>\n%%EOF\n';
  return bytesToBase64(new TextEncoder().encode(text));
}

async function checksumOfBase64(base64: string): Promise<string> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function pdfFixture(label = 'Original') {
  const pdfBase64 = a4Pdf(label);
  return { pdfBase64, pdfChecksum: await checksumOfBase64(pdfBase64) };
}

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
  const termId = await owner.mutation(refs.createTerm, {
    academicYearId: yearId,
    name: 'First Term',
  });
  const classId = await owner.mutation(refs.createClass, {
    termId,
    name: 'Basic 6 A',
    level: 'Basic 6',
  });
  const learnerId = await owner.mutation(refs.addLearner, { classId, fullName: 'Ama Serwaa' });
  const outsider = await teacher(t, 'outsider');
  const clientIds = await t.run(async (ctx) => {
    const term = await ctx.db.get(termId as Id<'terms'>);
    const learner = await ctx.db.get(learnerId as Id<'learners'>);
    return {
      termClientId: term?.clientId ?? '',
      learnerClientId: learner?.clientId ?? '',
    };
  });
  return { owner, outsider, yearId, termId, classId, learnerId, ...clientIds };
}

async function addMember(
  t: Base,
  owner: ReturnType<Base['withIdentity']>,
  classId: string,
  subject: string,
  role: 'subject_teacher' | 'viewer',
  permissions: { view: boolean; enterMarks: boolean; edit: boolean; finalize: boolean },
) {
  const member = await teacher(t, subject);
  const invitationId = await owner.mutation(refs.invite, {
    classId,
    email: `${subject}@example.com`,
    role,
    permissions,
  });
  await member.mutation(refs.accept, { invitationId });
  return member;
}

const fields = {
  attendance: '90',
  outOf: '100',
  attitudeConduct: 'Good',
  interest: 'High',
  classTeacherRemarks: 'Well done.',
  promotedTo: 'Basic 7',
};

describe('official report backend', () => {
  it('saves single-record fields only for a class teacher', async () => {
    const t = convexTest(schema, modules);
    const { owner, outsider, classId, termId, learnerId } = await setup(t);
    await expect(
      outsider.mutation(refs.saveFields, {
        classId,
        termId,
        learnerId,
        fields,
        operationId: 'op1',
      }),
    ).rejects.toThrow();
    await owner.mutation(refs.saveFields, {
      classId,
      termId,
      learnerId,
      fields,
      operationId: 'op2',
    });
    const rows = await owner.query(refs.listFields, { classId, termId });
    expect(rows).toHaveLength(1);
    // Query responses use workspace client IDs for local hydration.
    expect(rows[0]).toMatchObject({
      fields: { classTeacherRemarks: 'Well done.' },
    });
    expect(typeof rows[0].classId).toBe('string');
    expect(typeof rows[0].learnerId).toBe('string');
  });

  it('rejects non-PNG or oversized signatures and keeps one active version', async () => {
    const t = convexTest(schema, modules);
    const { owner, outsider, classId } = await setup(t);
    await expect(
      outsider.mutation(refs.uploadSignature, {
        classId,
        dataUrl: pngDataUrl(600, 200),
        width: 600,
        height: 200,
        fileName: 'head.png',
      }),
    ).rejects.toThrow();
    await expect(
      owner.mutation(refs.uploadSignature, {
        classId,
        dataUrl: 'data:image/jpeg;base64,AAA',
        width: 600,
        height: 200,
        fileName: 'head.jpg',
      }),
    ).rejects.toThrow();
    // Correct prefix but not PNG bytes.
    await expect(
      owner.mutation(refs.uploadSignature, {
        classId,
        dataUrl: 'data:image/png;base64,AAA',
        width: 600,
        height: 200,
        fileName: 'head.png',
      }),
    ).rejects.toThrow();
    // Real PNG, but the declared size is a lie.
    await expect(
      owner.mutation(refs.uploadSignature, {
        classId,
        dataUrl: pngDataUrl(600, 200),
        width: 800,
        height: 200,
        fileName: 'head.png',
      }),
    ).rejects.toThrow();
    // Real PNG, but dimensions below the accepted minimum.
    await expect(
      owner.mutation(refs.uploadSignature, {
        classId,
        dataUrl: pngDataUrl(40, 40),
        width: 40,
        height: 40,
        fileName: 'head.png',
      }),
    ).rejects.toThrow();
    await owner.mutation(refs.uploadSignature, {
      classId,
      dataUrl: pngDataUrl(600, 200),
      width: 600,
      height: 200,
      fileName: 'head.png',
    });
    // Replacing without a reason is refused.
    await expect(
      owner.mutation(refs.uploadSignature, {
        classId,
        dataUrl: pngDataUrl(600, 200),
        width: 600,
        height: 200,
        fileName: 'head2.png',
      }),
    ).rejects.toThrow();
    await owner.mutation(refs.uploadSignature, {
      classId,
      dataUrl: pngDataUrl(600, 200),
      width: 600,
      height: 200,
      fileName: 'head2.png',
      reason: 'New Head Teacher',
    });
    const active = await owner.query(refs.activeSignature, { classId });
    expect(active).toMatchObject({ version: 2, active: true, replacedReason: 'New Head Teacher' });
  });

  it('stores frozen issued reports and creates a separate reissue', async () => {
    const t = convexTest(schema, modules);
    const { owner, outsider, classId, termId, learnerId, termClientId, learnerClientId } =
      await setup(t);
    const otherLearnerId = await owner.mutation(refs.addLearner, {
      classId,
      fullName: 'Kofi Mensah',
    });
    await owner.mutation(refs.uploadSignature, {
      classId,
      dataUrl: pngDataUrl(600, 200),
      width: 600,
      height: 200,
      fileName: 'head.png',
    });
    const snapshot = JSON.stringify({
      learner: { id: learnerClientId },
      term: { id: termClientId },
      templateVersion: 'kpcogede-report-a4-v1',
      badgeVersion: 'badge-v1',
      signatureVersion: '1',
      totals: 87,
    });
    const pdf = await pdfFixture('Original');
    const args = {
      classId,
      termId,
      learnerId,
      snapshotJson: snapshot,
      templateVersion: 'kpcogede-report-a4-v1',
      badgeVersion: 'badge-v1',
      signatureVersion: '1',
      pdfBase64: pdf.pdfBase64,
      pdfChecksum: pdf.pdfChecksum,
      operationId: 'issue-1',
    };
    await expect(outsider.mutation(refs.issue, args)).rejects.toThrow();
    await expect(owner.mutation(refs.issue, { ...args, signatureVersion: '99' })).rejects.toThrow();
    const first = await owner.mutation(refs.issue, args);
    expect(first.version).toBe(1);
    // The same operationId never creates a second version.
    const replay = await owner.mutation(refs.issue, args);
    expect(replay.duplicate).toBe(true);
    expect(replay.reportId).toBe(first.reportId);
    const revisedPdf = await pdfFixture('Revised');
    const second = await owner.mutation(refs.issue, {
      ...args,
      snapshotJson: JSON.stringify({
        learner: { id: learnerClientId },
        term: { id: termClientId },
        templateVersion: 'kpcogede-report-a4-v1',
        badgeVersion: 'badge-v1',
        signatureVersion: '1',
        totals: 90,
      }),
      pdfBase64: revisedPdf.pdfBase64,
      pdfChecksum: revisedPdf.pdfChecksum,
      previousReportId: first.reportId,
      reason: 'Corrected remarks',
      operationId: 'issue-2',
    });
    expect(second.version).toBe(2);
    const rows = await owner.query(refs.issued, { classId, termId, learnerId });
    expect(rows.map((row: { version: number }) => row.version)).toEqual([1, 2]);
    const original = await owner.query(refs.issuedById, { reportId: first.reportId });
    expect(original).toMatchObject({ snapshotJson: snapshot, signatureVersion: '1' });
    // The original immutable PDF must still be the exact bytes issued first.
    const originalArtifact = await owner.query(refs.artifact, { reportId: first.reportId });
    const originalBytes = originalArtifact.chunks
      .slice()
      .sort((a: { chunkIndex: number }, b: { chunkIndex: number }) => a.chunkIndex - b.chunkIndex)
      .map((chunk: { data: string }) => atob(chunk.data))
      .join('');
    expect(originalBytes).toBe(atob(pdf.pdfBase64));
    expect(originalArtifact.checksum).toBe(pdf.pdfChecksum);
    await expect(
      owner.mutation(refs.storePdf, {
        reportId: first.reportId,
        pdfBase64: revisedPdf.pdfBase64,
        pdfChecksum: revisedPdf.pdfChecksum,
      }),
    ).rejects.toThrow(/already has an immutable PDF/i);
    await expect(
      owner.mutation(refs.issue, {
        ...args,
        previousReportId: first.reportId,
        operationId: 'issue-3',
      }),
    ).rejects.toThrow();
    // A reissue must reference a report of the same class, term and learner.
    await expect(
      owner.mutation(refs.issue, {
        ...args,
        learnerId: otherLearnerId,
        previousReportId: first.reportId,
        reason: 'Wrong learner',
        operationId: 'issue-4',
      }),
    ).rejects.toThrow();
  });

  it('requires the real PDF artifact and rejects tampered or missing checksums', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, termId, learnerId, termClientId, learnerClientId } = await setup(t);
    await owner.mutation(refs.uploadSignature, {
      classId,
      dataUrl: pngDataUrl(600, 200),
      width: 600,
      height: 200,
      fileName: 'head.png',
    });
    const pdf = await pdfFixture('Valid');
    const base = {
      classId,
      termId,
      learnerId,
      snapshotJson: JSON.stringify({
        learner: { id: learnerClientId },
        term: { id: termClientId },
        templateVersion: 'v1',
        badgeVersion: 'b1',
        signatureVersion: '1',
      }),
      templateVersion: 'v1',
      badgeVersion: 'b1',
      signatureVersion: '1',
      operationId: 'pdf-check-1',
    };
    await expect(
      owner.mutation(refs.issue, {
        ...base,
        pdfBase64: pdf.pdfBase64,
        pdfChecksum: '0'.repeat(64),
      }),
    ).rejects.toThrow(/checksum/i);
    const notPdf = bytesToBase64(new TextEncoder().encode('not a pdf'));
    await expect(
      owner.mutation(refs.issue, {
        ...base,
        pdfBase64: notPdf,
        pdfChecksum: await checksumOfBase64(notPdf),
      }),
    ).rejects.toThrow(/PDF/i);
    const issued = await owner.mutation(refs.issue, {
      ...base,
      pdfBase64: pdf.pdfBase64,
      pdfChecksum: pdf.pdfChecksum,
    });
    expect(issued.hasPdf).toBe(true);
    await expect(owner.query(refs.artifact, { reportId: issued.reportId })).resolves.toMatchObject({
      byteLength: atob(pdf.pdfBase64).length,
      checksum: pdf.pdfChecksum,
    });
  });

  it('serves authorised paginated issued reports and restricts reads to class scope', async () => {
    const t = convexTest(schema, modules);
    const { owner, outsider, classId, termId, learnerId, termClientId, learnerClientId } =
      await setup(t);
    const secondLearner = await owner.mutation(refs.addLearner, {
      classId,
      fullName: 'Kofi Mensah',
    });
    const learnerRows = (await owner.query(refs.listLearners, { classId })) as {
      clientId: string;
      _id: string;
    }[];
    const secondLearnerClientId =
      learnerRows.find((row) => String(row._id) === String(secondLearner))?.clientId ?? '';
    await owner.mutation(refs.uploadSignature, {
      classId,
      dataUrl: pngDataUrl(600, 200),
      width: 600,
      height: 200,
      fileName: 'head.png',
    });
    const pdf = await pdfFixture('Paged');
    for (const [index, target] of [learnerId, secondLearner].entries()) {
      await owner.mutation(refs.issue, {
        classId,
        termId,
        learnerId: target,
        snapshotJson: JSON.stringify({
          learner: { id: index === 0 ? learnerClientId : secondLearnerClientId },
          term: { id: termClientId },
          templateVersion: 'v1',
          badgeVersion: 'b1',
          signatureVersion: '1',
        }),
        templateVersion: 'v1',
        badgeVersion: 'b1',
        signatureVersion: '1',
        pdfBase64: pdf.pdfBase64,
        pdfChecksum: pdf.pdfChecksum,
        operationId: `page-${index}`,
      });
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 10; guard += 1) {
      const page: { rows: { reportId: string }[]; continueCursor: string; isDone: boolean } =
        await owner.query(refs.issuedPage, { classId, termId, cursor, limit: 1 });
      for (const row of page.rows as { reportId: string }[]) seen.push(row.reportId);
      if (page.isDone) break;
      cursor = page.continueCursor;
    }
    expect(seen).toHaveLength(2);
    expect(new Set(seen).size).toBe(2);
    await expect(outsider.query(refs.issuedPage, { classId, termId })).rejects.toThrow();
    const one = await owner.query(refs.issuedById, { reportId: seen[0]! });
    await expect(outsider.query(refs.artifact, { reportId: one.reportId })).rejects.toThrow();
  });

  it('rejects report writes from Subject Teachers and viewers while allowing authorised reads', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, termId, learnerId, termClientId, learnerClientId } = await setup(t);
    await owner.mutation(refs.uploadSignature, {
      classId,
      dataUrl: pngDataUrl(600, 200),
      width: 600,
      height: 200,
      fileName: 'head.png',
    });
    const pdf = await pdfFixture('Role');
    const subjectTeacher = await addMember(
      t,
      owner,
      classId,
      'subject-teacher',
      'subject_teacher',
      {
        view: true,
        enterMarks: true,
        edit: false,
        finalize: false,
      },
    );
    const viewer = await addMember(t, owner, classId, 'viewer-only', 'viewer', {
      view: true,
      enterMarks: false,
      edit: false,
      finalize: false,
    });
    const snapshotJson = JSON.stringify({
      learner: { id: learnerClientId },
      term: { id: termClientId },
      templateVersion: 'v1',
      badgeVersion: 'b1',
      signatureVersion: '1',
    });
    for (const [actor, suffix] of [
      [subjectTeacher, 'st'],
      [viewer, 'v'],
    ] as const) {
      await expect(
        actor.mutation(refs.saveFields, {
          classId,
          termId,
          learnerId,
          fields,
          operationId: `denied-fields-${suffix}`,
        }),
      ).rejects.toThrow();
      await expect(
        actor.mutation(refs.uploadSignature, {
          classId,
          dataUrl: pngDataUrl(600, 200),
          width: 600,
          height: 200,
          fileName: 'denied.png',
          reason: 'Denied',
        }),
      ).rejects.toThrow();
      await expect(
        actor.mutation(refs.issue, {
          classId,
          termId,
          learnerId,
          snapshotJson,
          templateVersion: 'v1',
          badgeVersion: 'b1',
          signatureVersion: '1',
          pdfBase64: pdf.pdfBase64,
          pdfChecksum: pdf.pdfChecksum,
          operationId: `denied-issue-${suffix}`,
        }),
      ).rejects.toThrow();
      await expect(actor.query(refs.listFields, { classId, termId })).resolves.toBeDefined();
    }
  });

  it('enforces authoritative subject permissions for SBA import and records attribution', async () => {
    const t = convexTest(schema, modules);
    const { owner, outsider, classId } = await setup(t);
    const assignedSubject = await owner.mutation(refs.createSubject, { classId, name: 'MATHS' });
    const otherSubject = await owner.mutation(refs.createSubject, { classId, name: 'SCIENCE' });
    const subjectTeacher = await addMember(t, owner, classId, 'sba-teacher', 'subject_teacher', {
      view: true,
      enterMarks: true,
      edit: false,
      finalize: false,
    });
    const viewer = await addMember(t, owner, classId, 'sba-viewer', 'viewer', {
      view: true,
      enterMarks: false,
      edit: false,
      finalize: false,
    });
    const teacherUserId = (await subjectTeacher.query(refs.me, {}))!.userId as string;
    await owner.mutation(refs.assignTeacher, {
      subjectId: assignedSubject,
      teacherUserId,
      canEnterMarks: true,
      canFinalize: false,
    });
    const importArgs = {
      classId,
      subjectId: assignedSubject,
      preparedByName: 'Prepared Teacher',
      onBehalfOf: 'Assisted Teacher',
      countsJson: JSON.stringify({ imported: 2 }),
      operationId: 'sba-import-1',
    };
    await expect(subjectTeacher.mutation(refs.recordImport, importArgs)).resolves.toMatchObject({
      duplicate: false,
    });
    await expect(subjectTeacher.mutation(refs.recordImport, importArgs)).resolves.toMatchObject({
      duplicate: true,
    });
    await expect(
      subjectTeacher.mutation(refs.recordImport, {
        ...importArgs,
        subjectId: otherSubject,
        operationId: 'sba-import-2',
      }),
    ).rejects.toThrow(/not assigned/i);
    await expect(
      viewer.mutation(refs.recordImport, { ...importArgs, operationId: 'sba-import-3' }),
    ).rejects.toThrow();
    await expect(
      outsider.mutation(refs.recordImport, { ...importArgs, operationId: 'sba-import-4' }),
    ).rejects.toThrow();
    await expect(
      owner.mutation(refs.recordImport, {
        ...importArgs,
        subjectId: otherSubject,
        operationId: 'sba-import-owner',
      }),
    ).resolves.toMatchObject({ duplicate: false });
    const audit = await t.run(async (ctx) => {
      const rows = await ctx.db.query('auditRecords').collect();
      return rows.filter((row) => row.action === 'import.sba');
    });
    const stored = audit.find((row) => row.operationId === 'sba-import-1');
    expect(stored).toBeTruthy();
    expect(JSON.parse(stored!.detailsJson!)).toMatchObject({
      uploadedBy: 'sba-teacher',
      uploaderName: 'sba-teacher',
      uploaderEmail: 'sba-teacher@example.com',
      preparedBy: 'Prepared Teacher',
      onBehalfOf: 'Assisted Teacher',
    });
  });

  it('keeps admission numbers optional, unique in the class and available to the workspace pull', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId } = await setup(t);
    const first = await owner.mutation(refs.addLearner, {
      classId,
      fullName: 'Admission One',
      admissionNumber: 'SYN-001',
    });
    await expect(
      owner.mutation(refs.addLearner, {
        classId,
        fullName: 'Admission Peek',
        admissionNumber: ' syn-001 ',
      }),
    ).rejects.toThrow(/admission number/i);
    await owner.mutation(refs.updateLearner, { learnerId: first, admissionNumber: 'SYN-010' });
    const second = await owner.mutation(refs.addLearner, { classId, fullName: 'Admission Two' });
    await expect(
      owner.mutation(refs.updateLearner, { learnerId: second, admissionNumber: 'syn-010' }),
    ).rejects.toThrow(/admission number/i);
    const learners = await owner.query(refs.listLearners, { classId });
    expect(learners.find((row: { _id: string }) => row._id === first)?.admissionNumber).toBe(
      'SYN-010',
    );
    expect(learners.find((row: { _id: string }) => row._id === second)?.admissionNumber).toBe(
      undefined,
    );
  });
  it('rejects a missing base timestamp and requires the active signature with linked snapshot metadata', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, termId, learnerId, termClientId, learnerClientId } = await setup(t);
    const first = await owner.mutation(refs.saveFields, {
      classId,
      termId,
      learnerId,
      fields,
      operationId: 'base-required-1',
    });
    await expect(
      owner.mutation(refs.saveFields, {
        classId,
        termId,
        learnerId,
        fields: { ...fields, classTeacherRemarks: 'No base supplied' },
        operationId: 'base-required-2',
      }),
    ).rejects.toThrow(/changed on another device/i);
    await owner.mutation(refs.saveFields, {
      classId,
      termId,
      learnerId,
      fields: { ...fields, classTeacherRemarks: 'Based on current cloud value' },
      baseUpdatedAt: first.savedAt,
      operationId: 'base-required-3',
    });

    const png = pngDataUrl(600, 200);
    await owner.mutation(refs.uploadSignature, {
      classId,
      dataUrl: png,
      width: 600,
      height: 200,
      fileName: 'head-v1.png',
    });
    await owner.mutation(refs.uploadSignature, {
      classId,
      dataUrl: png,
      width: 600,
      height: 200,
      fileName: 'head-v2.png',
      reason: 'New Head Teacher',
    });
    const pdf = await pdfFixture('Linked');
    const snapshotFor = (overrides: Record<string, unknown> = {}) =>
      JSON.stringify({
        learner: { id: learnerClientId },
        term: { id: termClientId },
        templateVersion: 'v1',
        badgeVersion: 'b1',
        signatureVersion: '2',
        ...overrides,
      });
    const base = {
      classId,
      termId,
      learnerId,
      templateVersion: 'v1',
      badgeVersion: 'b1',
      pdfBase64: pdf.pdfBase64,
      pdfChecksum: pdf.pdfChecksum,
    };
    await expect(
      owner.mutation(refs.issue, {
        ...base,
        signatureVersion: '1',
        snapshotJson: snapshotFor({ signatureVersion: '1' }),
        operationId: 'link-inactive-sig',
      }),
    ).rejects.toThrow(/active Head Teacher signature/i);
    await expect(
      owner.mutation(refs.issue, {
        ...base,
        signatureVersion: '2',
        snapshotJson: snapshotFor({ learner: { id: 'another-learner' } }),
        operationId: 'link-wrong-learner',
      }),
    ).rejects.toThrow(/selected learner/i);
    await expect(
      owner.mutation(refs.issue, {
        ...base,
        signatureVersion: '2',
        snapshotJson: snapshotFor({ term: { id: 'another-term' } }),
        operationId: 'link-wrong-term',
      }),
    ).rejects.toThrow(/selected term/i);
    await expect(
      owner.mutation(refs.issue, {
        ...base,
        signatureVersion: '2',
        snapshotJson: snapshotFor({ templateVersion: 'v9' }),
        operationId: 'link-wrong-template',
      }),
    ).rejects.toThrow(/template version/i);
    await expect(
      owner.mutation(refs.issue, {
        ...base,
        signatureVersion: '2',
        snapshotJson: snapshotFor({ badgeVersion: 'b9' }),
        operationId: 'link-wrong-badge',
      }),
    ).rejects.toThrow(/badge version/i);
    await expect(
      owner.mutation(refs.issue, {
        ...base,
        templateVersion: 'v1',
        badgeVersion: 'b1',
        signatureVersion: '2',
        snapshotJson: snapshotFor(),
        operationId: 'link-valid',
      }),
    ).resolves.toMatchObject({ version: 1, hasPdf: true });
  });

  it('guards restored report-field changes against newer cloud records', async () => {
    const t = convexTest(schema, modules);
    const { owner, classId, termId, learnerId } = await setup(t);
    const first = await owner.mutation(refs.saveFields, {
      classId,
      termId,
      learnerId,
      fields: { ...fields, classTeacherRemarks: 'First cloud value' },
      operationId: 'base-op-1',
    });
    expect(first.changedFields).toContain('classTeacherRemarks');
    // A stale base (for example a restored pending operation from an older
    // device) must not overwrite the newer cloud value.
    await expect(
      owner.mutation(refs.saveFields, {
        classId,
        termId,
        learnerId,
        fields: { ...fields, classTeacherRemarks: 'Stale restored value' },
        baseUpdatedAt: '2020-01-01T00:00:00.000Z',
        operationId: 'stale-op-2',
      }),
    ).rejects.toThrow(/changed on another device/i);
    // Replaying the original operation id stays idempotent even with a stale base.
    const replay = await owner.mutation(refs.saveFields, {
      classId,
      termId,
      learnerId,
      fields: { ...fields, classTeacherRemarks: 'First cloud value' },
      baseUpdatedAt: '2020-01-01T00:00:00.000Z',
      operationId: 'base-op-1',
    });
    expect(replay.duplicate).toBe(true);
    // Re-editing from the acknowledged timestamp succeeds and audits changed fields.
    await owner.mutation(refs.saveFields, {
      classId,
      termId,
      learnerId,
      fields: { ...fields, classTeacherRemarks: 'Second cloud value' },
      baseUpdatedAt: first.savedAt,
      operationId: 'base-op-3',
    });
    const audit = await t.run(async (ctx) => {
      const rows = await ctx.db.query('auditRecords').collect();
      return rows.filter((row) => row.action === 'report.fields.save');
    });
    expect(audit).toHaveLength(2);
    expect(audit.every((row) => row.actorUserId)).toBe(true);
    expect(audit.some((row) => row.changedFields?.includes('classTeacherRemarks'))).toBe(true);
    expect(audit.some((row) => typeof row.at === 'string' && row.at.length > 0)).toBe(true);
  });
});
