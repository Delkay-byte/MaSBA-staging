import { describe, expect, it } from 'vitest';
import { createBackup, inspectBackup } from '../domain/backup';
import { makeWorkspace, fillSubject } from '../test/factories';

describe('backup and restore inspection', () => {
  it('round-trips a workspace', async () => {
    const workspace = makeWorkspace();
    fillSubject(workspace, 'learner_1', { test1: 10 });
    const backup = await createBackup(workspace);
    const preview = await inspectBackup(JSON.parse(JSON.stringify(backup)));
    expect(preview.ok).toBe(true);
    expect(preview.workspace?.learners.length).toBe(4);
  });

  it('restores an older backup whose settings omit newer fields', async () => {
    const workspace = makeWorkspace();
    const legacy = { ...workspace, settings: { ...workspace.settings } };
    for (const key of [
      'strengthThreshold',
      'supportThreshold',
      'targetThreshold',
      'declineThreshold',
      'lockTimeoutMinutes',
    ]) {
      delete (legacy as unknown as { settings: Record<string, unknown> }).settings[key];
    }
    const backup = await createBackup(legacy as unknown as typeof workspace);
    const preview = await inspectBackup(JSON.parse(JSON.stringify(backup)));
    expect(preview.ok).toBe(true);
    expect(preview.workspace?.settings.strengthThreshold).toBe(70);
    expect(preview.workspace?.settings.supportThreshold).toBe(40);
    expect(preview.warnings.join(' ')).toMatch(/defaults/i);
  });

  it('detects a tampered checksum', async () => {
    const workspace = makeWorkspace();
    const backup = await createBackup(workspace);
    backup.workspace.learners[0].fullName = 'Tampered';
    const preview = await inspectBackup(backup);
    expect(preview.ok).toBe(false);
    expect(preview.errors.join(' ')).toMatch(/checksum/i);
  });

  it('rejects a non-MaSBA file', async () => {
    const preview = await inspectBackup({ hello: 'world' });
    expect(preview.ok).toBe(false);
  });

  it('rejects an unsupported schema version', async () => {
    const workspace = makeWorkspace();
    workspace.schemaVersion = 99;
    const backup = await createBackup(workspace);
    const preview = await inspectBackup(backup);
    expect(preview.ok).toBe(false);
    expect(preview.errors.join(' ')).toMatch(/schema version/i);
  });
});
