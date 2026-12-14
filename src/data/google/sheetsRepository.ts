import type { Workspace } from '../../domain/types';
import { ConflictError, type SaveResult, type WorkspaceRepository } from '../repository';
import { googleFetch } from './api';
import {
  ALL_TABS,
  DATA_TABS,
  META_TAB,
  emptyTab,
  metaRevision,
  tabsToWorkspace,
  workspaceToTabs,
} from './serialize';

const FILE_NAME = 'MaSBA Data';
const SPREADSHEET_MIME = 'application/vnd.google-apps.spreadsheet';
const FILE_ID_KEY = 'masba.drive.fileId';

interface DriveListResponse {
  files?: { id: string; name: string }[];
}

interface SpreadsheetMetadata {
  sheets?: { properties?: { title?: string } }[];
}

function readStoredFileId(): string | null {
  try {
    return localStorage.getItem(FILE_ID_KEY);
  } catch {
    return null;
  }
}

function storeFileId(id: string): void {
  try {
    localStorage.setItem(FILE_ID_KEY, id);
  } catch {
    // A blocked localStorage only costs a Drive search on the next visit.
  }
}

export class GoogleSheetsRepository implements WorkspaceRepository {
  readonly kind = 'google' as const;
  private fileId: string | null = null;

  constructor(private readonly token: string) {}

  private async ensureFile(): Promise<string> {
    if (this.fileId) return this.fileId;
    const stored = readStoredFileId();
    if (stored) {
      try {
        await googleFetch(
          `https://www.googleapis.com/drive/v3/files/${stored}?fields=id,trashed`,
          this.token,
        );
        this.fileId = stored;
        return stored;
      } catch {
        // Fall through to a Drive search.
      }
    }
    const query = encodeURIComponent(
      `name = '${FILE_NAME}' and mimeType = '${SPREADSHEET_MIME}' and trashed = false`,
    );
    const list = await googleFetch<DriveListResponse>(
      `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&spaces=drive`,
      this.token,
    );
    if (list.files && list.files.length > 0) {
      this.fileId = list.files[0].id;
      storeFileId(this.fileId);
      return this.fileId;
    }
    const created = await googleFetch<{ id: string }>(
      'https://www.googleapis.com/drive/v3/files?fields=id',
      this.token,
      { method: 'POST', body: { name: FILE_NAME, mimeType: SPREADSHEET_MIME } },
    );
    this.fileId = created.id;
    storeFileId(created.id);
    return created.id;
  }

  private async ensureTabs(fileId: string): Promise<void> {
    const meta = await googleFetch<SpreadsheetMetadata>(
      `https://sheets.googleapis.com/v4/spreadsheets/${fileId}?fields=sheets.properties.title`,
      this.token,
    );
    const existing = new Set(
      (meta.sheets ?? []).map((sheet) => sheet.properties?.title).filter(Boolean),
    );
    const missing = ALL_TABS.filter((tab) => !existing.has(tab));
    if (missing.length === 0) return;
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${fileId}:batchUpdate`,
      this.token,
      {
        method: 'POST',
        body: { requests: missing.map((title) => ({ addSheet: { properties: { title } } })) },
      },
    );
    for (const tab of missing) {
      await this.writeTab(fileId, tab, emptyTab(tab));
    }
  }

  private async readTab(fileId: string, tab: string): Promise<unknown[][]> {
    const range = encodeURIComponent(`${tab}!A1:Z10000`);
    const response = await googleFetch<{ values?: unknown[][] }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${fileId}/values/${range}`,
      this.token,
    );
    return response.values ?? [];
  }

  private async writeTab(
    fileId: string,
    tab: string,
    values: (string | number | boolean | null)[][],
  ): Promise<void> {
    const range = encodeURIComponent(`${tab}!A1`);
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${fileId}/values/${range}?valueInputOption=RAW`,
      this.token,
      { method: 'PUT', body: { values } },
    );
  }

  async load(): Promise<Workspace | null> {
    const fileId = await this.ensureFile();
    await this.ensureTabs(fileId);
    const tabs: Record<string, unknown[][]> = {};
    for (const tab of ALL_TABS) {
      tabs[tab] = await this.readTab(fileId, tab);
    }
    if (metaRevision(tabs) === null) return null;
    return tabsToWorkspace(tabs);
  }

  async save(workspace: Workspace, baseRevision: number): Promise<SaveResult> {
    const fileId = await this.ensureFile();
    await this.ensureTabs(fileId);
    const metaRows = await this.readTab(fileId, META_TAB);
    const serverRevision = metaRevision({ [META_TAB]: metaRows });
    if (serverRevision !== null && serverRevision !== baseRevision) {
      throw new ConflictError(
        'The MaSBA data file was changed in another session.',
        serverRevision,
        baseRevision,
      );
    }

    const revision = baseRevision + 1;
    const savedAt = new Date().toISOString();
    const tabs = workspaceToTabs({ ...workspace, revision, updatedAt: savedAt });

    for (const tab of DATA_TABS) {
      await this.writeTab(fileId, tab, tabs[tab]);
    }
    // The revision marker is written last: an interrupted save never looks complete.
    await this.writeTab(fileId, META_TAB, tabs[META_TAB]);
    return { revision, savedAt };
  }
}
