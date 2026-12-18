import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  addIssuedReport,
  addSignature,
  amendIssuedReport,
  getIssuedReport,
  getMeta,
  getReportFields,
  listIssuedReports,
  listReportFields,
  listSignatures,
  mergeSignatures,
  replaceRedactedIssuedReport,
  reportFieldKey,
  saveReportFields,
  setMeta,
  type IssuedReportRecord,
  type SignatureRecord,
} from './reportDb';
import { emptyManualFields } from '../domain/reportSheet';

const key = reportFieldKey('c1', 't1', 'l1');

describe('report local storage', () => {
  it('saves incomplete manual fields and restores the exact text', async () => {
    const fields = {
      ...emptyManualFields(),
      classTeacherRemarks: 'Still drafting…',
      attendance: '0',
    };
    await saveReportFields({
      key,
      classId: 'c1',
      termId: 't1',
      learnerId: 'l1',
      fields,
      updatedAt: '2026-12-16T00:00:00.000Z',
      syncState: 'waiting',
    });
    expect(await getReportFields(key)).toMatchObject({ fields, syncState: 'waiting' });
    expect((await listReportFields('c1', 't1'))[0].fields.classTeacherRemarks).toBe(
      'Still drafting…',
    );
  });

  it('does not return another learner or class fields', async () => {
    const otherKey = reportFieldKey('c2', 't2', 'l2');
    await saveReportFields({
      key: otherKey,
      classId: 'c2',
      termId: 't2',
      learnerId: 'l2',
      fields: { ...emptyManualFields(), interest: 'Ama only' },
      updatedAt: '2026-12-16T00:00:00.000Z',
      syncState: 'local',
    });
    expect(await getReportFields(reportFieldKey('c2', 't2', 'l3'))).toBeNull();
    expect(await getMeta('nextTerm::c2::t2')).toBeNull();
    await setMeta('nextTerm::c2::t2', '15 January 2027');
    expect(await getMeta('nextTerm::c2::t2')).toBe('15 January 2027');
  });

  it('keeps one active signature and a full history', async () => {
    const base: SignatureRecord = {
      versionId: 'sig1',
      classId: 'c3',
      version: 1,
      dataUrl: 'data:image/png;base64,AAA',
      width: 600,
      height: 200,
      sizeBytes: 4000,
      uploader: 'Teacher A',
      uploadedAt: '2026-12-16T00:00:00.000Z',
      active: false,
    };
    await addSignature(base);
    await addSignature({
      ...base,
      versionId: 'sig2',
      classId: 'c3',
      version: 2,
      uploadedAt: '2026-12-17T00:00:00.000Z',
    });
    const rows = await listSignatures('c3');
    expect(rows.map((row) => row.version)).toEqual([1, 2]);
    expect(rows.filter((row) => row.active).map((row) => row.version)).toEqual([2]);
    expect((await listSignatures('c4')).length).toBe(0);
  });

  it('reconciles a cloud signature replacement and keeps one active version', async () => {
    const classId = `c-${crypto.randomUUID()}`;
    const base: SignatureRecord = {
      versionId: `sig:${classId}:v1`,
      classId,
      version: 1,
      dataUrl: 'data:image/png;base64,LOCAL_V1',
      width: 600,
      height: 200,
      sizeBytes: 4000,
      uploader: 'Teacher A',
      uploadedAt: '2026-12-16T00:00:00.000Z',
      active: true,
    };
    await addSignature(base);
    await mergeSignatures([
      { ...base, active: false },
      {
        ...base,
        versionId: `sig:${classId}:v2`,
        version: 2,
        dataUrl: 'data:image/png;base64,CLOUD_V2',
        uploader: 'School record',
        uploadedAt: '2026-12-17T00:00:00.000Z',
        active: true,
        reason: 'Replaced on another device',
      },
    ]);
    const rows = await listSignatures(classId);
    expect(rows.map((row) => row.version)).toEqual([1, 2]);
    expect(rows.filter((row) => row.active).map((row) => row.version)).toEqual([2]);
    // The local image for an existing version is not overwritten by metadata.
    expect(rows[0]?.dataUrl).toBe('data:image/png;base64,LOCAL_V1');
  });

  it('only replaces an issued record through the redacted-placeholder path', async () => {
    const base: IssuedReportRecord = {
      reportId: 'r-redacted',
      version: 1,
      classId: 'c6',
      termId: 't6',
      learnerId: 'l6',
      snapshotJson: '{"signature":null}',
      checksum: 'a'.repeat(64),
      templateVersion: 'v1',
      badgeVersion: 'b1',
      signatureVersion: '1',
      issuedAt: '2026-12-16T00:00:00.000Z',
      issuedBy: 'Teacher A',
      snapshotRedacted: true,
    };
    await addIssuedReport(base);
    await replaceRedactedIssuedReport({
      ...base,
      snapshotJson: '{"signature":"data:image/png;base64,FULL"}',
      checksum: 'b'.repeat(64),
      snapshotRedacted: undefined,
      hasPdf: true,
    });
    expect(await getIssuedReport('r-redacted')).toMatchObject({
      checksum: 'b'.repeat(64),
      hasPdf: true,
    });
    await expect(
      replaceRedactedIssuedReport({ ...base, snapshotJson: '{"tampered":true}' }),
    ).rejects.toThrow(/redacted recovery placeholder/i);
  });

  it('treats issued reports as immutable and reissue as a new record', async () => {
    const base: IssuedReportRecord = {
      reportId: 'r1',
      version: 1,
      classId: 'c5',
      termId: 't5',
      learnerId: 'l5',
      snapshotJson: '{"name":"Ama"}',
      checksum: 'abc',
      templateVersion: 'v1',
      badgeVersion: 'b1',
      signatureVersion: '1',
      issuedAt: '2026-12-16T00:00:00.000Z',
      issuedBy: 'Teacher A',
    };
    await addIssuedReport(base);
    await addIssuedReport({
      ...base,
      reportId: 'r2',
      version: 2,
      previousReportId: 'r1',
      reason: 'Corrected remarks',
      issuedAt: '2026-12-17T00:00:00.000Z',
    });
    expect(await getIssuedReport('r1')).toMatchObject({
      snapshotJson: '{"name":"Ama"}',
      version: 1,
    });
    expect((await listIssuedReports('c5')).map((row) => row.version)).toEqual([1, 2]);
    await expect(amendIssuedReport()).rejects.toThrow('immutable');
    await expect(
      addIssuedReport({ ...base, reportId: 'r3', previousReportId: 'missing' }),
    ).rejects.toThrow();
  });
});
