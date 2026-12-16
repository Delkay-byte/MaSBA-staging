/**
 * Local "seen" state for the notification bell.
 *
 * Seen state belongs to a Google account inside one browser profile, never to
 * the profile as a whole: two teachers signing in on the same device must not
 * inherit each other's read or unread notices.
 *
 * - The account key uses the Convex user id from `users:me`, which Convex
 *   derives from the verified Google `tokenIdentifier`. A display name or a
 *   typed email is never used as an identity.
 * - The older global key `masba.notifications.seen` (a bare ISO cutoff
 *   timestamp, or an array of notice ids) holds no owner information. It is
 *   kept unchanged as a read-only inheritance source: every account that has
 *   no saved state of its own starts from it once it has a verified identity.
 * - While the identity is unknown (signed out, or before the first verified
 *   lookup) nothing is written, so an unauthenticated write can never claim an
 *   account's state. An unknown identity also never reuses a previous
 *   account's key, so a stale selection cannot write into another account.
 */

export const LEGACY_SEEN_KEY = 'masba.notifications.seen';
export const ACCOUNT_SEEN_PREFIX = 'masba.notifications.v2.seen';
/** Saved notice ids per account. Insertion order, oldest dropped first. */
export const SEEN_LIMIT = 400;

/** A notice is identified by its id, plus its timestamp for legacy cutoffs. */
export interface SeenEntry {
  id?: string;
  at: string;
}

export type SeenState = string[] | null;

export type SeenSource =
  | { kind: 'account'; key: string }
  /** Signed-in account known, but no verified user id yet: read only. */
  | { kind: 'pending' }
  | { kind: 'legacy'; key: string }
  | { kind: 'none' };

export interface NotificationIdentity {
  /** Convex user id for the verified signed-in account; null when unknown. */
  userId: string | null;
}

export interface SeenStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserStorage(): SeenStorage | null {
  try {
    return typeof window === 'undefined' ? null : (window.localStorage ?? null);
  } catch {
    return null;
  }
}

/** Parses a stored value. A legacy ISO timestamp becomes a cutoff marker. */
export function parseSeen(raw: string | null): SeenState {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((entry) => typeof entry === 'string')) {
      return parsed as string[];
    }
    if (typeof parsed === 'string') return [parsed];
    return null;
  } catch {
    // The first implementation stored a bare ISO timestamp, not JSON.
    return /^\d{4}-\d{2}-\d{2}T/.test(raw) ? [raw] : null;
  }
}

export function readSeen(store: SeenStorage | null, key: string): SeenState {
  if (!store) return null;
  try {
    return parseSeen(store.getItem(key));
  } catch {
    return null;
  }
}

export function writeSeen(store: SeenStorage | null, key: string, ids: string[]): boolean {
  if (!store) return false;
  try {
    store.setItem(key, JSON.stringify(ids));
    return true;
  } catch {
    // Blocked storage: the bell still works for this session only.
    return false;
  }
}

/**
 * A stored cutoff marks every notice up to that moment as seen; notice ids
 * match exactly. A missing or empty state means everything is unread.
 */
export function isUnread(notice: SeenEntry, state: SeenState): boolean {
  if (!state || state.length === 0) return true;
  if (state.some((entry) => /^\d{4}-\d{2}-\d{2}T/.test(entry) && notice.at <= entry)) return false;
  if (notice.id && state.includes(notice.id)) return false;
  return true;
}

export function accountStorageKey(userId: string): string {
  return `${ACCOUNT_SEEN_PREFIX}.${userId}`;
}

/**
 * Chooses which stored state is the source of truth right now.
 *
 * `previous` is the selection already rendered. It is reused only while the
 * identity stays unknown, so the bell does not flicker on a signed-out render;
 * as soon as a verified account is known the selection is recomputed from that
 * account alone.
 */
export function selectSeenSource(
  identity: NotificationIdentity,
  previous: SeenSource | null,
  store: SeenStorage | null,
): SeenSource {
  if (identity.userId) {
    const key = accountStorageKey(identity.userId);
    if (readSeen(store, key) !== null) return { kind: 'account', key };
    if (previous?.kind === 'legacy' || previous?.kind === 'none') {
      return previous.kind === 'legacy' ? previous : { kind: 'account', key };
    }
    if (readSeen(store, LEGACY_SEEN_KEY) !== null) return { kind: 'legacy', key: LEGACY_SEEN_KEY };
    return { kind: 'account', key };
  }
  if (previous?.kind === 'legacy' || previous?.kind === 'none') return previous;
  return { kind: 'pending' };
}

/** The state the bell displays for a selection. */
export function selectedState(selected: SeenSource, store: SeenStorage | null): SeenState {
  if (selected.kind === 'account' || selected.kind === 'legacy') {
    return readSeen(store, selected.key);
  }
  return null;
}

function appendIds(current: SeenState, ids: string[]): string[] {
  const merged = new Set(current ?? []);
  ids.forEach((id) => merged.add(id));
  return Array.from(merged).slice(-SEEN_LIMIT);
}

export interface SeenSnapshot {
  /** What the bell should display after the merge. */
  state: SeenState;
  /** The account key that now holds the merged state, when known. */
  accountKey: string | null;
}

function mergeAccount(
  store: SeenStorage | null,
  key: string,
  identity: NotificationIdentity,
  ids: string[],
  inheritLegacy: boolean,
): SeenSnapshot {
  const saved = readSeen(store, key);
  if (saved !== null) {
    const next = appendIds(saved, ids);
    writeSeen(store, key, next);
    return { state: next, accountKey: key };
  }
  if (!identity.userId) return { state: null, accountKey: null };
  // First write for a verified account: start from its own rows plus any
  // inherited legacy value. The legacy key itself is never modified.
  const inherited = inheritLegacy ? (readSeen(store, LEGACY_SEEN_KEY) ?? []) : [];
  const next = appendIds(inherited, ids);
  const written = writeSeen(store, key, next);
  return { state: next, accountKey: written ? key : null };
}

/**
 * Records that the given notices were seen.
 *
 * - A verified account saves under its own key, starting from the legacy value
 *   when it has no state yet (inherited again only if the write failed, so a
 *   blocked or full storage does not lose the teacher's marks as read).
 * - A pending identity saves nothing and only updates this session's view.
 */
export function mergeSeen(
  selected: SeenSource,
  identity: NotificationIdentity,
  ids: string[],
  store: SeenStorage | null,
): SeenSnapshot {
  const base = selectedState(selected, store);
  if (ids.length === 0) return { state: base, accountKey: null };

  if (selected.kind === 'account') {
    return mergeAccount(store, selected.key, identity, ids, false);
  }
  if (selected.kind === 'legacy') {
    if (!identity.userId) {
      return { state: appendIds(base, ids), accountKey: null };
    }
    return mergeAccount(store, accountStorageKey(identity.userId), identity, ids, true);
  }
  if (selected.kind === 'pending' && identity.userId) {
    return mergeAccount(store, accountStorageKey(identity.userId), identity, ids, true);
  }
  return { state: appendIds(base, ids), accountKey: null };
}

/** The default store used by the bell. */
export function seenStorage(): SeenStorage | null {
  return browserStorage();
}
