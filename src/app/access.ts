import type { Subject } from '../domain/types';
import { useSharedClasses, useSync } from './hooks';

type Role = 'class_teacher' | 'subject_teacher' | 'viewer';
interface Permissions {
  view: boolean;
  enterMarks: boolean;
  edit: boolean;
  finalize: boolean;
}

export interface ClassAccess {
  loading: boolean;
  /** True when the workspace is device-only and has no cloud collaboration. */
  localOnly: boolean;
  /** True when this class is a shared cloud class with a known membership role. */
  shared: boolean;
  role: Role | null;
  permissions: Permissions | null;
  canEditSubject: (subject: Subject) => boolean;
  canFinalizeSubject: (subject: Subject) => boolean;
  editBlockReason: (subject: Subject) => string | null;
}

/**
 * Derives editing rights from the authoritative shared-class membership loaded
 * by SharedClassesProvider. The last successful class list is cached so a
 * downloaded shared class keeps its permissions offline. A local-only class in
 * this workspace belongs to this teacher.
 */
export function useClassAccess(classId: string | null | undefined): ClassAccess {
  const { collabState } = useSync();
  const sharedClasses = useSharedClasses();
  const localOnly = collabState.status === 'local-only';
  const cached = classId
    ? (sharedClasses.classes.find((row) => row.clientId === classId) ?? null)
    : null;
  const shared = !localOnly && Boolean(cached);
  const role = shared ? cached!.role : null;
  const permissions = shared ? cached!.permissions : null;
  const loading = !localOnly && sharedClasses.loading && !cached;

  const canEditSubject = (subject: Subject): boolean => {
    if (loading) return false;
    if (localOnly) return true;
    if (!shared) {
      // A device-only class belongs to this teacher. The subject's local
      // "I teach this" flag is not a cloud permission.
      return true;
    }
    if (role === 'class_teacher') return true;
    if (role === 'viewer') return false;
    // Authoritative class permission and authoritative subject assignment
    // (pulled from the backend) are both required for a Subject Teacher.
    return permissions?.enterMarks === true && subject.assignedToMe !== false;
  };

  const canFinalizeSubject = (subject: Subject): boolean => {
    if (loading) return false;
    if (localOnly) return true;
    if (!shared) return true;
    if (role === 'class_teacher') return true;
    if (role === 'viewer') return false;
    return permissions?.finalize === true && subject.assignedToMe !== false;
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
    localOnly,
    shared,
    role,
    permissions,
    canEditSubject,
    canFinalizeSubject,
    editBlockReason,
  };
}
