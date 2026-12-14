import type { Workspace } from '../domain/types';

export class ConflictError extends Error {
  constructor(
    message: string,
    public readonly serverRevision: number,
    public readonly localRevision: number,
  ) {
    super(message);
    this.name = 'ConflictError';
  }
}

export class AuthExpiredError extends Error {
  constructor(message = 'Google authorisation has expired. Connect again to continue.') {
    super(message);
    this.name = 'AuthExpiredError';
  }
}

export class OfflineError extends Error {
  constructor(message = 'The network is unavailable. Changes are kept on this device.') {
    super(message);
    this.name = 'OfflineError';
  }
}

export interface SaveResult {
  revision: number;
  savedAt: string;
}

export interface WorkspaceRepository {
  readonly kind: 'local' | 'google';
  load(): Promise<Workspace | null>;
  /** Persists only when the stored revision equals baseRevision. */
  save(workspace: Workspace, baseRevision: number): Promise<SaveResult>;
  /** Optional exact write used when an authoritative cloud copy replaces local state. */
  replace?(workspace: Workspace): Promise<void>;
  clearPending?(): Promise<void>;
}

export function isRetryable(error: unknown): boolean {
  if (error instanceof OfflineError) return true;
  if (error instanceof AuthExpiredError || error instanceof ConflictError) return false;
  if (error instanceof Error) {
    return /network|fetch|timeout|429|500|502|503|504/i.test(error.message);
  }
  return false;
}
