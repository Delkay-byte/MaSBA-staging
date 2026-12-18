/**
 * Issued-report cloud recovery. Rebuilds local metadata and the exact issued
 * PDF only after verifying snapshot and artifact checksums. Existing local
 * records are never overwritten with different content.
 */
import {
  ReportGatewayError,
  type CloudIssuedReport,
  type ReportSyncGateway,
} from '../cloud/reportGateway';
import {
  addIssuedReport,
  attachRecoveredIssuedPdf,
  getIssuedReport,
  listIssuedReports,
  replaceRedactedIssuedReport,
  type IssuedReportRecord,
} from '../offline/reportDb';
import { sha256Hex } from './pdf';

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

export function artifactToBytes(artifact: {
  chunks: { chunkIndex: number; data: string }[];
  byteLength: number;
  checksum: string;
}): Uint8Array {
  const ordered = [...artifact.chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);
  const bytes = new Uint8Array(artifact.byteLength);
  let offset = 0;
  for (const chunk of ordered) {
    const decoded = decodeBase64(chunk.data);
    if (offset + decoded.length > bytes.length) {
      throw new ReportGatewayError('INTEGRITY', 'The issued PDF data is damaged.');
    }
    bytes.set(decoded, offset);
    offset += decoded.length;
  }
  if (offset !== bytes.length) {
    throw new ReportGatewayError('INTEGRITY', 'The issued PDF is incomplete.');
  }
  return bytes;
}

export async function verifyArtifactBytes(bytes: Uint8Array, checksum: string): Promise<void> {
  if ((await sha256Hex(bytes)) !== checksum.toLowerCase()) {
    throw new ReportGatewayError(
      'INTEGRITY',
      'The issued PDF does not match its recorded checksum.',
    );
  }
}

export interface IssuedRecoverySummary {
  cloudRows: number;
  restored: number;
  alreadyPresent: number;
  withoutPdf: number;
  pages: number;
}

export async function restoreIssuedReportsFromCloud(
  gateway: ReportSyncGateway,
  args: { classId: string; termId?: string; learnerId?: string },
): Promise<IssuedRecoverySummary> {
  if (!gateway.configured) {
    throw new ReportGatewayError('NETWORK', 'Cloud reports are not configured.');
  }
  const summary: IssuedRecoverySummary = {
    cloudRows: 0,
    restored: 0,
    alreadyPresent: 0,
    withoutPdf: 0,
    pages: 0,
  };
  const seen = new Set<string>();
  let cursor: string | null = null;
  for (let guard = 0; guard < 1000; guard += 1) {
    const page = await gateway.listIssuedReportsPage({
      classId: args.classId,
      termId: args.termId,
      learnerId: args.learnerId,
      cursor,
      limit: 50,
    });
    summary.pages += 1;
    for (const row of page.rows) {
      if (seen.has(row.reportId)) continue;
      seen.add(row.reportId);
      summary.cloudRows += 1;
      const snapshotChecksum = await sha256Hex(row.snapshotJson);
      if (snapshotChecksum !== row.checksum.toLowerCase()) {
        throw new ReportGatewayError(
          'INTEGRITY',
          `Issued report ${row.reportId} does not match its recorded checksum.`,
        );
      }
      const existing = await getIssuedReport(row.reportId);
      const redactedPlaceholder = Boolean(existing?.snapshotRedacted);
      if (existing && !redactedPlaceholder) {
        // Never overwrite a locally stored issued record with different content.
        if (
          existing.checksum !== row.checksum ||
          existing.templateVersion !== row.templateVersion ||
          existing.signatureVersion !== row.signatureVersion
        ) {
          throw new ReportGatewayError(
            'INTEGRITY',
            `Issued report ${row.reportId} conflicts with the local immutable record.`,
          );
        }
        // Verify an already stored local PDF before trusting it.
        if (existing.pdfBase64) {
          if (!existing.pdfChecksum) {
            throw new ReportGatewayError(
              'INTEGRITY',
              `Local issued report ${row.reportId} has no PDF checksum.`,
            );
          }
          await verifyArtifactBytes(decodeBase64(existing.pdfBase64), existing.pdfChecksum);
        }
        // A local record without its PDF can still recover the original artifact.
        if (existing.pdfBase64 || !row.hasPdf) {
          summary.alreadyPresent += 1;
          continue;
        }
      }
      let pdfBase64: string | undefined;
      let pdfChecksum: string | undefined;
      if (row.hasPdf) {
        const artifact = await gateway.issuedReportArtifact(row.reportId);
        const bytes = artifactToBytes(artifact);
        await verifyArtifactBytes(bytes, artifact.checksum);
        pdfBase64 = encodeBase64(bytes);
        pdfChecksum = artifact.checksum.toLowerCase();
      } else {
        summary.withoutPdf += 1;
      }
      const record: IssuedReportRecord = {
        reportId: row.reportId,
        previousReportId: row.previousReportId,
        version: row.version,
        classId: row.classId,
        termId: row.termId,
        learnerId: row.learnerId,
        snapshotJson: row.snapshotJson,
        checksum: row.checksum,
        templateVersion: row.templateVersion,
        badgeVersion: row.badgeVersion,
        signatureVersion: row.signatureVersion,
        issuedAt: row.issuedAt,
        issuedBy: row.issuedBy,
        reason: row.reason,
        pdfBase64,
        pdfChecksum,
        hasPdf: Boolean(pdfBase64),
      };
      if (existing) {
        if (redactedPlaceholder) {
          // The recovery export placeholder had its signature bytes redacted;
          // the verified authoritative cloud record replaces it.
          await replaceRedactedIssuedReport(record);
        } else {
          // Keep existing immutable fields and attach only the verified exact PDF.
          await attachRecoveredIssuedPdf(row.reportId, pdfBase64!, pdfChecksum!);
        }
      } else {
        await addIssuedReport(record);
      }
      summary.restored += 1;
    }
    if (page.isDone) break;
    if (!page.continueCursor || page.continueCursor === cursor) break;
    cursor = page.continueCursor;
  }
  // Validate local checksum and duplicate avoidance after merge.
  for (const local of (await listIssuedReports(args.classId)).filter((row) =>
    seen.has(row.reportId),
  )) {
    if ((await sha256Hex(local.snapshotJson)) !== local.checksum.toLowerCase()) {
      throw new ReportGatewayError(
        'INTEGRITY',
        `Local issued report ${local.reportId} is damaged.`,
      );
    }
  }
  return summary;
}

export function issuedRecordToCloudShape(row: IssuedReportRecord): CloudIssuedReport {
  return {
    reportId: row.reportId,
    version: row.version,
    previousReportId: row.previousReportId,
    classId: row.classId,
    termId: row.termId,
    learnerId: row.learnerId,
    snapshotJson: row.snapshotJson,
    checksum: row.checksum,
    templateVersion: row.templateVersion,
    badgeVersion: row.badgeVersion,
    signatureVersion: row.signatureVersion,
    reason: row.reason,
    issuedBy: row.issuedBy,
    issuedAt: row.issuedAt,
    hasPdf: Boolean(row.pdfBase64),
  };
}
