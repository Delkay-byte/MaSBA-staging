import type { Workspace } from '../domain/types';
import type { RecoveryExportFile } from '../domain/recoveryExport';
import { enqueueOperation, saveConflict } from './offlineDb';

export interface RecoveryRestoreResult {
  operations: number;
  conflicts: number;
}

/**
 * Restores a validated recovery export.
 *
 * The workspace restore keeps the current workspace as a device recovery copy.
 * Outbox operations and conflicts are written by their stable IDs, so restoring
 * the same file twice does not duplicate anything. Nothing is pushed here.
 */
export async function restoreRecoveryExport(
  file: RecoveryExportFile,
  restoreWorkspace: (workspace: Workspace) => Promise<void>,
): Promise<RecoveryRestoreResult> {
  await restoreWorkspace(file.workspace);
  for (const operation of file.operations) await enqueueOperation(operation);
  for (const conflict of file.conflicts) await saveConflict(conflict);
  return { operations: file.operations.length, conflicts: file.conflicts.length };
}
