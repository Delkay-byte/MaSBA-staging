import type { Workspace } from './types';
import { SCHEMA_VERSION } from './types';
import { validateWorkspace } from './validation';
import { normalizeWorkspace } from '../data/seed';

export interface BackupManifest {
  application: 'MaSBA';
  formatVersion: 1;
  schemaVersion: number;
  exportedAt: string;
  workspaceUpdatedAt: string;
  revision: number;
  checksum: string;
  counts: Record<string, number>;
}

export interface BackupFile {
  manifest: BackupManifest;
  workspace: Workspace;
}

async function sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export async function createBackup(workspace: Workspace): Promise<BackupFile> {
  const workspaceJson = JSON.stringify(workspace);
  return {
    manifest: {
      application: 'MaSBA',
      formatVersion: 1,
      schemaVersion: workspace.schemaVersion,
      exportedAt: new Date().toISOString(),
      workspaceUpdatedAt: workspace.updatedAt,
      revision: workspace.revision,
      checksum: await sha256(workspaceJson),
      counts: {
        academicYears: workspace.academicYears.length,
        terms: workspace.terms.length,
        classes: workspace.classes.length,
        learners: workspace.learners.length,
        subjects: workspace.subjects.length,
        marks: Object.keys(workspace.marks).length,
        audits: workspace.audits.length,
      },
    },
    workspace,
  };
}

export interface RestorePreview {
  ok: boolean;
  errors: string[];
  warnings: string[];
  manifest?: BackupManifest;
  workspace?: Workspace;
}

export async function inspectBackup(raw: unknown): Promise<RestorePreview> {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!raw || typeof raw !== 'object') {
    return { ok: false, errors: ['This file is not a MaSBA backup.'], warnings };
  }
  const candidate = raw as Partial<BackupFile>;
  const manifest = candidate.manifest;
  const workspace = candidate.workspace;
  if (!manifest || manifest.application !== 'MaSBA') {
    errors.push('The backup manifest is missing or is not a MaSBA manifest.');
  }
  if (!workspace || typeof workspace !== 'object') {
    errors.push('The backup does not contain a workspace.');
  }
  if (manifest && manifest.schemaVersion !== SCHEMA_VERSION) {
    errors.push(
      `Backup schema version ${manifest.schemaVersion} is not supported by this build (${SCHEMA_VERSION}).`,
    );
  }
  if (workspace && manifest) {
    const checksum = await sha256(JSON.stringify(workspace));
    if (checksum !== manifest.checksum) {
      errors.push('The backup checksum does not match its contents. The file may be damaged.');
    }
  }
  let restored = workspace;
  if (workspace) {
    // Backups from older builds may omit settings that are now required.
    // The checksum above is verified against the stored bytes first.
    restored = normalizeWorkspace(workspace);
    const issues = validateWorkspace(restored);
    errors.push(...issues.filter((i) => i.code !== 'empty-class').map((i) => i.message));
    warnings.push(...issues.filter((i) => i.code === 'empty-class').map((i) => i.message));
    if (restored.settings !== workspace.settings) {
      warnings.push('Missing settings were filled with MaSBA defaults.');
    }
  }
  return { ok: errors.length === 0, errors, warnings, manifest, workspace: restored };
}
