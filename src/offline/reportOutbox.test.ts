import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { ReportGatewayError, type ReportSyncGateway } from '../cloud/reportGateway';
import { emptyManualFields } from '../domain/reportSheet';
import {
  clearReportFieldData,
  getReportFieldOperation,
  getReportFields,
  listReportFieldOperations,
  reportFieldKey,
  saveReportFields,
} from './reportDb';
import {
  drainReportOutbox,
  queueReportFieldChange,
  recoverPendingFieldRecord,
} from './reportOutbox';

function gateway(overrides: Partial<ReportSyncGateway> = {}): ReportSyncGateway {
  return {
    configured: true,
    saveFields: async () => ({ savedAt: '2026-12-17T10:00:00.000Z' }),
    uploadSignature: async () => ({ version: 1, uploadedAt: '' }),
    issue: async () => ({
      reportId: 'r',
      version: 1,
      checksum: '',
      issuedAt: '',
    }),
    storeIssuedPdf: async () => ({ storedAt: '' }),
    listIssuedReportsPage: async () => ({ rows: [], continueCursor: '', isDone: true }),
    issuedReportArtifact: async () => {
      throw new Error('not used');
    },
    listReportFields: async () => [],
    listHeadSignatures: async () => [],
    recordSbaImport: async () => ({ recordedAt: '', duplicate: false }),
    ...overrides,
  };
}

const base = { classId: 'c1', termId: 't1', learnerId: 'l1' };
const fields = { ...emptyManualFields(), classTeacherRemarks: 'Exact raw text', attendance: '90' };

beforeEach(async () => {
  await clearReportFieldData();
  // Use unique IDs per test as an additional isolation guard.
  base.classId = `c-${crypto.randomUUID()}`;
});

describe('durable report-field outbox', () => {
  it('persists locally before any cloud call and waits after network failure', async () => {
    const operation = await queueReportFieldChange({
      ...base,
      fields,
      changedFields: ['classTeacherRemarks'],
    });
    const local = await getReportFields(reportFieldKey(base.classId, base.termId, base.learnerId));
    expect(local?.fields.classTeacherRemarks).toBe('Exact raw text');
    expect(local?.syncState).toBe('waiting');
    const first = await drainReportOutbox(
      gateway({
        saveFields: async () => {
          throw new ReportGatewayError('NETWORK', 'offline');
        },
      }),
    );
    expect(first.waiting).toBe(1);
    const stored = await getReportFieldOperation(operation.operationId);
    expect(stored?.status).toBe('waiting');
    expect(stored?.fields.classTeacherRemarks).toBe('Exact raw text');
    expect(
      (await getReportFields(reportFieldKey(base.classId, base.termId, base.learnerId)))?.fields
        .classTeacherRemarks,
    ).toBe('Exact raw text');
  });

  it('retries after reload/recovery with the same stable operation ID and exact values', async () => {
    const operation = await queueReportFieldChange({ ...base, fields });
    await drainReportOutbox(
      gateway({
        saveFields: async () => {
          throw new ReportGatewayError('NETWORK', 'offline');
        },
      }),
    );
    // Simulate a new PWA session: the operation is still queued.
    const pending = await getReportFieldOperation(operation.operationId);
    expect(pending?.status).toBe('waiting');
    const seen: string[] = [];
    const second = await drainReportOutbox(
      gateway({
        saveFields: async (args) => {
          seen.push(args.operationId);
          expect(args.fields).toEqual(fields);
          return { savedAt: '2026-12-17T11:00:00.000Z' };
        },
      }),
    );
    expect(seen).toEqual([operation.operationId]);
    expect(second.syncedLearners).toBe(1);
    expect((await getReportFieldOperation(operation.operationId))?.status).toBe('synced');
    expect(
      (await getReportFields(reportFieldKey(base.classId, base.termId, base.learnerId)))?.syncState,
    ).toBe('synced');
  });

  it('keeps concurrent edits ordered and sends the latest raw value', async () => {
    await queueReportFieldChange({
      ...base,
      fields: { ...fields, classTeacherRemarks: 'First' },
      changedFields: ['classTeacherRemarks'],
    });
    await queueReportFieldChange({
      ...base,
      fields: { ...fields, classTeacherRemarks: 'Second' },
      changedFields: ['classTeacherRemarks'],
    });
    const sent: string[] = [];
    await drainReportOutbox(
      gateway({
        saveFields: async (args) => {
          sent.push(args.fields.classTeacherRemarks);
          return { savedAt: '2026-12-17T11:00:00.000Z' };
        },
      }),
    );
    expect(sent).toEqual(['Second']);
    const ops = await listReportFieldOperations({ ...base });
    expect(ops.every((op) => op.status === 'synced')).toBe(true);
  });

  it('isolates learners so one failure does not block another', async () => {
    const second = { ...base, learnerId: 'l2' };
    await queueReportFieldChange({ ...base, fields });
    await queueReportFieldChange({
      ...second,
      fields: { ...emptyManualFields(), interest: 'Music' },
    });
    const summary = await drainReportOutbox(
      gateway({
        saveFields: async (args) => {
          if (args.learnerId === 'l1') throw new ReportGatewayError('NETWORK', 'offline');
          return { savedAt: '2026-12-17T11:00:00.000Z' };
        },
      }),
    );
    expect(summary.syncedLearners).toBe(1);
    expect(summary.waiting).toBe(1);
    expect(
      (await getReportFields(reportFieldKey(second.classId, second.termId, 'l2')))?.syncState,
    ).toBe('synced');
    expect(
      (await getReportFields(reportFieldKey(base.classId, base.termId, 'l1')))?.syncState,
    ).toBe('waiting');
  });

  it('tracks permission-required and rejected states without claiming cloud success', async () => {
    await queueReportFieldChange({ ...base, fields });
    const denied = await drainReportOutbox(
      gateway({
        saveFields: async () => {
          throw new ReportGatewayError('FORBIDDEN', 'Only the Class Teacher can save.');
        },
      }),
    );
    expect(denied.permissionRequired).toBe(1);
    expect(
      (await getReportFields(reportFieldKey(base.classId, base.termId, 'l1')))?.syncState,
    ).toBe('permission-required');

    const other = { ...base, learnerId: 'l2' };
    await queueReportFieldChange({ ...other, fields });
    const rejected = await drainReportOutbox(
      gateway({
        saveFields: async (args) => {
          if (args.learnerId === 'l2') throw new ReportGatewayError('VALIDATION', 'Field too long');
          return { savedAt: '2026-12-17T11:00:00.000Z' };
        },
      }),
    );
    expect(rejected.rejected).toBe(1);
    expect(
      (await getReportFields(reportFieldKey(base.classId, base.termId, 'l2')))?.syncState,
    ).toBe('rejected');
  });

  it('recovers an older pending local record that has no outbox row', async () => {
    const key = reportFieldKey('legacy-c', 't1', 'l1');
    await saveReportFields({
      key,
      classId: 'legacy-c',
      termId: 't1',
      learnerId: 'l1',
      fields: { ...emptyManualFields(), interest: 'Art' },
      updatedAt: '2026-12-17T09:00:00.000Z',
      syncState: 'local',
    });
    const record = (await getReportFields(key))!;
    const operation = await recoverPendingFieldRecord(record);
    expect(operation.status).toBe('waiting');
    expect(operation.fields.interest).toBe('Art');
    expect((await listReportFieldOperations({ classId: 'legacy-c' })).length).toBeGreaterThan(0);
  });

  it('server duplicate operation acknowledgement completes without resending a second row', async () => {
    const operation = await queueReportFieldChange({ ...base, fields });
    const calls: string[] = [];
    await drainReportOutbox(
      gateway({
        saveFields: async (args) => {
          calls.push(args.operationId);
          return { savedAt: '2026-12-17T11:00:00.000Z', duplicate: true };
        },
      }),
    );
    await drainReportOutbox(
      gateway({
        saveFields: async (args) => {
          calls.push(args.operationId);
          return { savedAt: '2026-12-17T11:00:00.000Z' };
        },
      }),
    );
    expect(calls).toEqual([operation.operationId]);
    expect((await getReportFieldOperation(operation.operationId))?.status).toBe('synced');
  });
  it('marks a stale cloud conflict as rejected instead of retrying blindly', async () => {
    await queueReportFieldChange({ ...base, fields });
    const summary = await drainReportOutbox(
      gateway({
        saveFields: async () => {
          throw new ReportGatewayError(
            'CONFLICT',
            'Report fields changed on another device. Restore the school record and re-enter this edit.',
          );
        },
      }),
    );
    expect(summary.rejected).toBe(1);
    expect(
      (await getReportFields(reportFieldKey(base.classId, base.termId, base.learnerId)))?.syncState,
    ).toBe('rejected');
    const stored = (
      await listReportFieldOperations({
        classId: base.classId,
        termId: base.termId,
        learnerId: base.learnerId,
      })
    )[0];
    expect(stored?.status).toBe('rejected');
  });
});
