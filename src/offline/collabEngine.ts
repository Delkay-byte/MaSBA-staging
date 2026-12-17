/**
 * Incremental collaboration outbox.
 *
 * Sends single-record operations, rebases later edits of the same record after
 * an acknowledgement, and never deletes conflicting or rejected work. A
 * rejected operation (for example after revocation) stays on the device for
 * review instead of disappearing.
 */
import type { CollabGateway } from '../cloud/collabGateway';
import {
  deleteCollabOperation,
  enqueueCollabOperation,
  listCollabOperations,
  rebaseCollabMark,
  updateCollabOperation,
} from './offlineDb';
import { CloudAuthError } from './syncEngine';
import type { CollabOperation, CollabOutboxRecord } from './types';

export interface CollabState {
  status:
    | 'local-only'
    | 'idle'
    | 'offline'
    | 'pending'
    | 'syncing'
    | 'synced'
    | 'conflict'
    | 'auth-required'
    | 'error';
  pendingCount: number;
  conflictCount: number;
  rejectedCount: number;
  error: string | null;
  /** Progress within the current/last sync run. */
  syncTotal: number;
  syncCompleted: number;
  lastSuccessAt: string | null;
  /** A large pre-existing backlog is paused until the teacher explicitly syncs it. */
  backlogPaused: boolean;
}

/** Existing queues larger than this never auto-submit on load/sign-in/reconnect. */
export const BACKLOG_PAUSE_THRESHOLD = 20;
const BACKLOG_APPROVED_KEY = 'masba.collab.backlogApproved';

export interface CollabEngineOptions {
  gateway?: CollabGateway | null;
  gatewayFactory?: () => Promise<CollabGateway | null>;
  /** Called when the teacher chooses the server value for a conflict. */
  onServerValue?: (operation: CollabOperation, currentValue: number | null) => void;
  /**
   * Called after the backend confirms a change to class access (invitation
   * accepted, teacher assignment changed, member revoked) so the local
   * workspace can refresh without signing out or clearing storage.
   */
  onAccessChanged?: () => Promise<void> | void;
  autoSchedule?: boolean;
}

type Listener = () => void;
const DEBOUNCE_MS = 700;

export class CollabEngine {
  private state: CollabState = {
    status: 'idle',
    pendingCount: 0,
    conflictCount: 0,
    rejectedCount: 0,
    error: null,
    syncTotal: 0,
    syncCompleted: 0,
    lastSuccessAt: null,
    backlogPaused: false,
  };
  private listeners = new Set<Listener>();
  private gateway: CollabGateway | null;
  private inFlight: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private readonly autoSchedule: boolean;

  constructor(private readonly options: CollabEngineOptions = {}) {
    this.gateway = options.gateway ?? null;
    this.autoSchedule = options.autoSchedule !== false;
  }

  getState = (): CollabState => this.state;
  subscribe = (listener: Listener) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private setState(patch: Partial<CollabState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  async initialize(): Promise<void> {
    this.disposed = false;
    if (!this.gateway && this.options.gatewayFactory) {
      try {
        this.gateway = await this.options.gatewayFactory();
      } catch {
        this.gateway = null;
      }
    }
    await this.refreshCounts(!this.gateway ? 'local-only' : undefined);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnline);
    }
    // A large backlog that already existed on this device stays paused until
    // the teacher reviews the preview and explicitly syncs. Opening the app,
    // signing in, reconnecting, or a service-worker update must not submit it.
    if (
      this.gateway &&
      this.state.pendingCount > BACKLOG_PAUSE_THRESHOLD &&
      !CollabEngine.backlogApproved()
    ) {
      this.setState({ backlogPaused: true });
      return;
    }
    if (this.gateway && this.state.pendingCount > 0 && this.online()) {
      void this.autoSync();
    }
  }

  private static backlogApproved(): boolean {
    try {
      return localStorage.getItem(BACKLOG_APPROVED_KEY) === '1';
    } catch {
      return false;
    }
  }

  /** The teacher explicitly approved processing the existing backlog. */
  approveBacklogSync(): void {
    try {
      localStorage.setItem(BACKLOG_APPROVED_KEY, '1');
    } catch {
      // Private browsing may block storage; approval still applies this session.
    }
    this.setState({ backlogPaused: false });
  }

  private online(): boolean {
    return typeof navigator === 'undefined' || navigator.onLine;
  }

  private onOnline = () => {
    void this.autoSync();
  };

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onOnline);
    }
  }

  private static isSendable(payload: CollabOperation): boolean {
    return (
      Boolean(payload?.operationId) &&
      (payload.entityType === 'mark' ||
        payload.entityType === 'learner' ||
        payload.entityType === 'subjectSubmission') &&
      Boolean(payload.classId)
    );
  }

  private async refreshCounts(status?: CollabState['status']): Promise<void> {
    const rows = await listCollabOperations();
    const conflictCount = rows.filter((row) => row.status === 'conflict').length;
    const rejectedCount = rows.filter((row) => row.status === 'rejected').length;
    const pendingCount = rows.filter(
      (row) => row.status !== 'conflict' && row.status !== 'rejected',
    ).length;
    this.setState({
      pendingCount,
      conflictCount,
      rejectedCount,
      status:
        status ??
        (conflictCount
          ? 'conflict'
          : pendingCount
            ? 'pending'
            : this.state.status === 'syncing'
              ? 'synced'
              : this.state.status),
    });
  }

  async enqueue(operations: CollabOperation[]): Promise<void> {
    if (operations.length === 0) return;
    const now = new Date().toISOString();
    for (const payload of operations) {
      await enqueueCollabOperation({
        operationId: payload.operationId,
        payload,
        status: 'pending',
        retryCount: 0,
        createdAt: now,
        updatedAt: now,
      });
    }
    await this.refreshCounts('pending');
    this.schedule();
  }

  private schedule(delay = DEBOUNCE_MS) {
    if (!this.autoSchedule || this.disposed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.autoSync();
    }, delay);
  }

  /** Internal triggers (load, reconnect, retry). Never submits a paused backlog. */
  private async autoSync(): Promise<void> {
    if (this.state.backlogPaused) {
      await this.refreshCounts();
      return;
    }
    return this.runSync();
  }

  /**
   * Explicit teacher action ("Sync queued changes"): approves any paused
   * backlog for this device, then processes the queue.
   */
  async syncNow(): Promise<void> {
    if (this.state.backlogPaused) this.approveBacklogSync();
    return this.runSync();
  }

  private async runSync(): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (!this.gateway) {
      await this.refreshCounts('local-only');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await this.refreshCounts('offline');
      return;
    }
    this.inFlight = this.run();
    try {
      await this.inFlight;
    } finally {
      this.inFlight = null;
    }
  }

  private async run(): Promise<void> {
    this.setState({ status: 'syncing', error: null, syncCompleted: 0 });
    const all = await listCollabOperations();
    // Malformed rows are never sent: park them as rejected for review so one
    // bad record cannot fail every batch around it.
    const sendable: CollabOutboxRecord[] = [];
    for (const row of all) {
      if (row.status === 'conflict' || row.status === 'rejected') continue;
      if (!CollabEngine.isSendable(row.payload)) {
        await updateCollabOperation(row.operationId, {
          status: 'rejected',
          lastError: 'This queued change is incomplete and was kept for review.',
        });
        continue;
      }
      sendable.push(row);
    }
    const now = Date.now();
    const rows = sendable.filter(
      (row) => row.status !== 'sending' && (!row.nextAttemptAt || row.nextAttemptAt <= now),
    );
    if (rows.length === 0) {
      await this.refreshCounts();
      // Nothing is due yet, but retryable work remains: wake up when the
      // earliest backoff expires instead of stalling until the next edit.
      const nextDue = sendable
        .map((row) => row.nextAttemptAt ?? 0)
        .filter((due) => due > now)
        .sort((a, b) => a - b)[0];
      if (nextDue) this.schedule(Math.max(250, nextDue - now));
      return;
    }
    this.setState({ syncTotal: rows.length });
    // The server accepts at most 500 operations per call; send bounded
    // batches so a large legitimate queue (for example a first import)
    // drains instead of failing as one oversized request. An auth failure
    // stops the remaining batches with every unsent row preserved.
    const BATCH_SIZE = 100;
    for (let start = 0; start < rows.length; start += BATCH_SIZE) {
      const batch = rows.slice(start, start + BATCH_SIZE);
      let results: Awaited<ReturnType<NonNullable<CollabEngineOptions['gateway']>['apply']>>;
      try {
        results = await this.gateway!.apply(batch.map((row) => row.payload));
      } catch (error) {
        if (error instanceof CloudAuthError) {
          this.setState({ status: 'auth-required', error: error.message });
          return;
        }
        const message = error instanceof Error ? error.message : 'Collaboration sync failed.';
        for (const row of batch) {
          const retryCount = row.retryCount + 1;
          await updateCollabOperation(row.operationId, {
            status: 'failed',
            retryCount,
            nextAttemptAt: Date.now() + Math.min(60_000, 1000 * 2 ** retryCount),
            lastError: message,
          });
        }
        this.setState({ status: 'error', error: message });
        this.schedule(5000);
        await this.refreshCounts();
        return;
      }
      const appliedMarks: { entityId: string; value: number | null }[] = [];
      for (const result of results) {
        const row = batch.find((item) => item.operationId === result.operationId);
        if (!row) continue;
        if (result.status === 'applied' || result.status === 'duplicate') {
          await deleteCollabOperation(row.operationId);
          this.setState({
            syncCompleted: this.state.syncCompleted + 1,
            lastSuccessAt: new Date().toISOString(),
          });
          if (result.status === 'applied' && row.payload.entityType === 'mark') {
            appliedMarks.push({ entityId: row.payload.entityId, value: row.payload.value });
          }
          continue;
        }
        if (result.status === 'conflict') {
          await updateCollabOperation(row.operationId, {
            status: 'conflict',
            currentValue: result.currentValue ?? null,
            lastError: result.message ?? 'Another teacher changed this record.',
          });
          continue;
        }
        await updateCollabOperation(row.operationId, {
          status: 'rejected',
          lastError: result.message ?? 'The server rejected this change.',
        });
      }
      if (appliedMarks.length > 0) await this.rebaseLaterEditsBatch(appliedMarks);
    }
    await this.refreshCounts('synced');
  }

  /** Later queued edits of the same cells now start from acknowledged values. */
  private async rebaseLaterEditsBatch(
    appliedMarks: { entityId: string; value: number | null }[],
  ): Promise<void> {
    const latestByEntity = new Map<string, number | null>();
    for (const applied of appliedMarks) latestByEntity.set(applied.entityId, applied.value);
    for (const row of await listCollabOperations('pending')) {
      if (row.payload.entityType !== 'mark') continue;
      if (!latestByEntity.has(row.payload.entityId)) continue;
      await rebaseCollabMark(row.operationId, latestByEntity.get(row.payload.entityId) ?? null);
    }
  }

  /** Authoritative class roles keyed by class client ID, or null when unavailable. */
  async classRoles(): Promise<Record<
    string,
    'class_teacher' | 'subject_teacher' | 'viewer'
  > | null> {
    if (!this.gateway) return null;
    try {
      const rows = await this.gateway.classes();
      return Object.fromEntries(rows.map((row) => [row.clientId, row.role]));
    } catch {
      return null;
    }
  }

  private async notifyAccessChanged(): Promise<void> {
    try {
      await this.options.onAccessChanged?.();
    } catch {
      // Access refresh failure leaves the local workspace intact.
    }
  }

  /** Creates the user, profile and settings rows on first sign-in. */
  async bootstrapAccount(): Promise<void> {
    if (this.gateway) await this.gateway.bootstrap();
  }

  /** Read helpers for the shared-class screens. Null when cloud is not configured. */
  async classes() {
    return this.gateway ? this.gateway.classes() : [];
  }

  async progress(classId: string) {
    return this.gateway ? this.gateway.progress(classId) : null;
  }

  async notifications() {
    return this.gateway ? this.gateway.notifications() : [];
  }

  /** Signed-in account identity for device-local state scoping; null when unknown. */
  async me() {
    return this.gateway ? this.gateway.me() : null;
  }

  async messages(classId: string) {
    return this.gateway ? this.gateway.messages(classId) : [];
  }

  async sendMessage(classId: string, body: string) {
    if (!this.gateway) throw new Error('Cloud is not configured.');
    return this.gateway.sendMessage(classId, body);
  }

  async handovers(classId: string) {
    return this.gateway ? this.gateway.handovers(classId) : [];
  }

  async initiateHandover(input: Parameters<NonNullable<CollabGateway['initiateHandover']>>[0]) {
    if (!this.gateway) throw new Error('Cloud is not configured.');
    return this.gateway.initiateHandover(input);
  }

  async acceptHandover(handoverId: string) {
    if (!this.gateway) throw new Error('Cloud is not configured.');
    const result = await this.gateway.acceptHandover(handoverId);
    await this.notifyAccessChanged();
    return result;
  }

  async cancelHandover(handoverId: string) {
    if (!this.gateway) throw new Error('Cloud is not configured.');
    await this.gateway.cancelHandover(handoverId);
  }

  async members(classId: string) {
    return this.gateway ? this.gateway.members(classId) : [];
  }

  async invitations() {
    return this.gateway ? this.gateway.invitations() : [];
  }

  async acceptInvitation(invitationId: string) {
    if (!this.gateway) throw new Error('Cloud is not configured.');
    const classId = await this.gateway.accept(invitationId);
    await this.notifyAccessChanged();
    return classId;
  }

  async inviteTeacher(
    classId: string,
    email: string,
    role: 'subject_teacher' | 'viewer',
    permissions: { view: boolean; enterMarks: boolean; edit: boolean; finalize: boolean },
  ) {
    if (!this.gateway) throw new Error('Cloud is not configured.');
    return this.gateway.invite(classId, email, role, permissions);
  }

  async assignTeacher(
    subjectId: string,
    teacherUserId: string,
    canEnterMarks: boolean,
    canFinalize: boolean,
  ) {
    if (!this.gateway) throw new Error('Cloud is not configured.');
    await this.gateway.assignTeacher(subjectId, teacherUserId, canEnterMarks, canFinalize);
    await this.notifyAccessChanged();
  }

  async revokeMember(classId: string, userId: string) {
    if (!this.gateway) throw new Error('Cloud is not configured.');
    await this.gateway.revoke(classId, userId);
    await this.notifyAccessChanged();
  }

  async finalizeSubject(subjectId: string, note?: string) {
    if (!this.gateway) throw new Error('Cloud is not configured.');
    await this.gateway.finalizeSubject(subjectId, note);
    await this.notifyAccessChanged();
  }

  async finalizeOverall(classId: string, note?: string) {
    if (!this.gateway) throw new Error('Cloud is not configured.');
    await this.gateway.finalizeOverall(classId, note);
    await this.notifyAccessChanged();
  }

  async reopenFinalization(finalizationId: string, note: string) {
    if (!this.gateway) throw new Error('Cloud is not configured.');
    await this.gateway.reopenFinalization(finalizationId, note);
    await this.notifyAccessChanged();
  }

  /** Queues a review or submission of one subject. */
  async submitSubject(options: {
    classId: string;
    subjectClientId: string;
    action: 'review' | 'submit';
    baseState: 'draft' | 'reviewed' | 'submitted' | 'finalized';
    note?: string;
  }): Promise<void> {
    await this.enqueue([
      {
        entityType: 'subjectSubmission',
        operationId: crypto.randomUUID(),
        classId: options.classId,
        entityId: `submission:${options.subjectClientId}`,
        action: options.action,
        subjectClientId: options.subjectClientId,
        baseState: options.baseState,
        ...(options.note ? { note: options.note } : {}),
      },
    ]);
    await this.syncNow();
  }

  async resolve(operationId: string, resolution: 'keep-local' | 'use-server'): Promise<void> {
    const rows = await listCollabOperations();
    const row = rows.find((item) => item.operationId === operationId);
    if (!row) return;
    if (resolution === 'keep-local') {
      if (row.payload.entityType === 'mark') {
        await rebaseCollabMark(operationId, row.currentValue ?? null);
      }
      await updateCollabOperation(operationId, {
        status: 'pending',
        lastError: undefined,
        currentValue: undefined,
        nextAttemptAt: undefined,
      });
      await this.syncNow();
      return;
    }
    // Only a conflict has an authoritative server value to adopt. A rejected
    // operation is discarded from the queue, and the local record is kept.
    if (row.status === 'conflict') {
      this.options.onServerValue?.(row.payload, row.currentValue ?? null);
    }
    await deleteCollabOperation(operationId);
    await this.refreshCounts();
  }
}
