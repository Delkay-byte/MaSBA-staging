import { describe, expect, it } from 'vitest';
import { convexOrigins, productionCsp } from './csp';

describe('production CSP', () => {
  it('allows the configured Convex origin in connect-src', () => {
    const csp = productionCsp('https://fast-meerkat-264.convex.cloud');
    const connect = csp.split('; ').find((part) => part.startsWith('connect-src'))!;
    expect(connect).toContain('https://fast-meerkat-264.convex.cloud');
    expect(connect).toContain('wss://fast-meerkat-264.convex.cloud');
    expect(connect).toContain("'self'");
    expect(connect).toContain('https://accounts.google.com');
    expect(connect).not.toContain('*.convex.cloud');
  });

  it('keeps every other directive strict', () => {
    const csp = productionCsp('https://example.convex.cloud');
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' https://accounts.google.com");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).not.toContain('unsafe-eval');
  });

  it('ignores a missing, malformed or insecure backend URL', () => {
    expect(convexOrigins(undefined)).toEqual({});
    expect(convexOrigins('not a url')).toEqual({});
    expect(convexOrigins('http://insecure.convex.cloud')).toEqual({});
    expect(productionCsp(undefined).split('; ')[5]).toBe(
      "connect-src 'self' https://accounts.google.com https://www.googleapis.com https://oauth2.googleapis.com https://*.ingest.sentry.io",
    );
  });
});
