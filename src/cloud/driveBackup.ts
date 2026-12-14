import type { Workspace } from '../domain/types';
import { createBackup } from '../domain/backup';
import { googleFetch } from '../data/google/api';
import { connectGoogle, getAccessToken } from '../data/google/auth';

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
}

export function driveBackupConnected(): boolean {
  return getAccessToken() !== null;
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

  return googleFetch<DriveBackupFile>(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,createdTime',
    token,
    {
      method: 'POST',
      rawBody: body,
      contentType: `multipart/related; boundary=${boundary}`,
    },
  );
}

export async function listBackups(): Promise<DriveBackupFile[]> {
  const token = requireToken();
  const query = encodeURIComponent(
    "name contains 'MaSBA-backup-' and mimeType = 'application/json' and trashed = false",
  );
  const result = await googleFetch<{ files?: DriveBackupFile[] }>(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,size,createdTime)&orderBy=createdTime desc&spaces=drive`,
    token,
  );
  return result.files ?? [];
}

export async function downloadBackup(fileId: string): Promise<unknown> {
  const token = requireToken();
  const text = await googleFetch<string>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    token,
    { parse: 'text' },
  );
  return JSON.parse(text);
}
