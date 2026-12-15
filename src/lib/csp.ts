/**
 * Production Content-Security-Policy.
 *
 * The Convex deployment origin must be allowed in `connect-src`; otherwise the
 * browser blocks every backend request and the app only shows a generic
 * "Failed to fetch". It is derived from the configured URL instead of being
 * hard-coded, and no wildcard is used.
 */
export function convexOrigins(convexUrl?: string | null): { https?: string; wss?: string } {
  if (!convexUrl) return {};
  try {
    const url = new URL(convexUrl);
    if (url.protocol !== 'https:') return {};
    return { https: url.origin, wss: `wss://${url.host}` };
  } catch {
    return {};
  }
}

export function productionCsp(convexUrl?: string | null): string {
  const origins = convexOrigins(convexUrl);
  const connect = [
    "'self'",
    'https://accounts.google.com',
    'https://www.googleapis.com',
    'https://oauth2.googleapis.com',
    'https://*.ingest.sentry.io',
    origins.https,
    origins.wss,
  ].filter(Boolean);
  return [
    "default-src 'self'",
    "script-src 'self' https://accounts.google.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${connect.join(' ')}`,
    'frame-src https://accounts.google.com',
    "object-src 'none'",
    "frame-ancestors 'none'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}
