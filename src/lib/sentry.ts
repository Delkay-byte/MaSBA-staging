/**
 * Tier 2 browser error monitoring. Monitoring stays off until a DSN is supplied
 * through VITE_SENTRY_DSN. No DSN or token is committed.
 *
 * The managed Convex runtime cannot run @sentry/node or expose an
 * owner-controlled /metrics endpoint; that exception is recorded in
 * docs/security/SECURITY_PROFILE.md.
 */
import * as Sentry from '@sentry/react';

const SENSITIVE_KEY = /mark|learner|student|email|phone|token|secret|password|credential|name/i;

function scrub(value: unknown): unknown {
  if (typeof value === 'string') return '[redacted]';
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      output[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : scrub(item);
    }
    return output;
  }
  return value;
}

export function initSentry(): boolean {
  const dsn = import.meta.env.VITE_SENTRY_DSN;
  if (!dsn) return false;
  const options = {
    dsn,
    environment: import.meta.env.MODE || 'production',
    release: import.meta.env.VITE_APP_RELEASE || undefined,
    sendDefaultPii: false,
    tracesSampleRate: Number(import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE || 0),
    beforeSend(event: Record<string, unknown>) {
      const request = event.request as { headers?: Record<string, unknown> } | undefined;
      if (request?.headers) {
        for (const key of Object.keys(request.headers)) request.headers[key] = '[redacted]';
      }
      event.extra = scrub(event.extra);
      event.contexts = scrub(event.contexts) as never;
      return event;
    },
    beforeSendTransaction(event: Record<string, unknown>) {
      event.extra = scrub(event.extra);
      return event;
    },
  };
  Sentry.init(options as unknown as Parameters<typeof Sentry.init>[0]);
  return true;
}

/** Emits a synthetic, redacted event used to verify a live DSN. */
export function captureSentrySmokeTest(): boolean {
  if (!import.meta.env.VITE_SENTRY_DSN) return false;
  Sentry.captureMessage('MaSBA monitoring smoke test', 'info');
  return true;
}
