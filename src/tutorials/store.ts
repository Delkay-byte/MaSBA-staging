import type { TutorialProgress } from './types';

const PREFIX = 'masba.tutorials.v1';

/**
 * Progress belongs to one teacher on this device, never to the device as a
 * whole. A named teacher gets a separate record; an unnamed workspace uses a
 * shared "unclaimed" record and is documented as such.
 */
export function teacherStorageKey(identity: {
  name?: string | null;
  email?: string | null;
}): string {
  const raw = (identity.email || identity.name || 'unclaimed').trim().toLowerCase();
  return `${PREFIX}.${raw.replace(/[^a-z0-9@._-]+/g, '-').slice(0, 80)}`;
}

export function emptyProgress(): TutorialProgress {
  return {
    completed: [],
    lastStep: {},
    seenWelcome: false,
    dismissed: [],
    updatedAt: new Date().toISOString(),
  };
}

export function loadProgress(key: string): TutorialProgress {
  try {
    const stored = localStorage.getItem(key);
    if (!stored) return emptyProgress();
    const parsed = JSON.parse(stored) as Partial<TutorialProgress>;
    return {
      completed: Array.isArray(parsed.completed) ? parsed.completed : [],
      lastStep: parsed.lastStep && typeof parsed.lastStep === 'object' ? parsed.lastStep : {},
      seenWelcome: parsed.seenWelcome === true,
      dismissed: Array.isArray(parsed.dismissed) ? parsed.dismissed : [],
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
    };
  } catch {
    return emptyProgress();
  }
}

export function saveProgress(key: string, progress: TutorialProgress): void {
  try {
    localStorage.setItem(key, JSON.stringify({ ...progress, updatedAt: new Date().toISOString() }));
  } catch {
    // Private browsing can block storage. The tutorial still works this session.
  }
}

export function clearProgress(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore blocked storage.
  }
}
