import { useSyncExternalStore } from 'react';
import { getGoogleAuthStatus, subscribeGoogleAuth, type GoogleAuthStatus } from './googleIdentity';

/** The one shared Google/Convex authentication state used by every screen. */
export function useGoogleAuthStatus(): GoogleAuthStatus {
  return useSyncExternalStore(
    subscribeGoogleAuth,
    getGoogleAuthStatus,
    () => 'signed-out' as GoogleAuthStatus,
  );
}

export function googleAuthLabel(status: GoogleAuthStatus): string {
  if (status === 'signed-in') return 'Signed in';
  if (status === 'expired') return 'MaSBA sign-in needs reconnect';
  return 'Not signed in';
}
