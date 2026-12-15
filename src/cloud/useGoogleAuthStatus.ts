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
  if (status === 'expired') return 'Session expired — sign in again';
  return 'Not signed in';
}
