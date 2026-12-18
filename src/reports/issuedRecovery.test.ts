import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type {
  CloudIssuedReport,
  CloudIssuedReportArtifact,
  ReportSyncGateway,
} from '../cloud/reportGateway';
import {
  addIssuedReport,
  clearIssuedReports,
  getIssuedReport,
  listIssuedReports,
  type IssuedReportRecord,
} from '../offline/reportDb';
import {
  artifactToBytes,
  restoreIssuedReportsFromCloud,
  verifyArtifactBytes,
} from './issuedRecovery';
import { bytesToBase64, sha256Hex } from './pdf';

const bytes = new TextEncoder().encode(
  '%PDF-1.4\n3 0 obj\n<< /Type /Page /MediaBox [0 0 595.28 841.89] >>\nendobj\n%%EOF\n',
);
const pdfBase64 = bytesToBase64(bytes);

function gateway(
  rows: CloudIssuedReport[],
  artifacts: Record<string, CloudIssuedReportArtifact>,
  overrides: Partial<ReportSyncGateway> = {},
  pageLimit = 50,
): ReportSyncGateway {
  return {
    configured: true,
    saveFields: async () => ({ savedAt: '' }),
    uploadSignature: async () => ({ version: 1, uploadedAt: '' }),
    issue: async () => ({ reportId: '', version: 1, checksum: '', issuedAt: '' }),
    storeIssuedPdf: async () => ({ storedAt: '' }),
    async listIssuedReportsPage(args) {
      const start = args.cursor ? Number(args.cursor) : 0;
      const limit = Math.min(args.limit ?? 50, pageLimit);
      const pageRows = rows.slice(start, start + limit);
      const next = start + limit;
      return {
        rows: pageRows,
        continueCursor: next < rows.length ? String(next) : '',
        isDone: next >= rows.length,
      };
    },
    issuedReportArtifact: async (reportId) => {
      const artifact = artifacts[reportId];
      if (!artifact) throw new Error('artifact missing');
      return artifact;
    },
    listReportFields: async () => [],
    listHeadSignatures: async () => [],
    recordSbaImport: async () => ({ recordedAt: '', duplicate: false }),
    ...overrides,
  };
}

async function cloudRow(overrides: Partial<CloudIssuedReport> = {}): Promise<CloudIssuedReport> {
  const snapshotJson = JSON.stringify({
    learner: 'Ama Serwaa',
    templateVersion: 'kpcogede-report-a4-v1',
    badgeVersion: 'badge-transparent-v1',
    signatureVersion: '2',
  });
  return {
    reportId: 'report_original',
    version: 1,
    classId: 'class_1',
    termId: 'term_1',
    learnerId: 'learner_1',
    snapshotJson,
    checksum: await sha256Hex(snapshotJson),
    templateVersion: 'kpcogede-report-a4-v1',
    badgeVersion: 'badge-transparent-v1',
    signatureVersion: '2',
    issuedBy: 'School Records',
    issuedAt: '2026-12-17T10:00:00.000Z',
    hasPdf: true,
    ...overrides,
  };
}

function artifactFor(data: Uint8Array, checksum: string, split = 2): CloudIssuedReportArtifact {
  const chunks: { chunkIndex: number; data: string }[] = [];
  const size = Math.ceil(data.length / split);
  for (let offset = 0, index = 0; offset < data.length; offset += size, index += 1) {
    chunks.push({ chunkIndex: index, data: bytesToBase64(data.slice(offset, offset + size)) });
  }
  return {
    reportId: 'report_original',
    mimeType: 'application/pdf',
    byteLength: data.length,
    checksum,
    chunks,
  };
}

beforeEach(async () => {
  await clearIssuedReports();
});

describe('issued report cross-device recovery', () => {
  it('restores metadata and the exact original PDF after the local store is empty', async () => {
    const checksum = await sha256Hex(bytes);
    const row = await cloudRow();
    const artifact = artifactFor(bytes, checksum);
    // The original device's local copy existed before it was lost.
    const original: IssuedReportRecord = {
      ...row,
      pdfBase64,
      pdfChecksum: checksum,
      hasPdf: true,
    };
    await addIssuedReport(original);
    expect(await getIssuedReport(row.reportId)).not.toBeNull();

    // Simulate a new device / cleared browser storage.
    await clearIssuedReports();
    expect(await listIssuedReports('class_1')).toHaveLength(0);

    const summary = await restoreIssuedReportsFromCloud(
      gateway([row], { [row.reportId]: artifact }),
      {
        classId: 'class_1',
        termId: 'term_1',
        learnerId: 'learner_1',
      },
    );
    expect(summary).toMatchObject({ cloudRows: 1, restored: 1, pages: 1 });
    const restored = (await getIssuedReport(row.reportId))!;
    expect(restored).toMatchObject({
      reportId: row.reportId,
      snapshotJson: row.snapshotJson,
      checksum: row.checksum,
      templateVersion: 'kpcogede-report-a4-v1',
      badgeVersion: 'badge-transparent-v1',
      signatureVersion: '2',
      pdfChecksum: checksum,
      hasPdf: true,
    });
    // Reopening/printing uses the exact original bytes, and checksum verifies.
    expect(restored.pdfBase64).toBe(pdfBase64);
    const reopenedBytes = Uint8Array.from(atob(restored.pdfBase64!), (char) => char.charCodeAt(0));
    expect(Array.from(reopenedBytes)).toEqual(Array.from(bytes));
    await expect(
      verifyArtifactBytes(reopenedBytes, restored.pdfChecksum!),
    ).resolves.toBeUndefined();
    expect((await sha256Hex(restored.snapshotJson)) === restored.checksum).toBe(true);
  });

  it('is idempotent on repeated restoration and attaches a missing PDF to an existing record', async () => {
    const checksum = await sha256Hex(bytes);
    const row = await cloudRow();
    const artifact = artifactFor(bytes, checksum);
    await addIssuedReport({
      ...row,
      hasPdf: false,
    });
    const first = await restoreIssuedReportsFromCloud(
      gateway([row], { [row.reportId]: artifact }),
      {
        classId: 'class_1',
      },
    );
    expect(first.restored).toBe(1);
    expect((await getIssuedReport(row.reportId))?.pdfBase64).toBe(pdfBase64);
    const second = await restoreIssuedReportsFromCloud(
      gateway([row], { [row.reportId]: artifact }),
      { classId: 'class_1' },
    );
    expect(second.restored).toBe(0);
    expect(second.alreadyPresent).toBe(1);
    expect(await listIssuedReports('class_1')).toHaveLength(1);
  });

  it('paginates all cloud pages and preserves issue/reissue history', async () => {
    const checksum = await sha256Hex(bytes);
    const first = await cloudRow();
    const second = await cloudRow({
      reportId: 'report_reissue',
      version: 2,
      previousReportId: first.reportId,
      reason: 'Corrected remarks',
      snapshotJson: JSON.stringify({ learner: 'Ama Serwaa', version: 2 }),
    });
    second.checksum = await sha256Hex(second.snapshotJson);
    const artifacts = {
      [first.reportId]: artifactFor(bytes, checksum),
      [second.reportId]: { ...artifactFor(bytes, checksum), reportId: second.reportId },
    };
    const summary = await restoreIssuedReportsFromCloud(
      gateway([first, second], artifacts, {}, 1),
      { classId: 'class_1' },
    );
    expect(summary).toMatchObject({ cloudRows: 2, restored: 2, pages: 2 });
    const rows = await listIssuedReports('class_1');
    expect(rows.map((entry) => entry.version)).toEqual([1, 2]);
    expect(rows[1]?.previousReportId).toBe(first.reportId);
    expect(rows[1]?.reason).toBe('Corrected remarks');
  });

  it('rejects tampered snapshots and artifacts without overwriting local records', async () => {
    const checksum = await sha256Hex(bytes);
    const row = await cloudRow();
    const artifact = artifactFor(bytes, checksum);
    await expect(
      restoreIssuedReportsFromCloud(
        gateway([{ ...row, snapshotJson: '{"tampered":true}' }], { [row.reportId]: artifact }),
        { classId: 'class_1' },
      ),
    ).rejects.toThrow(/checksum/i);
    expect(await listIssuedReports('class_1')).toHaveLength(0);

    await expect(
      restoreIssuedReportsFromCloud(
        gateway([row], {
          [row.reportId]: { ...artifact, checksum: 'f'.repeat(64) },
        }),
        { classId: 'class_1' },
      ),
    ).rejects.toThrow(/checksum/i);
    expect(await listIssuedReports('class_1')).toHaveLength(0);

    // Different immutable content already on the device is never overwritten.
    await addIssuedReport({
      ...row,
      checksum: await sha256Hex('{"different":true}'),
      snapshotJson: '{"different":true}',
      pdfBase64,
      pdfChecksum: checksum,
      hasPdf: true,
    });
    await expect(
      restoreIssuedReportsFromCloud(gateway([row], { [row.reportId]: artifact }), {
        classId: 'class_1',
      }),
    ).rejects.toThrow(/conflicts with the local immutable record/i);
    expect((await getIssuedReport(row.reportId))?.snapshotJson).toBe('{"different":true}');
  });

  it('replaces a redacted recovery-export placeholder with the authoritative cloud record', async () => {
    const checksum = await sha256Hex(bytes);
    const row = await cloudRow();
    const artifact = artifactFor(bytes, checksum);
    await addIssuedReport({
      ...row,
      snapshotJson: JSON.stringify({ learner: 'Ama Serwaa', signature: null }),
      checksum: await sha256Hex(JSON.stringify({ learner: 'Ama Serwaa', signature: null })),
      snapshotRedacted: true,
      hasPdf: false,
    });
    const summary = await restoreIssuedReportsFromCloud(
      gateway([row], { [row.reportId]: artifact }),
      { classId: 'class_1' },
    );
    expect(summary).toMatchObject({ cloudRows: 1, restored: 1 });
    const restored = (await getIssuedReport(row.reportId))!;
    expect(restored).toMatchObject({
      snapshotJson: row.snapshotJson,
      checksum: row.checksum,
      pdfChecksum: checksum,
      hasPdf: true,
    });
    expect(restored.snapshotRedacted).toBeUndefined();
  });

  it('records metadata-only rows without fabricating a PDF', async () => {
    const row = await cloudRow({ hasPdf: false });
    const summary = await restoreIssuedReportsFromCloud(gateway([row], {}), { classId: 'class_1' });
    expect(summary).toMatchObject({ restored: 1, withoutPdf: 1 });
    const restored = (await getIssuedReport(row.reportId))!;
    expect(restored.hasPdf).toBe(false);
    expect(restored.pdfBase64).toBeUndefined();
  });

  it('validates chunked artifact bytes and rejects incomplete data', async () => {
    const checksum = await sha256Hex(bytes);
    const artifact = artifactFor(bytes, checksum, 3);
    expect(Array.from(artifactToBytes(artifact))).toEqual(Array.from(bytes));
    expect(() => artifactToBytes({ ...artifact, byteLength: bytes.length + 1 })).toThrow(
      /incomplete/i,
    );
    const damaged = {
      ...artifact,
      chunks: artifact.chunks.map((chunk, index) =>
        index === 0 ? { ...chunk, data: bytesToBase64(new Uint8Array([0, 0])) } : chunk,
      ),
    };
    expect(() => artifactToBytes(damaged)).toThrow(/damaged|incomplete/i);
  });
});
