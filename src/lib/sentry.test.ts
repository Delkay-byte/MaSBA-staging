import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@sentry/react', () => ({
  init: vi.fn(),
  captureMessage: vi.fn(),
}));

import * as Sentry from '@sentry/react';
import { initSentry } from './sentry';

const init = vi.mocked(Sentry.init);

afterEach(() => {
  vi.unstubAllEnvs();
  init.mockClear();
});

describe('Sentry browser monitoring', () => {
  it('stays off when no DSN is configured', () => {
    vi.stubEnv('VITE_SENTRY_DSN', '');
    expect(initSentry()).toBe(false);
    expect(init).not.toHaveBeenCalled();
  });

  it('uses PII-safe options and a release tag when a DSN is configured', () => {
    vi.stubEnv('VITE_SENTRY_DSN', 'https://public-write-key@o0.ingest.sentry.io/0');
    vi.stubEnv('VITE_APP_RELEASE', 'masba@1.0.0+testsha');
    expect(initSentry()).toBe(true);
    const options = init.mock.calls[0]![0] as unknown as {
      sendDefaultPii: boolean;
      release: string;
      beforeSend: (event: Record<string, unknown>) => Record<string, unknown>;
    };
    expect(options.sendDefaultPii).toBe(false);
    expect(options.release).toBe('masba@1.0.0+testsha');
    const event = options.beforeSend({
      request: { headers: { Authorization: 'Bearer secret', Cookie: 'session=1' } },
      extra: { learnerName: 'Synthetic Learner', markValue: 17, retryCount: 2 },
    });
    expect(event.request).toEqual({
      headers: { Authorization: '[redacted]', Cookie: '[redacted]' },
    });
    expect(event.extra).toEqual({
      learnerName: '[redacted]',
      markValue: '[redacted]',
      retryCount: 2,
    });
  });
});
