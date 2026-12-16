import { useEffect, useState } from 'react';
import type { Subject } from '../domain/types';
import { useSync } from './hooks';
import { useGoogleAuthStatus } from '../cloud/useGoogleAuthStatus';

type Role = 'class_teacher' | 'subject_teacher' | 'viewer';
interface Permissions {
  view: boolean;
  enterMarks: boolean;
  edit: boolean;
  finalize: boolean;
}
interface CachedAccess {
  role: Role;
  permissions: Permissions;
}

const CACHE_KEY = 'masba.classAccess.v1';

function readCache(): Record<string, CachedAccess> {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CachedAccess>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeCache(map: Record<string, CachedAccess>): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(map));
  } catch {
    // Private browsing: the in-memory state still works for this session.
  }
}

export interface ClassAccess {
  loading: boolean;
  /** True when this class is a shared cloud class with a known membership role. */
  shared: boolean;
  role: Role | null;
  permissions: Permissions | null;
  canEditSubject: (subject: Subject) => boolean;
  canFinalizeSubject: (subject: Subject) => boolean;
  editBlockReason: (subject: Subject) => string | null;
}

/**
 * Derives editing rights from backend membership records and verified subject
 * assignments. Roles and permissions are cached locally (no learner data) so
 * offline entry for a previously downloaded shared class keeps working.
 */
export function useClassAccess(classId: string | null | undefined): ClassAccess {
  const { collab, collabState } = useSync();
  const googleAuthStatus = useGoogleAuthStatus();
  const [cache, setCache] = useState<Record<string, CachedAccess>>(() => readCache());
  const [loading, setLoading] = useState(false);
  const localOnly = collabState.status === 'local-only';

  useEffect(() => {
    if (localOnly || googleAuthStatus !== 'signed-in') {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void collab
      .classes()
      .then((rows) => {
        if (!active) return;
        const next = { ...readCache() };
        for (const row of rows) {
          next[row.clientId] = { role: row.role, permissions: row.permissions };
        }
        writeCache(next);
        setCache(next);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [collab, localOnly, googleAuthStatus, collabState.lastSuccessAt]);

  const cached = classId ? cache[classId] : undefined;
  const shared = !localOnly && Boolean(cached);
  const role = shared ? cached!.role : null;
  const permissions = shared ? cached!.permissions : null;

  const canEditSubject = (subject: Subject): boolean => {
    if (localOnly || !shared) {
      // Device-only classes belong to this teacher. A shared class whose role
      // has not been seen yet falls back to its last downloaded assignment.
      if (!localOnly && !shared && subject.assignedToMe === false) return false;
      return true;
    }
    if (role === 'class_teacher') return true;
    if (role === 'viewer') return false;
    return permissions?.enterMarks !== false && subject.assignedToMe !== false;
  };

  const canFinalizeSubject = (subject: Subject): boolean => {
    if (localOnly || !shared) return true;
    if (role === 'class_teacher') return true;
    if (role === 'viewer') return false;
    return permissions?.finalize !== false && subject.assignedToMe !== false;
  };

  const editBlockReason = (subject: Subject): string | null => {
    if (canEditSubject(subject)) return null;
    if (shared && role === 'viewer') {
      return 'You have read-only access to this class. Marks cannot be changed.';
    }
    if (shared && role === 'subject_teacher') {
      return 'You are not assigned to this subject. Ask the Class Teacher to assign it to you before entering marks.';
    }
    return 'This subject is not assigned to you, so it cannot be edited.';
  };

  return {
    loading,
    shared,
    role,
    permissions,
    canEditSubject,
    canFinalizeSubject,
    editBlockReason,
  };
}
