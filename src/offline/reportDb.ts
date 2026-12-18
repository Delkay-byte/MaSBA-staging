/**
 * Durable local-first storage for report completion fields, field-sync
 * operations, signature versions and issued reports (snapshot + exact PDF).
 * IndexedDB only; never localStorage. Records are sealed with the existing
 * vault key when a vault is active.
 */
import { openDB, type DBSchema } from 'idb';
import { decryptJson, encryptJson, getVaultKey } from './crypto';
import type { ReportManualFields } from '../domain/reportSheet';

export type ReportSyncState =
  'local' | 'waiting' | 'syncing' | 'synced' | 'rejected' | 'permission-required';

export type ReportOperationStatus =
  'waiting' | 'syncing' | 'rejected' | 'permission-required' | 'synced';

export interface ReportFieldRecord {
  key: string;
  classId: string;
  termId: string;
  learnerId: string;
  fields: ReportManualFields;
  updatedAt: string;
  syncState: ReportSyncState;
  lastSyncedAt?: string;
  lastError?: string;
}

export interface ReportFieldOperation {
  operationId: string;
  classId: string;
  termId: string;
  learnerId: string;
  fields: ReportManualFields;
  changedFields: string[];
  createdAt: string;
  updatedAt: string;
  /** Server timestamp this edit was based on, for conflict detection after restore. */
  baseUpdatedAt?: string;
  status: ReportOperationStatus;
  retryCount: number;
  lastError?: string;
  nextAttemptAt?: number;
  serverSavedAt?: string;
}

export interface SignatureRecord {
  versionId: string;
  classId: string;
  version: number;
  dataUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
  uploader: string;
  uploadedAt: string;
  active: boolean;
  reason?: string;
}

export interface IssuedReportRecord {
  reportId: string;
  previousReportId?: string;
  version: number;
  classId: string;
  termId: string;
  learnerId: string;
  snapshotJson: string;
  checksum: string;
  templateVersion: string;
  badgeVersion: string;
  signatureVersion: string;
  issuedAt: string;
  issuedBy: string;
  reason?: string;
  /** Exact immutable PDF artifact, when issued or recovered from the cloud. */
  pdfBase64?: string;
  pdfChecksum?: string;
  hasPdf?: boolean;
  /**
   * True only for a recovery-export placeholder whose snapshot signature bytes
   * were redacted. The authoritative cloud record replaces it on recovery.
   */
  snapshotRedacted?: boolean;
}

export interface IssuedOrderOfMeritRecord {
  issueId: string;
  previousIssueId?: string;
  version: number;
  classId: string;
  termId: string;
  issueDate: string;
  snapshotJson: string;
  checksum: string;
  templateVersion: string;
  resultSignature: string;
  issuedAt: string;
  issuedBy: string;
  reason?: string;
  pdfChecksum?: string;
  syncState: ReportSyncState;
}

interface Stored {
  key: string;
  payload: string;
}

interface MetaRow {
  key: string;
  value: string;
}

interface ReportsDB extends DBSchema {
  fields: { key: string; value: Stored };
  signatures: { key: string; value: Stored };
  issued: { key: string; value: Stored };
  orderOfMerit: { key: string; value: Stored };
  meta: { key: string; value: MetaRow };
  operations: { key: string; value: Stored };
}

const DB_NAME = 'masba-reports';
const DB_VERSION = 3;

function db() {
  return openDB<ReportsDB>(DB_NAME, DB_VERSION, {
    upgrade(database) {
      if (!database.objectStoreNames.contains('fields')) {
        database.createObjectStore('fields', { keyPath: 'key' });
      }
      if (!database.objectStoreNames.contains('signatures')) {
        database.createObjectStore('signatures', { keyPath: 'key' });
      }
      if (!database.objectStoreNames.contains('issued')) {
        database.createObjectStore('issued', { keyPath: 'key' });
      }
      if (!database.objectStoreNames.contains('orderOfMerit')) {
        database.createObjectStore('orderOfMerit', { keyPath: 'key' });
      }
      if (!database.objectStoreNames.contains('meta')) {
        database.createObjectStore('meta', { keyPath: 'key' });
      }
      if (!database.objectStoreNames.contains('operations')) {
        database.createObjectStore('operations', { keyPath: 'key' });
      }
    },
  });
}

async function wrap<T>(record: T): Promise<string> {
  return getVaultKey() ? encryptJson(record) : JSON.stringify(record);
}

async function unwrap<T>(payload: string): Promise<T> {
  return getVaultKey() ? decryptJson<T>(payload) : (JSON.parse(payload) as T);
}

export function reportFieldKey(classId: string, termId: string, learnerId: string): string {
  return `${classId}::${termId}::${learnerId}`;
}

export async function getMeta(key: string): Promise<string | null> {
  const database = await db();
  const row = await database.get('meta', key);
  return row?.value ?? null;
}

export async function setMeta(key: string, value: string): Promise<void> {
  const database = await db();
  await database.put('meta', { key, value });
}

export async function saveReportFields(record: ReportFieldRecord): Promise<void> {
  const database = await db();
  await database.put('fields', { key: record.key, payload: await wrap(record) });
}

/** Persists the exact local value and its outbox operation in one transaction. */
export async function persistReportFieldMutation(
  record: ReportFieldRecord,
  operation: ReportFieldOperation,
): Promise<void> {
  const database = await db();
  const fieldPayload = await wrap(record);
  const operationPayload = await wrap(operation);
  const tx = database.transaction(['fields', 'operations'], 'readwrite');
  void tx.objectStore('fields').put({ key: record.key, payload: fieldPayload });
  void tx.objectStore('operations').put({ key: operation.operationId, payload: operationPayload });
  await tx.done;
}

/** Clears report-field drafts and pending operations (tests and explicit local reset). */
export async function clearReportFieldData(): Promise<void> {
  const database = await db();
  const tx = database.transaction(['fields', 'operations'], 'readwrite');
  await tx.objectStore('fields').clear();
  await tx.objectStore('operations').clear();
  await tx.done;
}

export async function getReportFields(key: string): Promise<ReportFieldRecord | null> {
  const database = await db();
  const row = await database.get('fields', key);
  return row ? unwrap<ReportFieldRecord>(row.payload) : null;
}

export async function listReportFields(
  classId: string,
  termId: string,
): Promise<ReportFieldRecord[]> {
  const database = await db();
  const rows = await database.getAll('fields');
  const records = await Promise.all(rows.map((row) => unwrap<ReportFieldRecord>(row.payload)));
  return records.filter((record) => record.classId === classId && record.termId === termId);
}

export async function enqueueReportFieldOperation(operation: ReportFieldOperation): Promise<void> {
  const database = await db();
  await database.put('operations', {
    key: operation.operationId,
    payload: await wrap(operation),
  });
}

export async function getReportFieldOperation(
  operationId: string,
): Promise<ReportFieldOperation | null> {
  const database = await db();
  const row = await database.get('operations', operationId);
  return row ? unwrap<ReportFieldOperation>(row.payload) : null;
}

export async function updateReportFieldOperation(
  operationId: string,
  patch: Partial<Omit<ReportFieldOperation, 'operationId'>>,
): Promise<ReportFieldOperation | null> {
  const database = await db();
  const row = await database.get('operations', operationId);
  if (!row) return null;
  const existing = await unwrap<ReportFieldOperation>(row.payload);
  const next: ReportFieldOperation = {
    ...existing,
    ...patch,
    operationId,
    updatedAt: new Date().toISOString(),
  };
  await database.put('operations', { key: operationId, payload: await wrap(next) });
  return next;
}

export async function listReportFieldOperations(filter?: {
  classId?: string;
  termId?: string;
  learnerId?: string;
  status?: ReportOperationStatus;
}): Promise<ReportFieldOperation[]> {
  const database = await db();
  const rows = await database.getAll('operations');
  const records = await Promise.all(rows.map((row) => unwrap<ReportFieldOperation>(row.payload)));
  return records
    .filter(
      (record) =>
        (!filter?.classId || record.classId === filter.classId) &&
        (!filter?.termId || record.termId === filter.termId) &&
        (!filter?.learnerId || record.learnerId === filter.learnerId) &&
        (!filter?.status || record.status === filter.status),
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function deriveReportSyncState(
  record: ReportFieldRecord | null,
  operations: ReportFieldOperation[],
): ReportSyncState {
  if (operations.length === 0) return record?.syncState ?? 'local';
  const latest = [...operations].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]!;
  if (latest.status === 'rejected') return 'rejected';
  if (latest.status === 'permission-required') return 'permission-required';
  if (latest.status === 'syncing') return 'syncing';
  if (latest.status === 'waiting') return record?.syncState === 'synced' ? 'waiting' : 'waiting';
  if (operations.every((operation) => operation.status === 'synced')) return 'synced';
  return 'waiting';
}

export async function addSignature(record: SignatureRecord): Promise<SignatureRecord> {
  const database = await db();
  const previous = await listSignatures(record.classId);
  const existing = previous.find((row) => row.versionId === record.versionId);
  if (existing) return existing;
  const transaction = database.transaction(['signatures'], 'readwrite');
  const signaturesStore = transaction.objectStore('signatures');
  for (const row of previous) {
    if (!row.active) continue;
    const stored = await signaturesStore.get(row.versionId);
    if (stored) {
      const deactivated = { ...row, active: false };
      await signaturesStore.put({ key: row.versionId, payload: await wrap(deactivated) });
    }
  }
  const active = { ...record, active: true };
  await signaturesStore.put({ key: record.versionId, payload: await wrap(active) });
  await transaction.done;
  return active;
}

/**
 * Merges cloud signature versions without overwriting existing local images.
 * The cloud list is authoritative for which version is active, so a signature
 * replaced on another device cannot leave two local versions active.
 */
export async function mergeSignatures(records: SignatureRecord[]): Promise<void> {
  if (records.length === 0) return;
  const database = await db();
  const classIds = [...new Set(records.map((record) => record.classId))];
  for (const classId of classIds) {
    const incoming = records.filter((record) => record.classId === classId);
    const existing = await listSignatures(classId);
    for (const record of incoming) {
      const versionId = `sig:${classId}:v${record.version}`;
      const local = existing.find((row) => row.version === record.version);
      const merged: SignatureRecord = {
        ...(local ?? {}),
        ...record,
        versionId,
        dataUrl: local?.dataUrl || record.dataUrl,
      };
      await database.put('signatures', { key: versionId, payload: await wrap(merged) });
    }
    const activeVersion = incoming.find((record) => record.active)?.version;
    const all = await listSignatures(classId);
    for (const row of all) {
      const nextActive = activeVersion !== undefined && row.version === activeVersion;
      if (row.active !== nextActive) {
        await database.put('signatures', {
          key: row.versionId,
          payload: await wrap({ ...row, active: nextActive }),
        });
      }
    }
  }
}

export async function listSignatures(classId: string): Promise<SignatureRecord[]> {
  const database = await db();
  const rows = await database.getAll('signatures');
  const records = await Promise.all(rows.map((row) => unwrap<SignatureRecord>(row.payload)));
  return records
    .filter((record) => record.classId === classId)
    .sort((a, b) => a.version - b.version);
}

export async function activeSignature(classId: string): Promise<SignatureRecord | null> {
  return (await listSignatures(classId)).find((record) => record.active) ?? null;
}

/** Issued reports are immutable. Re-adding identical content is a no-op. */
export async function addIssuedReport(record: IssuedReportRecord): Promise<void> {
  if (record.previousReportId) {
    const previous = await getIssuedReport(record.previousReportId);
    if (!previous) throw new Error('The issued report being corrected does not exist.');
  }
  const existing = await getIssuedReport(record.reportId);
  if (existing) {
    if (
      existing.checksum !== record.checksum ||
      existing.version !== record.version ||
      existing.templateVersion !== record.templateVersion ||
      existing.signatureVersion !== record.signatureVersion ||
      (existing.pdfChecksum && record.pdfChecksum && existing.pdfChecksum !== record.pdfChecksum)
    ) {
      throw new Error('Issued reports are immutable. Create a reissue with a reason.');
    }
    return;
  }
  const database = await db();
  await database.put('issued', { key: record.reportId, payload: await wrap(record) });
}

export async function getIssuedReport(reportId: string): Promise<IssuedReportRecord | null> {
  const database = await db();
  const row = await database.get('issued', reportId);
  return row ? unwrap<IssuedReportRecord>(row.payload) : null;
}

export async function listIssuedReports(classId: string): Promise<IssuedReportRecord[]> {
  const database = await db();
  const rows = await database.getAll('issued');
  const records = await Promise.all(rows.map((row) => unwrap<IssuedReportRecord>(row.payload)));
  return records
    .filter((record) => record.classId === classId)
    .sort((a, b) => a.issuedAt.localeCompare(b.issuedAt) || a.version - b.version);
}

/**
 * Attaches a verified cloud PDF to an existing local issued record that has no
 * PDF yet. It never changes the snapshot, checksum, version or signature.
 */
export async function attachRecoveredIssuedPdf(
  reportId: string,
  pdfBase64: string,
  pdfChecksum: string,
): Promise<void> {
  const existing = await getIssuedReport(reportId);
  if (!existing) throw new Error('Issued report not found.');
  if (existing.pdfBase64 && existing.pdfChecksum !== pdfChecksum) {
    throw new Error('A different PDF is already stored for this issued report.');
  }
  const database = await db();
  await database.put('issued', {
    key: reportId,
    payload: await wrap({
      ...existing,
      pdfBase64,
      pdfChecksum,
      hasPdf: true,
    }),
  });
}

/**
 * Replaces a redacted recovery-export placeholder with the authoritative cloud
 * issued record. A normal immutable record can never be replaced this way.
 */
export async function replaceRedactedIssuedReport(record: IssuedReportRecord): Promise<void> {
  const existing = await getIssuedReport(record.reportId);
  if (!existing) throw new Error('Issued report not found.');
  if (!existing.snapshotRedacted) {
    throw new Error('Only a redacted recovery placeholder can be replaced by school records.');
  }
  const database = await db();
  await database.put('issued', { key: record.reportId, payload: await wrap(record) });
}

/** Test/recovery helper: removes local signature versions without touching issued reports. */
export async function clearSignatureData(): Promise<void> {
  const database = await db();
  await database.clear('signatures');
}

/** Test/recovery helper: removes local issued records without touching anything else. */
export async function clearIssuedReports(): Promise<void> {
  const database = await db();
  await database.clear('issued');
}

/** Issued reports have no update path. Reissue creates a new immutable record. */
export async function amendIssuedReport(): Promise<never> {
  throw new Error('Issued reports are immutable. Create a reissue with a reason.');
}

export async function addIssuedOrderOfMerit(record: IssuedOrderOfMeritRecord): Promise<void> {
  if (record.previousIssueId && record.syncState !== 'synced') {
    const previous = await getIssuedOrderOfMerit(record.previousIssueId);
    if (!previous) throw new Error('The issued Order of Merit being corrected does not exist.');
  }
  if (record.previousIssueId && !record.reason?.trim()) {
    throw new Error('A reissue requires a reason.');
  }
  const existing = await getIssuedOrderOfMerit(record.issueId);
  if (existing && existing.checksum !== record.checksum) {
    throw new Error('Issued Order of Merit documents are immutable. Create a reissue instead.');
  }
  const database = await db();
  await database.put('orderOfMerit', {
    key: record.issueId,
    payload: await wrap(record),
  });
}

export async function getIssuedOrderOfMerit(
  issueId: string,
): Promise<IssuedOrderOfMeritRecord | null> {
  const database = await db();
  const row = await database.get('orderOfMerit', issueId);
  return row ? unwrap<IssuedOrderOfMeritRecord>(row.payload) : null;
}

export async function listIssuedOrderOfMerit(classId: string): Promise<IssuedOrderOfMeritRecord[]> {
  const database = await db();
  const rows = await database.getAll('orderOfMerit');
  const records = await Promise.all(
    rows.map((row) => unwrap<IssuedOrderOfMeritRecord>(row.payload)),
  );
  return records
    .filter((record) => record.classId === classId)
    .sort((a, b) => a.version - b.version);
}
