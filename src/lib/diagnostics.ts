/**
 * Support diagnostics without a remote monitoring service.
 *
 * Only operational counts and messages are included. Learner names, marks,
 * tokens, keys and file contents are never added.
 */
export interface DiagnosticInput {
  release: string;
  status: string;
  mode: string;
  online: boolean;
  pendingCount: number;
  conflictCount: number;
  rejectedCount: number;
  error: string | null;
  message: string | null;
  now?: Date;
}

export interface DiagnosticBundle {
  application: 'MaSBA';
  formatVersion: 1;
  generatedAt: string;
  release: string;
  platform: string;
  language: string;
  online: boolean;
  status: string;
  mode: string;
  counts: { pending: number; conflicts: number; rejected: number };
  error: string | null;
  message: string | null;
}

const MAX_MESSAGE = 500;

function clean(text: string | null): string | null {
  if (!text) return null;
  // Remove anything that looks like a credential or a long opaque token.
  return text
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[redacted]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .slice(0, MAX_MESSAGE);
}

export function buildDiagnostics(input: DiagnosticInput): DiagnosticBundle {
  return {
    application: 'MaSBA',
    formatVersion: 1,
    generatedAt: (input.now ?? new Date()).toISOString(),
    release: input.release,
    platform: typeof navigator === 'undefined' ? 'unknown' : navigator.userAgent,
    language: typeof navigator === 'undefined' ? 'unknown' : navigator.language,
    online: input.online,
    status: input.status,
    mode: input.mode,
    counts: {
      pending: input.pendingCount,
      conflicts: input.conflictCount,
      rejected: input.rejectedCount,
    },
    error: clean(input.error),
    message: clean(input.message),
  };
}
