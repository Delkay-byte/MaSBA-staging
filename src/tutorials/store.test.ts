import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearProgress,
  emptyProgress,
  loadProgress,
  saveProgress,
  teacherStorageKey,
} from './store';

beforeEach(() => {
  localStorage.clear();
});

describe('tutorial progress storage', () => {
  it('keeps a separate record for each teacher on the same device', () => {
    const first = teacherStorageKey({ name: 'Teacher One' });
    const second = teacherStorageKey({ email: 'teacher.two@example.com' });
    expect(first).not.toBe(second);
    saveProgress(first, { ...emptyProgress(), completed: ['app-tour'] });
    expect(loadProgress(first).completed).toEqual(['app-tour']);
    expect(loadProgress(second).completed).toEqual([]);
  });

  it('round-trips progress and updates the timestamp', () => {
    const key = teacherStorageKey({ name: 'Synthetic Teacher' });
    saveProgress(key, {
      ...emptyProgress(),
      seenWelcome: true,
      lastStep: { 'marks-entry': 3 },
      dismissed: ['backup'],
    });
    const loaded = loadProgress(key);
    expect(loaded.seenWelcome).toBe(true);
    expect(loaded.lastStep['marks-entry']).toBe(3);
    expect(loaded.dismissed).toEqual(['backup']);
    expect(Date.parse(loaded.updatedAt)).toBeGreaterThan(0);
  });

  it('recovers from damaged or missing records', () => {
    const key = teacherStorageKey({ name: 'Teacher' });
    localStorage.setItem(key, '{not json');
    expect(loadProgress(key).completed).toEqual([]);
    expect(loadProgress('missing-key').seenWelcome).toBe(false);
  });

  it('clears only the requested teacher record', () => {
    const first = teacherStorageKey({ name: 'One' });
    const second = teacherStorageKey({ name: 'Two' });
    saveProgress(first, emptyProgress());
    saveProgress(second, emptyProgress());
    clearProgress(first);
    expect(localStorage.getItem(first)).toBeNull();
    expect(localStorage.getItem(second)).not.toBeNull();
  });
});
