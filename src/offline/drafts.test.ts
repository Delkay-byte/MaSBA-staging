import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createVault, isEncrypted, lockVault, unlockVault } from './crypto';
import {
  clearDrafts,
  deleteDraft,
  deleteDrafts,
  draftKeyFor,
  readDrafts,
  saveDraft,
} from './drafts';

const PASSPHRASE = 'synthetic-draft-passphrase-2026';

beforeEach(async () => {
  lockVault();
  await clearDrafts();
});

describe('raw mark drafts', () => {
  it('restores an exact incomplete value after a remount', async () => {
    await saveDraft('learner_1:component_1', { value: '12.' });
    await saveDraft('learner_1:component_2', { value: '7,5' });
    const restored = await readDrafts();
    expect(restored['learner_1:component_1']?.value).toBe('12.');
    expect(restored['learner_1:component_2']?.value).toBe('7,5');
  });

  it('keeps an invalid raw value and its error text', async () => {
    await saveDraft('learner_2:component_1', { value: '999', error: 'Maximum is 50.' });
    const restored = await readDrafts();
    expect(restored['learner_2:component_1']).toEqual({
      value: '999',
      error: 'Maximum is 50.',
    });
  });

  it('removes a draft only after it is explicitly cleared', async () => {
    await saveDraft('learner_3:component_1', { value: '4' });
    await deleteDraft('learner_3:component_1');
    expect((await readDrafts())['learner_3:component_1']).toBeUndefined();
  });

  it('encrypts drafts when the recovery vault is unlocked', async () => {
    await createVault(PASSPHRASE);
    await saveDraft('learner_4:component_1', { value: 'confidential 18' });
    lockVault();
    await expect(readDrafts()).rejects.toThrow(/Unlock|encrypted/i);
    expect(await unlockVault(PASSPHRASE)).toBe(true);
    expect((await readDrafts())['learner_4:component_1']?.value).toBe('confidential 18');
    expect(isEncrypted('enc:v1:{}')).toBe(true);
  });

  it('keeps the exact draft under the stable class/term/subject/learner/component key', async () => {
    const key = draftKeyFor({
      classId: 'class_1',
      termId: 'term_1',
      subjectId: 'subject_1',
      learnerId: 'learner_9',
      componentId: 'component_3',
    });
    await saveDraft(key, {
      value: '12.',
      classId: 'class_1',
      termId: 'term_1',
      subjectId: 'subject_1',
      learnerId: 'learner_9',
      componentId: 'component_3',
    });
    const restored = await readDrafts();
    expect(restored[key]?.value).toBe('12.');
    expect(restored[key]?.subjectId).toBe('subject_1');
    expect(restored[key]?.learnerId).toBe('learner_9');
  });

  it('deletes a committed batch of drafts in one call and leaves others', async () => {
    await saveDraft('a', { value: '1' });
    await saveDraft('b', { value: '2' });
    await saveDraft('c', { value: '3' });
    await deleteDrafts(['a', 'b']);
    const restored = await readDrafts();
    expect(restored.a).toBeUndefined();
    expect(restored.b).toBeUndefined();
    expect(restored.c?.value).toBe('3');
  });
});
