import type { Workspace } from '../domain/types';
import { createBackup } from '../domain/backup';
import { googleFetch } from '../data/google/api';
import { clearAccessToken, connectGoogle, getAccessToken } from '../data/google/auth';
import { AuthExpiredError } from '../data/repository';

const USED_FLAG = 'masba.drive.used';

/** True when this browser session had Drive access, so a reconnect is meaningful. */
export function driveBackupWasUsed(): boolean {
  try {
    return sessionStorage.getItem(USED_FLAG) === '1';
  } catch {
    return false;
  }
}

function markDriveUsed(used: boolean): void {
  try {
    if (used) sessionStorage.setItem(USED_FLAG, '1');
    else sessionStorage.removeItem(USED_FLAG);
  } catch {
    // Private browsing may block storage; reconnect is still offered by the button.
  }
}

export class DriveAuthError extends Error {
  constructor(message = 'Google Drive access expired. Reconnect to continue.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

/** Drops an invalid in-memory token so the app stops retrying it. */
async function withDriveAccess<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof AuthExpiredError) {
      clearAccessToken();
      throw new DriveAuthError();
    }
    throw error;
  }
}

export interface DriveBackupFile {
  id: string;
  name: string;
  size?: string;
  createdTime: string;
}

function requireToken(): string {
  const token = getAccessToken();
  if (!token) throw new Error('Connect Google Drive first.');
  return token;
}

export async function connectDriveBackup(clientId: string): Promise<void> {
  if (!clientId) throw new Error('Google client ID is not configured.');
  await connectGoogle(clientId, { forceConsent: true });
  markDriveUsed(true);
}

export function driveBackupConnected(): boolean {
  return getAccessToken() !== null;
}

export function disconnectDriveBackup(): void {
  clearAccessToken();
  markDriveUsed(false);
}

/** Creates a JSON backup file in the teacher's Drive. Sheets is not used. */
export async function uploadBackup(workspace: Workspace): Promise<DriveBackupFile> {
  const token = requireToken();
  const backup = await createBackup(workspace);
  const content = JSON.stringify(backup, null, 2);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const name = `MaSBA-backup-${stamp}.json`;
  const boundary = `masba_${crypto.randomUUID()}`;
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify({ name, mimeType: 'application/json' }),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    content,
    `--${boundary}--`,
    '',
  ].join('\r\n');

  return withDriveAccess(() =>
    googleFetch<DriveBackupFile>(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,createdTime',
      token,
      {
        method: 'POST',
        rawBody: body,
        contentType: `multipart/related; boundary=${boundary}`,
      },
    ),
  );
}

export async function listBackups(): Promise<DriveBackupFile[]> {
  const token = requireToken();
  const query = encodeURIComponent(
    "name contains 'MaSBA-backup-' and mimeType = 'application/json' and trashed = false",
  );
  const result = await withDriveAccess(() =>
    googleFetch<{ files?: DriveBackupFile[] }>(
      `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,size,createdTime)&orderBy=createdTime desc&spaces=drive`,
      token,
    ),
  );
  return result.files ?? [];
}

export async function downloadBackup(fileId: string): Promise<unknown> {
  const token = requireToken();
  const text = await withDriveAccess(() =>
    googleFetch<string>(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      token,
      { parse: 'text' },
    ),
  );
  return JSON.parse(text);
}
