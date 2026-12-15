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
}

export interface CollabEngineOptions {
  gateway?: CollabGateway | null;
  gatewayFactory?: () => Promise<CollabGateway | null>;
  /** Called when the teacher chooses the server value for a conflict. */
  onServerValue?: (operation: CollabOperation, currentValue: number | null) => void;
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
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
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
      void this.syncNow();
    }, delay);
  }

  async syncNow(): Promise<void> {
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
    this.setState({ status: 'syncing', error: null });
    const rows = (await listCollabOperations()).filter(
      (row) =>
        row.status !== 'conflict' &&
        row.status !== 'rejected' &&
        row.status !== 'sending' &&
        (!row.nextAttemptAt || row.nextAttemptAt <= Date.now()),
    );
    if (rows.length === 0) {
      await this.refreshCounts();
      return;
    }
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
      for (const result of results) {
        const row = batch.find((item) => item.operationId === result.operationId);
        if (!row) continue;
        if (result.status === 'applied' || result.status === 'duplicate') {
          await deleteCollabOperation(row.operationId);
          if (result.status === 'applied' && row.payload.entityType === 'mark') {
            await this.rebaseLaterEdits(row, row.payload.value);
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
    }
    await this.refreshCounts('synced');
  }

  /** Later queued edits of the same cell now start from the acknowledged value. */
  private async rebaseLaterEdits(sent: CollabOutboxRecord, value: number | null): Promise<void> {
    if (sent.payload.entityType !== 'mark') return;
    for (const row of await listCollabOperations('pending')) {
      if (row.payload.entityType !== 'mark') continue;
      if (row.payload.entityId !== sent.payload.entityId) continue;
      await rebaseCollabMark(row.operationId, value);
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
    return this.gateway.acceptHandover(handoverId);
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
    return this.gateway.accept(invitationId);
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
  }

  async revokeMember(classId: string, userId: string) {
    if (!this.gateway) throw new Error('Cloud is not configured.');
    await this.gateway.revoke(classId, userId);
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
