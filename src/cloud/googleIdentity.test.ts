import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearGoogleIdToken,
  getGoogleAuthStatus,
  getGoogleIdToken,
  setGoogleIdToken,
  subscribeGoogleAuth,
} from './googleIdentity';

function jwt(expSeconds: number): string {
  const payload = btoa(JSON.stringify({ exp: expSeconds }))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `header.${payload}.signature`;
}

afterEach(() => {
  clearGoogleIdToken();
  vi.useRealTimers();
});

describe('shared Google auth state', () => {
  it('reports signed-out, signed-in and expired consistently', () => {
    expect(getGoogleAuthStatus()).toBe('signed-out');
    expect(getGoogleIdToken()).toBeNull();
    const now = Math.floor(Date.now() / 1000);
    setGoogleIdToken(jwt(now + 3600));
    expect(getGoogleAuthStatus()).toBe('signed-in');
    expect(getGoogleIdToken()).not.toBeNull();
    setGoogleIdToken(jwt(now - 10));
    expect(getGoogleAuthStatus()).toBe('expired');
    expect(getGoogleIdToken()).toBeNull();
  });

  it('notifies subscribers on sign-in and sign-out', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeGoogleAuth(listener);
    setGoogleIdToken(jwt(Math.floor(Date.now() / 1000) + 3600));
    clearGoogleIdToken();
    unsubscribe();
    setGoogleIdToken(jwt(Math.floor(Date.now() / 1000) + 3600));
    expect(listener).toHaveBeenCalledTimes(2);
    expect(getGoogleAuthStatus()).toBe('signed-in');
  });
});
