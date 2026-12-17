import { useCallback } from 'react';
import { useSync, useToast } from '../app/hooks';
import { promptGoogleIdentity } from './googleIdentity';

/** Reconnect the Google identity in memory and resume authorised cloud sync. */
export function useGoogleReconnect() {
  const sync = useSync();
  const toast = useToast();
  return useCallback(async () => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (!clientId) {
      toast('Google client ID is not configured for this build.', 'warning');
      return false;
    }
    try {
      await promptGoogleIdentity(clientId);
      await sync.engine.syncNow();
      toast('Google sign-in restored. Cloud sync will continue.', 'success');
      return true;
    } catch (error) {
      toast(
        error instanceof Error ? error.message : 'Could not sign in to school records.',
        'error',
      );
      return false;
    }
  }, [sync, toast]);
}
