import type { Workspace } from './types';
import { SCHEMA_VERSION } from './types';
import { validateWorkspace } from './validation';
import { normalizeWorkspace } from '../data/seed';
import type { OutboxOperation, SyncConflict, SyncMetadata } from '../offline/types';
import type {
  IssuedReportRecord,
  ReportFieldOperation,
  ReportFieldRecord,
  SignatureRecord,
} from '../offline/reportDb';

/**
 * Private, lossless recovery export.
 *
 * Adds the durable mark outbox, conflict history and reporting data: report
 * completion fields, pending field operations, signature versions where
 * available, issued snapshots/metadata and reissue history. Exact signature
 * images and PDF artifacts are protected school records; when they cannot be
 * embedded safely the export explains how to retrieve them through authorised
 * cloud recovery. It never contains Google tokens, the vault key or the
 * recovery passphrase.
 */

export interface RecoveryReportingData {
  reportFields: ReportFieldRecord[];
  /** Draft fields still local and not yet acknowledged by the cloud. */
  unfinishedDrafts: ReportFieldRecord[];
  pendingReportOperations: ReportFieldOperation[];
  signatures: SignatureRecord[];
  /** Issued metadata/snapshots. Exact PDFs are described, not silently dropped. */
  issuedReports: Omit<IssuedReportRecord, 'pdfBase64'>[];
  issuedPdfArtifacts: {
    reportId: string;
    included: boolean;
    pdfChecksum?: string;
    hasPdf: boolean;
    storage: 'cloud-protected' | 'not-stored';
  }[];
  protectedArtifactGuidance: string;
}

export interface RecoveryManifest {
  application: 'MaSBA-recovery';
  formatVersion: number;
  schemaVersion: number;
  exportedAt: string;
  release: string;
  checksum: string;
  counts: {
    learners: number;
    marks: number;
    operations: number;
    conflicts: number;
    resolvedConflicts: number;
    reportFields: number;
    pendingReportOperations: number;
    signatures: number;
    issuedReports: number;
    issuedPdfArtifactsIncluded: number;
  };
  includes: {
    workspace: true;
    outbox: true;
    conflicts: true;
    reporting: true;
    credentials: false;
  };
}

export interface RecoveryExportFile {
  manifest: RecoveryManifest;
  workspace: Workspace;
  operations: OutboxOperation[];
  conflicts: SyncConflict[];
  syncMetadata: Pick<
    SyncMetadata,
    'clientId' | 'serverRevision' | 'lastSyncedAt' | 'lastPulledAt' | 'lastPushedAt'
  >;
  reporting?: RecoveryReportingData;
}

async function sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function payload(
  input: Pick<RecoveryExportFile, 'workspace' | 'operations' | 'conflicts' | 'reporting'>,
): string {
  return JSON.stringify({
    workspace: input.workspace,
    operations: input.operations,
    conflicts: input.conflicts,
    reporting: input.reporting ?? null,
  });
}

export function emptyReportingData(): RecoveryReportingData {
  return {
    reportFields: [],
    unfinishedDrafts: [],
    pendingReportOperations: [],
    signatures: [],
    issuedReports: [],
    issuedPdfArtifacts: [],
    protectedArtifactGuidance:
      'Exact Head Teacher signature images and issued PDF artifacts are protected school records. Recover them through the authorised cloud recovery action on the Official reports page after signing in as the Class Teacher. Metadata, snapshots and checksums in this export verify what should be recovered.',
  };
}

/**
 * Redacts embedded Head Teacher signature image bytes from an issued-report
 * snapshot included in a recovery export. The redacted snapshot is
 * re-checksummed over its redacted form; the authoritative cloud record
 * replaces the placeholder later.
 */
function redactSnapshotSignature(snapshotJson: string): {
  snapshotJson: string;
  redacted: boolean;
} {
  try {
    const parsed = JSON.parse(snapshotJson) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { snapshotJson, redacted: false };
    }
    const record = parsed as Record<string, unknown>;
    if (typeof record.signature !== 'string' || !record.signature.startsWith('data:image/')) {
      return { snapshotJson, redacted: false };
    }
    return {
      snapshotJson: JSON.stringify({ ...record, signature: null }),
      redacted: true,
    };
  } catch {
    return { snapshotJson, redacted: false };
  }
}

export async function buildReportingData(input: {
  reportFields: ReportFieldRecord[];
  pendingReportOperations: ReportFieldOperation[];
  signatures: SignatureRecord[];
  issuedReports: IssuedReportRecord[];
}): Promise<RecoveryReportingData> {
  const unfinishedDrafts = input.reportFields.filter((row) => row.syncState !== 'synced');
  const issuedReports: RecoveryReportingData['issuedReports'] = [];
  for (const row of input.issuedReports) {
    const meta: IssuedReportRecord = { ...row };
    delete meta.pdfBase64;
    const snapshot = redactSnapshotSignature(meta.snapshotJson);
    if (snapshot.redacted) {
      issuedReports.push({
        ...meta,
        snapshotJson: snapshot.snapshotJson,
        checksum: await sha256(snapshot.snapshotJson),
        snapshotRedacted: true,
      });
    } else {
      issuedReports.push(meta);
    }
  }
  return {
    reportFields: input.reportFields,
    unfinishedDrafts,
    pendingReportOperations: input.pendingReportOperations.filter((row) => row.status !== 'synced'),
    // Signature images stay protected; version metadata remains recoverable.
    signatures: input.signatures.map((row) => ({
      ...row,
      dataUrl: '',
    })),
    issuedReports,
    issuedPdfArtifacts: input.issuedReports.map((row) => ({
      reportId: row.reportId,
      included: false,
      pdfChecksum: row.pdfChecksum,
      hasPdf: Boolean(row.pdfBase64),
      storage: row.pdfBase64 ? 'cloud-protected' : 'not-stored',
    })),
    protectedArtifactGuidance:
      'Exact Head Teacher signature images and issued PDF artifacts are protected school records. Recover them through the authorised cloud recovery action on the Official reports page after signing in as the Class Teacher. Metadata, snapshots and checksums in this export verify what should be recovered.',
  };
}

export async function createRecoveryExport(input: {
  workspace: Workspace;
  operations: OutboxOperation[];
  conflicts: SyncConflict[];
  syncMetadata: SyncMetadata;
  reporting?: RecoveryReportingData;
  release: string;
  now?: string;
}): Promise<RecoveryExportFile> {
  const { workspace, operations, conflicts, syncMetadata } = input;
  const reporting = input.reporting ?? emptyReportingData();
  return {
    manifest: {
      application: 'MaSBA-recovery',
      formatVersion: 2,
      schemaVersion: workspace.schemaVersion,
      exportedAt: input.now ?? new Date().toISOString(),
      release: input.release,
      checksum: await sha256(payload({ workspace, operations, conflicts, reporting })),
      counts: {
        learners: workspace.learners.length,
        marks: Object.keys(workspace.marks).length,
        operations: operations.length,
        conflicts: conflicts.length,
        resolvedConflicts: conflicts.filter((row) => row.resolvedAt).length,
        reportFields: reporting.reportFields.length,
        pendingReportOperations: reporting.pendingReportOperations.length,
        signatures: reporting.signatures.length,
        issuedReports: reporting.issuedReports.length,
        issuedPdfArtifactsIncluded: 0,
      },
      includes: {
        workspace: true,
        outbox: true,
        conflicts: true,
        reporting: true,
        credentials: false,
      },
    },
    workspace,
    operations,
    conflicts,
    syncMetadata: {
      clientId: syncMetadata.clientId,
      serverRevision: syncMetadata.serverRevision,
      lastSyncedAt: syncMetadata.lastSyncedAt,
      lastPulledAt: syncMetadata.lastPulledAt ?? null,
      lastPushedAt: syncMetadata.lastPushedAt ?? null,
    },
    reporting,
  };
}

export interface RecoveryPreview {
  ok: boolean;
  errors: string[];
  warnings: string[];
  manifest?: RecoveryManifest;
  file?: RecoveryExportFile;
}

const STATUSES = new Set(['pending', 'sending', 'failed', 'conflict']);

/** Validates integrity and shape before anything is restored. */
export async function inspectRecoveryExport(raw: string): Promise<RecoveryPreview> {
  const errors: string[] = [];
  const warnings: string[] = [];
  let parsed: RecoveryExportFile;
  try {
    parsed = JSON.parse(raw) as RecoveryExportFile;
  } catch {
    return { ok: false, errors: ['That file is not valid JSON.'], warnings };
  }
  const manifest = parsed?.manifest;
  if (!manifest || manifest.application !== 'MaSBA-recovery') {
    return {
      ok: false,
      errors: [
        'That file is not a MaSBA recovery export. Use the recovery export, not a Drive backup.',
      ],
      warnings,
    };
  }
  if (manifest.formatVersion !== 1 && manifest.formatVersion !== 2) {
    errors.push('Unsupported recovery export version.');
  }
  if (manifest.schemaVersion !== SCHEMA_VERSION) {
    errors.push(
      `The export uses schema ${manifest.schemaVersion}, but this build supports ${SCHEMA_VERSION}.`,
    );
  }
  if (!parsed.workspace || !Array.isArray(parsed.operations) || !Array.isArray(parsed.conflicts)) {
    errors.push('The recovery export is missing its workspace, outbox or conflict records.');
    return { ok: false, errors, warnings, manifest };
  }
  if (manifest.formatVersion === 2 && !parsed.reporting) {
    errors.push('The recovery export is missing its reporting data.');
  }
  if (parsed.reporting) {
    if (
      !Array.isArray(parsed.reporting.reportFields) ||
      !Array.isArray(parsed.reporting.unfinishedDrafts) ||
      !Array.isArray(parsed.reporting.pendingReportOperations) ||
      !Array.isArray(parsed.reporting.signatures) ||
      !Array.isArray(parsed.reporting.issuedReports) ||
      !Array.isArray(parsed.reporting.issuedPdfArtifacts)
    ) {
      errors.push('The reporting data in this recovery export is incomplete.');
    }
  }
  const actual = await sha256(payload(parsed));
  if (actual !== manifest.checksum) {
    errors.push('The recovery export is damaged: its checksum does not match.');
  }
  if (manifest.counts.operations !== parsed.operations.length) {
    errors.push('The outbox count in the manifest does not match the file.');
  }
  if (manifest.counts.conflicts !== parsed.conflicts.length) {
    errors.push('The conflict count in the manifest does not match the file.');
  }
  if (manifest.formatVersion === 2 && parsed.reporting) {
    if (manifest.counts.reportFields !== parsed.reporting.reportFields.length) {
      errors.push('The report-field count in the manifest does not match the file.');
    }
    if (manifest.counts.issuedReports !== parsed.reporting.issuedReports.length) {
      errors.push('The issued-report count in the manifest does not match the file.');
    }
    for (const row of parsed.reporting.issuedReports) {
      if (!row.reportId || !row.checksum) errors.push('An issued report record is incomplete.');
    }
    if (parsed.reporting.signatures.length > 0) {
      warnings.push(
        'Signature version metadata is included. For security, signature images are not embedded; retrieve them through authorised cloud recovery.',
      );
    }
    if (parsed.reporting.issuedReports.length > 0) {
      warnings.push(
        'Issued report snapshots and checksums are included. Exact PDF artifacts stay in protected cloud storage and are fetched during authorised recovery.',
      );
    }
    if (JSON.stringify(parsed).match(/refresh_token|access_token|id_token|client_secret/i)) {
      errors.push('The recovery export appears to contain credentials and was rejected.');
    }
  }
  for (const operation of parsed.operations) {
    if (!operation.operationId) errors.push('An outbox operation has no operation ID.');
    if (!STATUSES.has(operation.status)) {
      errors.push(`Outbox operation ${operation.operationId} has an unknown status.`);
    }
  }
  const operationIds = new Set(parsed.operations.map((row) => row.operationId));
  for (const conflict of parsed.conflicts) {
    if (!conflict.operationId) errors.push('A conflict record has no operation ID.');
    if (!conflict.resolvedAt && !operationIds.has(conflict.operationId)) {
      warnings.push(
        `Conflict ${conflict.operationId} is unresolved but its outbox operation is not in the export.`,
      );
    }
  }
  const issues = validateWorkspace(normalizeWorkspace(parsed.workspace));
  if (issues.length) {
    errors.push(`The exported workspace is not valid: ${issues[0].message}`);
  }
  if (manifest.counts.resolvedConflicts > 0) {
    warnings.push(
      `${manifest.counts.resolvedConflicts} resolved conflict record(s) are included. Their local payloads are kept for comparison.`,
    );
  }
  return { ok: errors.length === 0, errors, warnings, manifest, file: parsed };
}
