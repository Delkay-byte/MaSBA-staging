import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  addIssuedOrderOfMerit,
  getIssuedOrderOfMerit,
  listIssuedOrderOfMerit,
  type IssuedOrderOfMeritRecord,
} from './reportDb';

function record(overrides: Partial<IssuedOrderOfMeritRecord> = {}): IssuedOrderOfMeritRecord {
  return {
    issueId: 'oom_1',
    version: 1,
    classId: 'class_1',
    termId: 'term_1',
    issueDate: '2026-12-17',
    snapshotJson: JSON.stringify({ title: 'ORDER OF MERIT BASIC ONE' }),
    checksum: 'checksum-1',
    templateVersion: 'tpl-1',
    resultSignature: 'sig-1',
    issuedAt: '2026-12-17T10:00:00.000Z',
    issuedBy: 'Teacher',
    syncState: 'local',
    ...overrides,
  };
}

describe('issued Order of Merit local storage', () => {
  it('stores versions and lists only the requested class', async () => {
    await addIssuedOrderOfMerit(record({ issueId: 'oom_list_1', classId: 'class_list' }));
    await addIssuedOrderOfMerit(
      record({
        issueId: 'oom_list_2',
        classId: 'class_list',
        version: 2,
        previousIssueId: 'oom_list_1',
        reason: 'Corrected mark',
        checksum: 'checksum-2',
      }),
    );
    await addIssuedOrderOfMerit(record({ issueId: 'oom_other', classId: 'class_other' }));
    const rows = await listIssuedOrderOfMerit('class_list');
    expect(rows.map((row) => row.version)).toEqual([1, 2]);
    expect((await getIssuedOrderOfMerit('oom_list_2'))?.reason).toBe('Corrected mark');
  });

  it('refuses to overwrite an issued document with different content', async () => {
    await addIssuedOrderOfMerit(record({ issueId: 'oom_immutable' }));
    await expect(
      addIssuedOrderOfMerit(record({ issueId: 'oom_immutable', checksum: 'different' })),
    ).rejects.toThrow(/immutable/i);
    // The identical cloud refresh is allowed.
    await addIssuedOrderOfMerit(record({ issueId: 'oom_immutable', syncState: 'synced' }));
  });

  it('requires a reason and an existing previous version for a reissue', async () => {
    await expect(
      addIssuedOrderOfMerit(
        record({
          issueId: 'oom_reissue',
          version: 2,
          previousIssueId: 'oom_missing',
          reason: 'Fix',
        }),
      ),
    ).rejects.toThrow(/previous|corrected/i);
    await addIssuedOrderOfMerit(record({ issueId: 'oom_base' }));
    await expect(
      addIssuedOrderOfMerit(
        record({ issueId: 'oom_reissue_2', version: 2, previousIssueId: 'oom_base' }),
      ),
    ).rejects.toThrow(/reason/i);
  });
});
