// @ts-expect-error Node built-in types are not part of the browser tsconfig.
import { webcrypto } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });

vi.mock('../data/google/auth', () => ({
  getAccessToken: vi.fn(() => 'synthetic-token'),
  clearAccessToken: vi.fn(),
  connectGoogle: vi.fn(),
}));
vi.mock('../data/google/api', () => ({ googleFetch: vi.fn() }));

import { clearAccessToken, getAccessToken } from '../data/google/auth';
import { googleFetch } from '../data/google/api';
import { AuthExpiredError } from '../data/repository';
import { createEmptyWorkspace } from '../data/seed';
import {
  DriveAuthError,
  driveBackupConnected,
  disconnectDriveBackup,
  downloadBackup,
  uploadBackup,
} from './driveBackup';

const token = vi.mocked(getAccessToken);
const clear = vi.mocked(clearAccessToken);
const fetchGoogle = vi.mocked(googleFetch);

beforeEach(() => {
  vi.clearAllMocks();
  token.mockReturnValue('synthetic-token');
});

describe('Google Drive backup authorisation', () => {
  it('reports not connected when the in-memory token is gone', () => {
    token.mockReturnValue(null);
    expect(driveBackupConnected()).toBe(false);
  });

  it('drops an expired token and asks for a reconnect instead of retrying it', async () => {
    fetchGoogle.mockRejectedValueOnce(new AuthExpiredError());
    await expect(uploadBackup(createEmptyWorkspace())).rejects.toBeInstanceOf(DriveAuthError);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('keeps the token when an upload succeeds', async () => {
    fetchGoogle.mockResolvedValueOnce({
      id: 'synthetic-file',
      name: 'MaSBA-backup.json',
      createdTime: '2026-12-14T12:00:00.000Z',
    });
    const file = await uploadBackup(createEmptyWorkspace());
    expect(file.id).toBe('synthetic-file');
    expect(clear).not.toHaveBeenCalled();
  });

  it('can reconnect and retry after an expiry', async () => {
    fetchGoogle.mockRejectedValueOnce(new AuthExpiredError());
    await expect(downloadBackup('file-1')).rejects.toBeInstanceOf(DriveAuthError);
    fetchGoogle.mockResolvedValueOnce(JSON.stringify({ manifest: { application: 'MaSBA' } }));
    await expect(downloadBackup('file-1')).resolves.toEqual({ manifest: { application: 'MaSBA' } });
  });

  it('clears the token and the reconnect hint on explicit disconnect', () => {
    disconnectDriveBackup();
    expect(clear).toHaveBeenCalled();
    token.mockReturnValue(null);
    expect(driveBackupConnected()).toBe(false);
  });
});
