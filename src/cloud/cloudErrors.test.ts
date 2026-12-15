import { describe, expect, it } from 'vitest';
import {
  classifySignInError,
  installCspViolationListener,
  recentCspViolation,
  resetCspViolation,
  signInMessage,
} from './cloudErrors';

describe('sign-in failure classification', () => {
  installCspViolationListener();

  it('names a backend blocked by the security policy instead of "Failed to fetch"', () => {
    const failure = classifySignInError(new TypeError('Failed to fetch'), {
      online: true,
      violatedDirective: 'connect-src',
    });
    expect(failure).toBe('blocked');
    expect(signInMessage(failure)).toMatch(/security policy blocks the backend address/);
  });

  it('distinguishes offline, unreachable backend and expired session', () => {
    expect(classifySignInError(new TypeError('Failed to fetch'), { online: false })).toBe(
      'offline',
    );
    expect(classifySignInError(new TypeError('Failed to fetch'), { online: true })).toBe(
      'backend-unreachable',
    );
    expect(classifySignInError(new Error('UNAUTHENTICATED: token expired'))).toBe(
      'session-expired',
    );
  });

  it('recognises cancellation and configuration problems', () => {
    expect(classifySignInError(new Error('The user cancelled the sign-in'))).toBe('cancelled');
    expect(classifySignInError(new Error('Google client ID is not configured.'))).toBe('config');
    expect(classifySignInError(new Error('The given origin is not allowed'))).toBe('config');
  });

  it('never exposes raw provider text as the only explanation', () => {
    for (const failure of [
      'offline',
      'blocked',
      'backend-unreachable',
      'session-expired',
      'cancelled',
      'config',
      'bootstrap-failed',
      'unknown',
    ] as const) {
      expect(signInMessage(failure)).not.toBe('Failed to fetch');
      expect(signInMessage(failure).length).toBeGreaterThan(20);
    }
  });

  it('records a CSP violation so the next error can use it', () => {
    resetCspViolation();
    expect(recentCspViolation()).toBeNull();
    const event = new Event('securitypolicyviolation');
    Object.assign(event, { effectiveDirective: 'connect-src', violatedDirective: 'connect-src' });
    document.dispatchEvent(event);
    expect(recentCspViolation()).toBe('connect-src');
  });
});
