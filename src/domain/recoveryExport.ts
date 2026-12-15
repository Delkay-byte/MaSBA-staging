import type { Workspace } from './types';
import { SCHEMA_VERSION } from './types';
import { validateWorkspace } from './validation';
import { normalizeWorkspace } from '../data/seed';
import type { OutboxOperation, SyncConflict, SyncMetadata } from '../offline/types';

/**
 * Private, lossless recovery export.
 *
 * The normal Archives backup contains only the workspace. This export adds the
 * durable outbox and every conflict record, including resolved ones, so pending
 * work can be recovered after an incident. It never contains Google tokens,
 * the vault key or the recovery passphrase, and it is only written to a file
 * the teacher downloads.
 */

export interface RecoveryManifest {
  application: 'MaSBA-recovery';
  formatVersion: 1;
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
  };
  includes: {
    workspace: true;
    outbox: true;
    conflicts: true;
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
}

async function sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function payload(
  input: Pick<RecoveryExportFile, 'workspace' | 'operations' | 'conflicts'>,
): string {
  return JSON.stringify({
    workspace: input.workspace,
    operations: input.operations,
    conflicts: input.conflicts,
  });
}

export async function createRecoveryExport(input: {
  workspace: Workspace;
  operations: OutboxOperation[];
  conflicts: SyncConflict[];
  syncMetadata: SyncMetadata;
  release: string;
  now?: string;
}): Promise<RecoveryExportFile> {
  const { workspace, operations, conflicts, syncMetadata } = input;
  return {
    manifest: {
      application: 'MaSBA-recovery',
      formatVersion: 1,
      schemaVersion: workspace.schemaVersion,
      exportedAt: input.now ?? new Date().toISOString(),
      release: input.release,
      checksum: await sha256(payload({ workspace, operations, conflicts })),
      counts: {
        learners: workspace.learners.length,
        marks: Object.keys(workspace.marks).length,
        operations: operations.length,
        conflicts: conflicts.length,
        resolvedConflicts: conflicts.filter((row) => row.resolvedAt).length,
      },
      includes: { workspace: true, outbox: true, conflicts: true, credentials: false },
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
  if (manifest.formatVersion !== 1) errors.push('Unsupported recovery export version.');
  if (manifest.schemaVersion !== SCHEMA_VERSION) {
    errors.push(
      `The export uses schema ${manifest.schemaVersion}, but this build supports ${SCHEMA_VERSION}.`,
    );
  }
  if (!parsed.workspace || !Array.isArray(parsed.operations) || !Array.isArray(parsed.conflicts)) {
    errors.push('The recovery export is missing its workspace, outbox or conflict records.');
    return { ok: false, errors, warnings, manifest };
  }
  const actual = await sha256(payload(parsed));
  if (actual !== manifest.checksum)
    errors.push('The recovery export is damaged: its checksum does not match.');
  if (manifest.counts.operations !== parsed.operations.length) {
    errors.push('The outbox count in the manifest does not match the file.');
  }
  if (manifest.counts.conflicts !== parsed.conflicts.length) {
    errors.push('The conflict count in the manifest does not match the file.');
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
