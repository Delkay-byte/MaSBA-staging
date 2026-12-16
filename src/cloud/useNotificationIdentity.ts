import { useEffect, useState } from 'react';
import { useSync } from '../app/hooks';

export interface NotificationIdentity {
  /** Convex user id of the verified signed-in account; null when unknown. */
  userId: string | null;
}

const UNKNOWN: NotificationIdentity = { userId: null };

/**
 * Identity used to scope locally stored notification state. It comes from the
 * authoritative `users:me` record (Convex resolves it from the verified Google
 * `tokenIdentifier`), never from a display name or a typed value.
 *
 * An unknown result (signed out, expired token, or before the first sign-in)
 * never replaces a known account: callers keep the identity they already had.
 */
export function useNotificationIdentity(active: boolean): NotificationIdentity {
  const { collab } = useSync();
  const [identity, setIdentity] = useState<NotificationIdentity>(UNKNOWN);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void collab
      .me()
      .then((row) => {
        if (cancelled || !row) return;
        setIdentity((current) =>
          current.userId === row.userId ? current : { userId: row.userId },
        );
      })
      .catch(() => {
        // Offline or signed out: keep the identity already in use.
      });
    return () => {
      cancelled = true;
    };
  }, [active, collab]);

  return identity;
}
