/**
 * In-page signal used by screens that already know a notice-worthy action
 * happened (for example a message being sent). The notification bell reloads
 * its feed immediately instead of waiting for the next poll.
 */
const listeners = new Set<() => void>();

export function refreshNotifications(): void {
  listeners.forEach((listener) => listener());
}

export function subscribeNotifications(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
