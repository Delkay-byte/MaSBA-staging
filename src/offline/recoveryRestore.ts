import type { Workspace } from '../domain/types';
import type { RecoveryExportFile, RecoveryReportingData } from '../domain/recoveryExport';
import { enqueueOperation, saveConflict } from './offlineDb';
import {
  addIssuedReport,
  enqueueReportFieldOperation,
  getIssuedReport,
  getReportFieldOperation,
  getReportFields,
  listReportFieldOperations,
  mergeSignatures,
  reportFieldKey,
  saveReportFields,
  type IssuedReportRecord,
} from './reportDb';
import type { Workspace as WorkspaceType } from '../domain/types';
import {
  listIssuedReports,
  listReportFieldOperations as listAllReportOps,
  listReportFields,
  listSignatures,
} from './reportDb';
import { buildReportingData, emptyReportingData } from '../domain/recoveryExport';

export interface RecoveryRestoreResult {
  operations: number;
  conflicts: number;
  reportFields: number;
  reportOperations: number;
  issuedReports: number;
  signatures: number;
  skippedOlderRecords: number;
  reportArtifactsNote?: string;
}

async function sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/** Collects all local reporting data for a workspace into a recovery-safe shape. */
export async function collectReportingDataForWorkspace(
  workspace: WorkspaceType,
): Promise<RecoveryReportingData> {
  if (workspace.classes.length === 0 && workspace.terms.length === 0) return emptyReportingData();
  const fields: Awaited<ReturnType<typeof listReportFields>> = [];
  const signatures: Awaited<ReturnType<typeof listSignatures>> = [];
  const issued: Awaited<ReturnType<typeof listIssuedReports>> = [];
  const seenFieldKeys = new Set<string>();
  for (const cls of workspace.classes) {
    const termId = cls.termId;
    for (const row of await listReportFields(cls.id, termId)) {
      if (seenFieldKeys.has(row.key)) continue;
      seenFieldKeys.add(row.key);
      fields.push(row);
    }
    for (const sig of await listSignatures(cls.id)) {
      if (!signatures.some((existing) => existing.versionId === sig.versionId))
        signatures.push(sig);
    }
    for (const report of await listIssuedReports(cls.id)) {
      if (!issued.some((existing) => existing.reportId === report.reportId)) issued.push(report);
    }
  }
  const pendingOps = (await listAllReportOps()).filter((row) => row.status !== 'synced');
  return await buildReportingData({
    reportFields: fields,
    pendingReportOperations: pendingOps,
    signatures,
    issuedReports: issued,
  });
}

/**
 * Restores a validated recovery export.
 *
 * The workspace restore keeps the current workspace as a device recovery copy.
 * Outbox operations and conflicts are written by their stable IDs, so restoring
 * the same file twice does not duplicate anything. Report fields are merged:
 * newer local unsynced edits and newer synced records are not overwritten.
 * Protected signature images and PDF artifacts stay protected and are
 * retrieved later through authorised cloud recovery.
 */
export async function restoreRecoveryExport(
  file: RecoveryExportFile,
  restoreWorkspace: (workspace: Workspace) => Promise<void>,
): Promise<RecoveryRestoreResult> {
  await restoreWorkspace(file.workspace);
  for (const operation of file.operations) await enqueueOperation(operation);
  for (const conflict of file.conflicts) await saveConflict(conflict);
  let reportFields = 0;
  let reportOperations = 0;
  let issuedReports = 0;
  let signatures = 0;
  let skippedOlderRecords = 0;
  const reporting = file.reporting;
  if (reporting) {
    const reportingFields = Array.isArray(reporting.reportFields) ? reporting.reportFields : [];
    const pendingOperations = Array.isArray(reporting.pendingReportOperations)
      ? reporting.pendingReportOperations
      : [];
    const signatureRows = Array.isArray(reporting.signatures) ? reporting.signatures : [];
    const issued = Array.isArray(reporting.issuedReports) ? reporting.issuedReports : [];
    for (const operation of pendingOperations) {
      const existing = await getReportFieldOperation(operation.operationId);
      // Keep an already acknowledged or in-flight operation; never duplicate it.
      if (existing) continue;
      await enqueueReportFieldOperation(operation);
      reportOperations += 1;
    }
    for (const row of reportingFields) {
      const key = reportFieldKey(row.classId, row.termId, row.learnerId);
      const local = await getReportFields(key);
      if (local) {
        const localOperations = await listReportFieldOperations({
          classId: row.classId,
          termId: row.termId,
          learnerId: row.learnerId,
        });
        const localUnsynced = localOperations.some((operation) => operation.status !== 'synced');
        if (localUnsynced || local.updatedAt >= row.updatedAt) {
          skippedOlderRecords += 1;
          continue;
        }
      }
      const relatedPending = pendingOperations.some(
        (operation) =>
          operation.classId === row.classId &&
          operation.termId === row.termId &&
          operation.learnerId === row.learnerId,
      );
      await saveReportFields({
        ...row,
        key,
        syncState: relatedPending || row.syncState !== 'synced' ? 'waiting' : 'synced',
      });
      reportFields += 1;
    }
    for (const sig of signatureRows) {
      // Signature images are protected and not embedded in the export. Never
      // replace a local image with an empty placeholder.
      if (!sig.dataUrl) continue;
      await mergeSignatures([sig]);
      signatures += 1;
    }
    for (const row of issued) {
      const validChecksum = (await sha256(row.snapshotJson)) === row.checksum.toLowerCase();
      if (!validChecksum) {
        skippedOlderRecords += 1;
        continue;
      }
      const existing = await getIssuedReport(row.reportId);
      if (existing) {
        if (
          existing.checksum !== row.checksum ||
          existing.version !== row.version ||
          existing.templateVersion !== row.templateVersion
        ) {
          // Never overwrite a newer/different immutable record.
          skippedOlderRecords += 1;
        }
        continue;
      }
      const record: IssuedReportRecord = {
        ...row,
        hasPdf: false,
      };
      await addIssuedReport(record);
      issuedReports += 1;
    }
  }
  return {
    operations: file.operations.length,
    conflicts: file.conflicts.length,
    reportFields,
    reportOperations,
    issuedReports,
    signatures,
    skippedOlderRecords,
    reportArtifactsNote: reporting?.protectedArtifactGuidance,
  };
}
