/**
 * Reporting capabilities derived from the shared-class membership. Class
 * Teachers manage completion, signatures and issuance; Subject Teachers and
 * viewers are read-only on reports.
 */
export type ReportRole = 'class_teacher' | 'subject_teacher' | 'viewer';

export interface ReportRoleInput {
  loading: boolean;
  localOnly: boolean;
  shared: boolean;
  role: ReportRole | null;
  permissions: { view: boolean; enterMarks: boolean; edit: boolean; finalize: boolean } | null;
}

export interface ReportCapabilities {
  canView: boolean;
  canManage: boolean;
  canEditFields: boolean;
  canManageSignature: boolean;
  canIssue: boolean;
  canReissue: boolean;
}

export function reportCapabilities(access: ReportRoleInput): ReportCapabilities {
  if (access.loading) {
    return {
      canView: false,
      canManage: false,
      canEditFields: false,
      canManageSignature: false,
      canIssue: false,
      canReissue: false,
    };
  }
  if (access.localOnly || !access.shared) {
    return {
      canView: true,
      canManage: true,
      canEditFields: true,
      canManageSignature: true,
      canIssue: true,
      canReissue: true,
    };
  }
  const canView =
    access.role === 'class_teacher' ||
    (access.permissions?.view === true &&
      (access.role === 'subject_teacher' || access.role === 'viewer'));
  const canManage = access.role === 'class_teacher';
  return {
    canView,
    canManage,
    canEditFields: canManage,
    canManageSignature: canManage,
    canIssue: canManage,
    canReissue: canManage,
  };
}
