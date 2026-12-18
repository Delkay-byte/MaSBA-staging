/**
 * Durable report-field cloud outbox.
 *
 * The local value and its operation are written in one IndexedDB transaction
 * before any cloud call. Operations carry stable IDs. Sending the latest
 * mutation for each learner keeps concurrent edits ordered and prevents a
 * stale retry from overwriting newer text, while a failure for one learner
 * never blocks another learner.
 */
import type { ReportSyncGateway } from '../cloud/reportGateway';
import { createReportGateway, ReportGatewayError } from '../cloud/reportGateway';
import type { ReportManualFields } from '../domain/reportSheet';
import {
  deriveReportSyncState,
  enqueueReportFieldOperation,
  getReportFields,
  listReportFieldOperations,
  persistReportFieldMutation,
  reportFieldKey,
  saveReportFields,
  updateReportFieldOperation,
  type ReportFieldOperation,
  type ReportFieldRecord,
  type ReportSyncState,
} from './reportDb';

export const REPORT_FIELD_LABELS: Record<keyof ReportManualFields, string> = {
  attendance: 'attendance',
  outOf: 'outOf',
  attitudeConduct: 'attitudeConduct',
  interest: 'interest',
  classTeacherRemarks: 'classTeacherRemarks',
  promotedTo: 'promotedTo',
};

function newOperationId(classId: string, termId: string, learnerId: string): string {
  return `reportfield:${classId}:${termId}:${learnerId}:${crypto.randomUUID()}`;
}

/** Persists a raw field change locally and queues it for cloud sync. */
export async function queueReportFieldChange(args: {
  classId: string;
  termId: string;
  learnerId: string;
  fields: ReportManualFields;
  changedFields?: (keyof ReportManualFields)[];
}): Promise<ReportFieldOperation> {
  const key = reportFieldKey(args.classId, args.termId, args.learnerId);
  const previous = await getReportFields(key);
  const changedFields =
    args.changedFields ??
    (Object.keys(REPORT_FIELD_LABELS) as (keyof ReportManualFields)[]).filter(
      (field) => (previous?.fields[field] ?? '') !== args.fields[field],
    );
  // Keep operation timestamps strictly increasing per learner so rapid edits
  // in the same millisecond cannot reorder and send an older raw value.
  const previousTime = previous?.updatedAt ? Date.parse(previous.updatedAt) : 0;
  const at = new Date(Math.max(Date.now(), previousTime + 1)).toISOString();
  const record: ReportFieldRecord = {
    key,
    classId: args.classId,
    termId: args.termId,
    learnerId: args.learnerId,
    fields: { ...args.fields },
    updatedAt: at,
    syncState: 'waiting',
    lastSyncedAt: previous?.lastSyncedAt,
  };
  const operation: ReportFieldOperation = {
    operationId: newOperationId(args.classId, args.termId, args.learnerId),
    classId: args.classId,
    termId: args.termId,
    learnerId: args.learnerId,
    fields: { ...args.fields },
    changedFields: [...changedFields],
    createdAt: at,
    updatedAt: at,
    baseUpdatedAt: previous?.lastSyncedAt,
    status: 'waiting',
    retryCount: 0,
  };
  await persistReportFieldMutation(record, operation);
  emitReportOutboxChange();
  return operation;
}

/** Used when the PWA returns with an older local pending record and no operation. */
export async function recoverPendingFieldRecord(
  record: ReportFieldRecord,
): Promise<ReportFieldOperation> {
  const existing = await listReportFieldOperations({
    classId: record.classId,
    termId: record.termId,
    learnerId: record.learnerId,
  });
  if (existing.some((operation) => operation.status !== 'synced')) {
    return existing[existing.length - 1]!;
  }
  const at = new Date().toISOString();
  const operation: ReportFieldOperation = {
    operationId: newOperationId(record.classId, record.termId, record.learnerId),
    classId: record.classId,
    termId: record.termId,
    learnerId: record.learnerId,
    fields: { ...record.fields },
    changedFields: Object.keys(record.fields),
    createdAt: at,
    updatedAt: at,
    baseUpdatedAt: record.lastSyncedAt,
    status: 'waiting',
    retryCount: 0,
  };
  await enqueueReportFieldOperation(operation);
  return operation;
}

export interface ReportOutboxSummary {
  attemptedLearners: number;
  syncedLearners: number;
  waiting: number;
  rejected: number;
  permissionRequired: number;
  skipped: boolean;
}

type Listener = () => void;
const listeners = new Set<Listener>();
export function subscribeReportOutbox(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function emitReportOutboxChange(): void {
  listeners.forEach((listener) => listener());
}

function classifyFailure(error: unknown): {
  status: ReportFieldOperation['status'];
  retryable: boolean;
  message: string;
} {
  const code = error instanceof ReportGatewayError ? error.code : 'UNKNOWN';
  const message = error instanceof Error ? error.message : 'Cloud report sync failed.';
  if (code === 'FORBIDDEN') return { status: 'permission-required', retryable: false, message };
  if (
    code === 'VALIDATION' ||
    code === 'INTEGRITY' ||
    code === 'NOT_FOUND' ||
    code === 'CONFLICT'
  ) {
    return { status: 'rejected', retryable: false, message };
  }
  if (code === 'UNAUTHENTICATED') return { status: 'waiting', retryable: true, message };
  return { status: 'waiting', retryable: true, message };
}

async function refreshFieldRecordState(
  operation: ReportFieldOperation,
  patchRecord: Partial<ReportFieldRecord>,
): Promise<void> {
  const key = reportFieldKey(operation.classId, operation.termId, operation.learnerId);
  const record = await getReportFields(key);
  if (!record) return;
  const operations = await listReportFieldOperations({
    classId: operation.classId,
    termId: operation.termId,
    learnerId: operation.learnerId,
  });
  const syncState: ReportSyncState = deriveReportSyncState(record, operations);
  await saveReportFields({
    ...record,
    ...patchRecord,
    syncState,
  });
}

function defaultGateway(): ReportSyncGateway | null {
  const gateway = createReportGateway();
  return gateway.configured ? gateway : null;
}

/**
 * Sends due operations. Safe to call repeatedly; an in-flight run is reused.
 * The optional gateway is for isolated tests.
 */
let inFlight: Promise<ReportOutboxSummary> | null = null;
export function drainReportOutbox(
  gatewayOverride?: ReportSyncGateway | null,
  options: { respectBackoff?: boolean } = {},
): Promise<ReportOutboxSummary> {
  if (inFlight) return inFlight;
  inFlight = runDrain(gatewayOverride, options).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function runDrain(
  gatewayOverride?: ReportSyncGateway | null,
  options: { respectBackoff?: boolean } = {},
): Promise<ReportOutboxSummary> {
  const summary: ReportOutboxSummary = {
    attemptedLearners: 0,
    syncedLearners: 0,
    waiting: 0,
    rejected: 0,
    permissionRequired: 0,
    skipped: false,
  };
  const gateway = gatewayOverride === undefined ? defaultGateway() : gatewayOverride;
  if (!gateway) {
    summary.skipped = true;
    return summary;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    summary.skipped = true;
    return summary;
  }
  const all = await listReportFieldOperations();
  const now = Date.now();
  const active = all.filter(
    (operation) => operation.status === 'waiting' || operation.status === 'syncing',
  );
  // Latest operation per learner wins. Older waiting operations are superseded
  // when that latest snapshot is acknowledged.
  const latestByLearner = new Map<string, ReportFieldOperation>();
  for (const operation of active) {
    const key = `${operation.classId}::${operation.termId}::${operation.learnerId}`;
    const current = latestByLearner.get(key);
    if (!current || operation.createdAt >= current.createdAt) {
      latestByLearner.set(key, operation);
    }
  }
  for (const latest of latestByLearner.values()) {
    if (options.respectBackoff && latest.nextAttemptAt && latest.nextAttemptAt > now) {
      summary.waiting += 1;
      continue;
    }
    summary.attemptedLearners += 1;
    await updateReportFieldOperation(latest.operationId, {
      status: 'syncing',
      lastError: undefined,
    });
    await refreshFieldRecordState(latest, {});
    emitReportOutboxChange();
    try {
      const result = await gateway.saveFields({
        classId: latest.classId,
        termId: latest.termId,
        learnerId: latest.learnerId,
        fields: latest.fields,
        changedFields: latest.changedFields,
        baseUpdatedAt: latest.baseUpdatedAt,
        operationId: latest.operationId,
      });
      const serverSavedAt = result.savedAt;
      const siblings = await listReportFieldOperations({
        classId: latest.classId,
        termId: latest.termId,
        learnerId: latest.learnerId,
      });
      for (const sibling of siblings) {
        if (
          sibling.createdAt <= latest.createdAt &&
          (sibling.status === 'waiting' ||
            sibling.status === 'syncing' ||
            sibling.status === 'rejected' ||
            sibling.status === 'permission-required')
        ) {
          await updateReportFieldOperation(sibling.operationId, {
            status: 'synced',
            lastError: undefined,
            nextAttemptAt: undefined,
            serverSavedAt,
          });
        }
      }
      // A newer local mutation may have arrived while this request was in flight.
      const key = reportFieldKey(latest.classId, latest.termId, latest.learnerId);
      const record = await getReportFields(key);
      if (record) {
        const after = await listReportFieldOperations({
          classId: latest.classId,
          termId: latest.termId,
          learnerId: latest.learnerId,
        });
        const hasNewerPending = after.some(
          (operation) =>
            operation.createdAt > latest.createdAt &&
            (operation.status === 'waiting' || operation.status === 'syncing'),
        );
        await saveReportFields({
          ...record,
          syncState: hasNewerPending ? 'waiting' : 'synced',
          lastSyncedAt: serverSavedAt,
          lastError: undefined,
        });
      }
      summary.syncedLearners += 1;
    } catch (error) {
      const failure = classifyFailure(error);
      const retryCount = latest.retryCount + 1;
      const nextAttemptAt = failure.retryable
        ? Date.now() + Math.min(60_000, 1000 * 2 ** Math.min(retryCount, 6))
        : undefined;
      await updateReportFieldOperation(latest.operationId, {
        status: failure.status,
        retryCount,
        lastError: failure.message,
        nextAttemptAt,
      });
      await refreshFieldRecordState(latest, { lastError: failure.message });
      if (failure.status === 'rejected') summary.rejected += 1;
      else if (failure.status === 'permission-required') summary.permissionRequired += 1;
      else summary.waiting += 1;
      // Continue with the next learner; one learner never blocks another.
    }
    emitReportOutboxChange();
  }
  return summary;
}

let stopHandle: (() => void) | null = null;

/** Starts background retry after reload, PWA restart and connectivity return. */
export function startReportOutbox(): () => void {
  if (stopHandle) return stopHandle;
  const tick = (respectBackoff = false) => {
    void drainReportOutbox(undefined, { respectBackoff }).catch(() => undefined);
  };
  const onOnline = () => tick(false);
  const onVisible = () => {
    if (document.visibilityState === 'visible') tick(false);
  };
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisible);
  const timer = window.setInterval(() => tick(true), 5000);
  tick(false);
  stopHandle = () => {
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', onVisible);
    window.clearInterval(timer);
    stopHandle = null;
  };
  return stopHandle;
}

/** Retries waiting operations that previously needed permission or were rejected. */
export async function retryReportFieldOperations(operationIds: string[]): Promise<void> {
  for (const operationId of operationIds) {
    await updateReportFieldOperation(operationId, {
      status: 'waiting',
      nextAttemptAt: undefined,
      lastError: undefined,
    });
  }
  emitReportOutboxChange();
  await drainReportOutbox();
}
