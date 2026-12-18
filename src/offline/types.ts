export interface SyncChange {
  entityType: string;
  entityId: string;
  action: 'create' | 'update' | 'delete';
  summary?: string;
}

export type OutboxStatus =
  'pending' | 'sending' | 'failed' | 'conflict' | 'rejected' | 'permission-required';

export interface MarkCollabOperation {
  entityType: 'mark';
  operationId: string;
  classId: string;
  entityId: string;
  action: 'upsert';
  subjectClientId: string;
  learnerClientId: string;
  componentClientId: string;
  value: number | null;
  baseValue: number | null;
}

export interface LearnerCollabOperation {
  entityType: 'learner';
  operationId: string;
  classId: string;
  entityId: string;
  action: 'update' | 'transfer' | 'remove';
  learnerClientId: string;
  fullName?: string;
  gender?: 'boy' | 'girl' | 'unspecified';
  admissionNumber?: string;
  baseAdmissionNumber?: string | null;
  status?: 'active' | 'inactive' | 'transferred';
  masterId?: string;
  baseName: string;
  note?: string;
}

export interface SubmissionCollabOperation {
  entityType: 'subjectSubmission';
  operationId: string;
  classId: string;
  entityId: string;
  action: 'review' | 'submit';
  subjectClientId: string;
  baseState: 'draft' | 'reviewed' | 'submitted' | 'finalized';
  note?: string;
}

export type CollabOperation =
  MarkCollabOperation | LearnerCollabOperation | SubmissionCollabOperation;

export interface CollabOutboxRecord {
  operationId: string;
  payload: CollabOperation;
  status: OutboxStatus;
  retryCount: number;
  lastError?: string;
  currentValue?: number | null;
  nextAttemptAt?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CollabApplyResult {
  operationId: string;
  entityType: string;
  entityId: string;
  status: 'applied' | 'conflict' | 'rejected' | 'duplicate';
  serverRevision: number;
  changed: boolean;
  message?: string;
  currentValue?: number | null;
}

export interface OutboxOperation {
  operationId: string;
  clientId: string;
  baseRevision: number;
  workspaceJson: string;
  /** Workspace before this operation, kept so a later conflict can show the original value. Optional for legacy operations. */
  baseWorkspaceJson?: string;
  changes: SyncChange[];
  status: OutboxStatus;
  retryCount: number;
  lastError?: string;
  nextAttemptAt?: number;
  /** Set when the server or role check shows this account may not push this snapshot. */
  blockedReason?: 'class-teacher-required';
  createdAt: string;
  updatedAt: string;
}

export interface SyncMetadata {
  key: 'sync';
  clientId: string;
  serverRevision: number;
  lastSyncedAt: string | null;
  lastAttemptAt: string | null;
  lastPulledAt?: string | null;
  lastPushedAt?: string | null;
  lastFullySyncedAt?: string | null;
}

export interface SyncConflict {
  operationId: string;
  localWorkspaceJson: string;
  serverRevision: number;
  serverWorkspaceJson?: string;
  /** Cloud revision of `serverWorkspaceJson`, when a reviewed snapshot was fetched. */
  serverSnapshotRevision?: number;
  /** Revision this device started from, when recorded (absent on legacy conflicts). */
  baseRevision?: number;
  /** Workspace at `baseRevision`, when recorded (absent on legacy conflicts). */
  baseWorkspaceJson?: string;
  /** Records this operation changed, when recorded (absent on legacy conflicts). */
  changes?: SyncChange[];
  detectedAt: string;
  resolvedAt?: string;
  resolution?: 'keep-local' | 'use-server';
  /** Deterministic idempotency key for the resolution decision. */
  resolutionId?: string;
  /** Cloud revision acknowledged after resolution, when known. */
  resolvedServerRevision?: number;
  /** Client ID of the device that resolved the conflict, when known. */
  resolvedByClientId?: string;
}

export interface VaultRecord {
  key: 'vault';
  version: 1;
  salt: string;
  iterations: number;
  wrappedKey: { iv: string; data: string };
  check: { iv: string; data: string };
  createdAt: string;
}

export interface AppLockRecord {
  key: 'appLock';
  enabled: boolean;
  salt: string;
  verifier: string;
  iterations: number;
  timeoutMinutes: number;
  updatedAt: string;
}

export type SyncStatus =
  | 'local-only'
  | 'idle'
  | 'offline'
  | 'pending'
  | 'syncing'
  | 'synced'
  | 'conflict'
  | 'error'
  | 'auth-required'
  | 'permission-required';

export interface SyncState {
  online: boolean;
  status: SyncStatus;
  pendingCount: number;
  /** Snapshot operations parked because this account is not the Class Teacher. */
  permissionRequiredCount: number;
  conflictCount: number;
  resolvedConflictCount: number;
  lastSyncedAt: string | null;
  serverRevision: number;
  error: string | null;
  pullStatus: 'idle' | 'running' | 'failed' | 'complete';
  pushStatus: 'idle' | 'running' | 'failed' | 'complete';
  lastPulledAt: string | null;
  lastPushedAt: string | null;
  lastFullySyncedAt: string | null;
  pullSessionId: string | null;
  cloudSignedIn: boolean;
  retryable: boolean;
}
