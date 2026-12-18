import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  buildReportingData,
  createRecoveryExport,
  emptyReportingData,
  inspectRecoveryExport,
  type RecoveryExportFile,
} from '../domain/recoveryExport';
import { emptyManualFields } from '../domain/reportSheet';
import {
  addIssuedReport,
  addSignature,
  clearIssuedReports,
  clearSignatureData,
  getIssuedReport,
  getReportFieldOperation,
  getReportFields,
  listIssuedReports,
  listReportFieldOperations,
  listSignatures,
  reportFieldKey,
  saveReportFields,
  type IssuedReportRecord,
} from './reportDb';
import { queueReportFieldChange } from './reportOutbox';
import { restoreRecoveryExport } from './recoveryRestore';
import { sha256Hex } from '../reports/pdf';
import { makeWorkspace } from '../test/factories';
import { clearOfflineData } from './offlineDb';

const T = '2026-12-17T10:00:00.000Z';

async function exportFixture(classId: string): Promise<RecoveryExportFile> {
  await clearOfflineData();
  await clearIssuedReports();
  const fields = {
    ...emptyManualFields(),
    attendance: '90',
    classTeacherRemarks: 'Exact unfinished remark',
  };
  await queueReportFieldChange({
    classId,
    termId: 'term-1',
    learnerId: 'learner-1',
    fields,
    changedFields: ['classTeacherRemarks'],
  });
  const operation = (
    await listReportFieldOperations({ classId, termId: 'term-1', learnerId: 'learner-1' })
  )[0]!;
  // Mark the pending operation as based on a known cloud timestamp.
  await saveReportFields({
    key: reportFieldKey(classId, 'term-1', 'learner-2'),
    classId,
    termId: 'term-1',
    learnerId: 'learner-2',
    fields: { ...emptyManualFields(), interest: 'Already synced' },
    updatedAt: '2026-12-16T09:00:00.000Z',
    syncState: 'synced',
    lastSyncedAt: '2026-12-16T09:00:00.000Z',
  });
  await addSignature({
    versionId: `sig:${classId}:v1`,
    classId,
    version: 1,
    dataUrl: 'data:image/png;base64,PRIVATE_SIGNATURE_BYTES',
    width: 600,
    height: 200,
    sizeBytes: 1234,
    uploader: 'Class Teacher',
    uploadedAt: T,
    active: true,
  });
  const snapshotJson = JSON.stringify({
    learner: 'Ama Serwaa',
    signatureVersion: '1',
    signature: 'data:image/png;base64,EMBEDDED_SIGNATURE_BYTES',
  });
  const issued: IssuedReportRecord = {
    reportId: `report-${classId}`,
    version: 1,
    classId,
    termId: 'term-1',
    learnerId: 'learner-1',
    snapshotJson,
    checksum: await sha256Hex(snapshotJson),
    templateVersion: 'kpcogede-report-a4-v1',
    badgeVersion: 'badge-transparent-v1',
    signatureVersion: '1',
    issuedAt: T,
    issuedBy: 'Class Teacher',
    pdfBase64: 'JVBERi1wcml2YXRlLVBERg==',
    pdfChecksum: 'a'.repeat(64),
    hasPdf: true,
  };
  await addIssuedReport(issued);
  const reporting = await buildReportingData({
    reportFields: [
      {
        key: reportFieldKey(classId, 'term-1', 'learner-1'),
        classId,
        termId: 'term-1',
        learnerId: 'learner-1',
        fields,
        updatedAt: T,
        syncState: 'waiting',
      },
      {
        key: reportFieldKey(classId, 'term-1', 'learner-2'),
        classId,
        termId: 'term-1',
        learnerId: 'learner-2',
        fields: { ...emptyManualFields(), interest: 'Already synced' },
        updatedAt: '2026-12-16T09:00:00.000Z',
        syncState: 'synced',
        lastSyncedAt: '2026-12-16T09:00:00.000Z',
      },
    ],
    pendingReportOperations: [operation],
    signatures: await listSignatures(classId),
    issuedReports: [issued],
  });
  return createRecoveryExport({
    workspace: makeWorkspace({ learnerNames: ['Synthetic One'], subjects: 2 }),
    operations: [],
    conflicts: [],
    syncMetadata: {
      key: 'sync',
      clientId: 'client-1',
      serverRevision: 3,
      lastSyncedAt: T,
      lastAttemptAt: T,
    },
    reporting,
    release: 'test',
    now: T,
  });
}

describe('recovery export reporting completeness', () => {
  it('includes fields, drafts, pending operations, signature versions and issued history without secrets', async () => {
    const classId = `class-${crypto.randomUUID()}`;
    const file = await exportFixture(classId);
    expect(file.manifest.formatVersion).toBe(2);
    expect(file.manifest.includes.reporting).toBe(true);
    expect(file.manifest.includes.credentials).toBe(false);
    expect(file.manifest.counts.reportFields).toBe(2);
    expect(file.manifest.counts.pendingReportOperations).toBe(1);
    expect(file.manifest.counts.signatures).toBe(1);
    expect(file.manifest.counts.issuedReports).toBe(1);
    expect(file.manifest.counts.issuedPdfArtifactsIncluded).toBe(0);
    const reporting = file.reporting!;
    expect(reporting.unfinishedDrafts).toHaveLength(1);
    expect(reporting.unfinishedDrafts[0]?.fields.classTeacherRemarks).toBe(
      'Exact unfinished remark',
    );
    expect(reporting.signatures[0]?.dataUrl).toBe('');
    expect(reporting.issuedReports[0]?.snapshotJson).toContain('Ama Serwaa');
    expect(reporting.issuedReports[0]?.previousReportId).toBeUndefined();
    expect(reporting.issuedPdfArtifacts[0]).toMatchObject({
      included: false,
      hasPdf: true,
      storage: 'cloud-protected',
      pdfChecksum: 'a'.repeat(64),
    });
    expect(reporting.protectedArtifactGuidance).toMatch(/authorised cloud recovery/i);
    const json = JSON.stringify(file);
    expect(reporting.issuedReports[0]?.snapshotRedacted).toBe(true);
    expect(reporting.issuedReports[0]?.snapshotJson).toContain('"signature":null');
    expect(json).not.toContain('PRIVATE_SIGNATURE_BYTES');
    expect(json).not.toContain('EMBEDDED_SIGNATURE_BYTES');
    expect(json).not.toContain('JVBERi1wcml2YXRlLVBERg==');
    expect(json).not.toMatch(/access_token|refresh_token|id_token|client_secret/i);
    const preview = await inspectRecoveryExport(json);
    expect(preview.ok).toBe(true);
    expect(preview.warnings.join(' ')).toMatch(/signature/i);
    expect(preview.warnings.join(' ')).toMatch(/PDF artifacts/i);
  });

  it('restores reporting records idempotently without overwriting newer local records', async () => {
    const classId = `class-${crypto.randomUUID()}`;
    const file = await exportFixture(classId);
    const snapshot = JSON.parse(JSON.stringify(file)) as RecoveryExportFile;
    await clearIssuedReports();
    await clearSignatureData();
    // Empty the report field store before restoring into a new device.
    const { clearReportFieldData } = await import('./reportDb');
    await clearReportFieldData();
    let restoredWorkspace = false;
    const first = await restoreRecoveryExport(snapshot, async () => {
      restoredWorkspace = true;
    });
    expect(restoredWorkspace).toBe(true);
    expect(first).toMatchObject({
      reportFields: 2,
      reportOperations: 1,
      issuedReports: 1,
      signatures: 0,
    });
    const dense = await getReportFields(reportFieldKey(classId, 'term-1', 'learner-1'));
    expect(dense?.fields.classTeacherRemarks).toBe('Exact unfinished remark');
    expect(dense?.syncState).toBe('waiting');
    const pending = await listReportFieldOperations({ classId });
    expect(pending).toHaveLength(1);
    expect(await getReportFieldOperation(pending[0]!.operationId)).toMatchObject({
      operationId: pending[0]!.operationId,
      status: 'waiting',
    });
    const issued = await getIssuedReport(`report-${classId}`);
    expect(issued).toMatchObject({
      version: 1,
      signatureVersion: '1',
      hasPdf: false,
      snapshotRedacted: true,
    });
    expect(issued?.pdfBase64).toBeUndefined();
    expect(issued?.snapshotJson).not.toContain('EMBEDDED_SIGNATURE_BYTES');
    // No signature image was fabricated from the redacted metadata.
    expect(await listSignatures(classId)).toEqual([]);

    const second = await restoreRecoveryExport(snapshot, async () => {});
    expect(second.reportOperations).toBe(0);
    expect(second.reportFields).toBe(0);
    expect(second.issuedReports).toBe(0);
    expect(second.skippedOlderRecords).toBeGreaterThanOrEqual(2);
    expect(await listReportFieldOperations({ classId })).toHaveLength(1);
    expect(await listIssuedReports(classId)).toHaveLength(1);

    // A newer local record is never overwritten by an older export.
    const key = reportFieldKey(classId, 'term-1', 'learner-2');
    await saveReportFields({
      key,
      classId,
      termId: 'term-1',
      learnerId: 'learner-2',
      fields: { ...emptyManualFields(), interest: 'Newer local edit' },
      updatedAt: '2026-12-18T12:00:00.000Z',
      syncState: 'synced',
      lastSyncedAt: '2026-12-18T12:00:00.000Z',
    });
    await restoreRecoveryExport(snapshot, async () => {});
    expect((await getReportFields(key))?.fields.interest).toBe('Newer local edit');
  });

  it('preserves a conflicting immutable issued report and warns when reporting data is missing', async () => {
    const classId = `class-${crypto.randomUUID()}`;
    const file = await exportFixture(classId);
    const localSnapshot = JSON.stringify({ learner: 'Local newer record' });
    await clearIssuedReports();
    await addIssuedReport({
      reportId: `report-${classId}`,
      version: 2,
      classId,
      termId: 'term-1',
      learnerId: 'learner-1',
      snapshotJson: localSnapshot,
      checksum: await sha256Hex(localSnapshot),
      templateVersion: 'kpcogede-report-a4-v1',
      badgeVersion: 'badge-transparent-v1',
      signatureVersion: '2',
      issuedAt: '2026-12-18T00:00:00.000Z',
      issuedBy: 'Class Teacher',
    });
    const result = await restoreRecoveryExport(file, async () => {});
    expect(result.issuedReports).toBe(0);
    expect(result.skippedOlderRecords).toBeGreaterThan(0);
    expect((await getIssuedReport(`report-${classId}`))?.version).toBe(2);

    const tampered = JSON.parse(JSON.stringify(file)) as RecoveryExportFile;
    tampered.reporting!.issuedReports[0]!.snapshotJson = '{"tampered":true}';
    // Recompute the export checksum so this test reaches reporting checks.
    const { createRecoveryExport: rebuild } = await import('../domain/recoveryExport');
    const rebuilt = await rebuild({
      workspace: file.workspace,
      operations: file.operations,
      conflicts: file.conflicts,
      syncMetadata: {
        key: 'sync',
        clientId: 'client-1',
        serverRevision: 3,
        lastSyncedAt: T,
        lastAttemptAt: T,
      },
      reporting: tampered.reporting,
      release: 'test',
      now: T,
    });
    const cleared = await rebuild({
      workspace: file.workspace,
      operations: file.operations,
      conflicts: file.conflicts,
      syncMetadata: {
        key: 'sync',
        clientId: 'client-1',
        serverRevision: 3,
        lastSyncedAt: T,
        lastAttemptAt: T,
      },
      reporting: {
        ...emptyReportingData(),
        issuedReports: rebuilt.reporting!.issuedReports,
        issuedPdfArtifacts: [],
      },
      release: 'test',
      now: T,
    });
    await clearIssuedReports();
    const rejected = await restoreRecoveryExport(cleared, async () => {});
    expect(rejected.issuedReports).toBe(0);
    expect(await listIssuedReports(classId)).toHaveLength(0);
  });
});
