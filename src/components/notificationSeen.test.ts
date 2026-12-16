import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_SEEN_PREFIX,
  LEGACY_SEEN_KEY,
  SEEN_LIMIT,
  accountStorageKey,
  isUnread,
  mergeSeen,
  parseSeen,
  readSeen,
  selectedState,
  selectSeenSource,
  writeSeen,
  type SeenSource,
  type SeenStorage,
} from './notificationSeen';

/** In-memory store so the journeys run headless, without jsdom storage. */
class MemoryStorage implements SeenStorage {
  readonly map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) ?? null) : null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }
}

const ACCOUNT_A = { userId: 'user_a' };
const ACCOUNT_B = { userId: 'user_b' };
const SIGNED_OUT = { userId: null };

const notice = (id: string, at = '2026-12-16T09:00:00.000Z') => ({ id, at });

/** One page load of the bell: pick the source, then count unread notices. */
function unreadOnLoad(
  store: SeenStorage,
  identity: { userId: string | null },
  notices: { id: string; at: string }[],
  previous: SeenSource | null = null,
) {
  const source = selectSeenSource(identity, previous, store);
  const state = selectedState(source, store);
  return { source, state, unread: notices.filter((row) => isUnread(row, state)).length };
}

/** The teacher opens the bell: every loaded notice is marked seen. */
function openBell(
  store: SeenStorage,
  identity: { userId: string | null },
  source: ReturnType<typeof selectSeenSource>,
  notices: { id: string; at: string }[],
) {
  const result = mergeSeen(
    source,
    identity,
    notices.map((row) => row.id),
    store,
  );
  return result;
}

describe('notification seen state: one account per Google account', () => {
  it('account A unread state is saved only under account A', () => {
    const store = new MemoryStorage();
    const load = unreadOnLoad(store, ACCOUNT_A, [notice('message:1'), notice('invite:2')]);
    expect(load.unread).toBe(2);

    const saved = openBell(store, ACCOUNT_A, load.source, [notice('message:1')]);
    expect(saved.accountKey).toBe(accountStorageKey('user_a'));
    expect(store.map.get(accountStorageKey('user_a'))).toBe(JSON.stringify(['message:1']));
    expect(readSeen(store, accountStorageKey('user_b'))).toBeNull();
    expect(store.map.has(LEGACY_SEEN_KEY)).toBe(false);
  });

  it('account B has its own unread state after A signs out', () => {
    const store = new MemoryStorage();
    const first = unreadOnLoad(store, ACCOUNT_A, [notice('message:1')]);
    openBell(store, ACCOUNT_A, first.source, [notice('message:1')]);

    // A signs out: nothing is saved while the identity is unknown.
    const signedOut = unreadOnLoad(store, SIGNED_OUT, [notice('message:1')]);
    expect(signedOut.source.kind).toBe('pending');
    const duringSignOut = openBell(store, SIGNED_OUT, signedOut.source, [notice('message:1')]);
    expect(duringSignOut.accountKey).toBeNull();
    expect(store.map.get(accountStorageKey('user_a'))).toBe(JSON.stringify(['message:1']));

    // B signs in on the same profile: A's seen notice is unread for B.
    const b = unreadOnLoad(store, ACCOUNT_B, [notice('message:1'), notice('message:3')]);
    expect(b.source).toEqual({ kind: 'account', key: accountStorageKey('user_b') });
    expect(b.unread).toBe(2);
  });

  it('account switching and reload keeps each account independent', () => {
    const store = new MemoryStorage();
    const notices = [notice('message:1'), notice('message:2')];

    const a1 = unreadOnLoad(store, ACCOUNT_A, notices);
    openBell(store, ACCOUNT_A, a1.source, notices); // A reads everything

    const reloadA = unreadOnLoad(store, ACCOUNT_A, notices); // A reloads
    expect(reloadA.unread).toBe(0);

    const b1 = unreadOnLoad(store, ACCOUNT_B, notices); // B signs in
    expect(b1.unread).toBe(2);
    openBell(store, ACCOUNT_B, b1.source, [notice('message:1')]); // B reads one

    const reloadB = unreadOnLoad(store, ACCOUNT_B, notices);
    expect(reloadB.unread).toBe(1);

    const reloadA2 = unreadOnLoad(store, ACCOUNT_A, notices); // switch back to A
    expect(reloadA2.unread).toBe(0);
    expect(readSeen(store, accountStorageKey('user_b'))).toEqual(['message:1']);
  });

  it('sign-out and reauthentication restores the same account state', () => {
    const store = new MemoryStorage();
    const notices = [notice('message:1'), notice('message:2')];
    const a = unreadOnLoad(store, ACCOUNT_A, notices);
    openBell(store, ACCOUNT_A, a.source, [notice('message:1')]);

    const signedOut = unreadOnLoad(store, SIGNED_OUT, notices);
    // The bell still renders while signed out from the shared (none) state,
    // and opening it writes nothing.
    expect(signedOut.source.kind).toBe('pending');
    expect(signedOut.unread).toBe(2);
    openBell(store, SIGNED_OUT, signedOut.source, notices);

    const again = unreadOnLoad(store, ACCOUNT_A, notices); // token refreshed
    expect(again.unread).toBe(1);
    expect(readSeen(store, accountStorageKey('user_a'))).toEqual(['message:1']);
  });

  it('never carries a previous account key into another account', () => {
    const store = new MemoryStorage();
    const a = unreadOnLoad(store, ACCOUNT_A, [notice('message:1')]);
    // A's selection is still held in memory when B's identity arrives.
    const b = unreadOnLoad(store, ACCOUNT_B, [notice('message:1')], a.source);
    expect(b.source).toEqual({ kind: 'account', key: accountStorageKey('user_b') });
    const result = openBell(store, ACCOUNT_B, b.source, [notice('message:1')]);
    expect(result.accountKey).toBe(accountStorageKey('user_b'));
    expect(readSeen(store, accountStorageKey('user_a'))).toBeNull();
  });

  it('an unauthenticated open never claims an account or overwrites it', () => {
    const store = new MemoryStorage();
    writeSeen(store, accountStorageKey('user_a'), ['message:9']);
    const signedOut = unreadOnLoad(store, SIGNED_OUT, [notice('message:1')]);
    openBell(store, SIGNED_OUT, signedOut.source, [notice('message:1')]);
    expect(store.map.get(accountStorageKey('user_a'))).toBe(JSON.stringify(['message:9']));
    expect(store.map.has(accountStorageKey('user_b'))).toBe(false);
  });

  it('a blocked storage does not throw and keeps the session view', () => {
    const blocked: SeenStorage = {
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {
        throw new Error('QuotaExceededError');
      },
    };
    const source = selectSeenSource(ACCOUNT_A, null, blocked);
    expect(source).toEqual({ kind: 'account', key: accountStorageKey('user_a') });
    const result = mergeSeen(source, ACCOUNT_A, ['message:1'], blocked);
    expect(result.state).toEqual(['message:1']);
    expect(result.accountKey).toBeNull();
    expect(selectedState(source, blocked)).toBeNull();
  });
});

describe('notification seen state: legacy state is preserved', () => {
  it('inherits a bare ISO cutoff without modifying the legacy key', () => {
    const store = new MemoryStorage();
    const legacy = '2026-12-15T10:00:00.000Z';
    store.map.set(LEGACY_SEEN_KEY, legacy);
    const notices = [notice('old:1', '2026-12-15T09:00:00.000Z'), notice('new:1')];

    const load = unreadOnLoad(store, ACCOUNT_A, notices);
    expect(load.source).toEqual({ kind: 'legacy', key: LEGACY_SEEN_KEY });
    expect(load.unread).toBe(1); // only the notice after the cutoff

    const result = openBell(store, ACCOUNT_A, load.source, notices);
    expect(result.accountKey).toBe(accountStorageKey('user_a'));
    // The cutoff entry is kept in the account's copy so older notices stay read.
    expect(readSeen(store, accountStorageKey('user_a'))).toContain(legacy);
    expect(store.map.get(LEGACY_SEEN_KEY)).toBe(legacy);
  });

  it('a second account inherits the same untouched legacy value', () => {
    const store = new MemoryStorage();
    const legacy = JSON.stringify(['invitation:1']);
    store.map.set(LEGACY_SEEN_KEY, legacy);
    const notices = [notice('invitation:1'), notice('message:2')];

    const a = unreadOnLoad(store, ACCOUNT_A, notices);
    openBell(store, ACCOUNT_A, a.source, notices);
    const b = unreadOnLoad(store, ACCOUNT_B, notices);
    openBell(store, ACCOUNT_B, b.source, notices);

    expect(readSeen(store, accountStorageKey('user_a'))).toContain('invitation:1');
    expect(readSeen(store, accountStorageKey('user_b'))).toContain('invitation:1');
    expect(store.map.get(LEGACY_SEEN_KEY)).toBe(legacy);
  });

  it('an account with its own state does not re-inherit the legacy value', () => {
    const store = new MemoryStorage();
    store.map.set(LEGACY_SEEN_KEY, JSON.stringify(['invitation:1']));
    writeSeen(store, accountStorageKey('user_a'), ['message:2']);
    const load = unreadOnLoad(store, ACCOUNT_A, [notice('invitation:1'), notice('message:2')]);
    expect(load.source).toEqual({ kind: 'account', key: accountStorageKey('user_a') });
    expect(load.unread).toBe(1);
  });

  it('parses every historic value shape and refuses unsupported shapes', () => {
    expect(parseSeen(null)).toBeNull();
    expect(parseSeen('')).toBeNull();
    expect(parseSeen('2026-12-15T10:00:00.000Z')).toEqual(['2026-12-15T10:00:00.000Z']);
    expect(parseSeen(JSON.stringify('2026-12-15T10:00:00.000Z'))).toEqual([
      '2026-12-15T10:00:00.000Z',
    ]);
    expect(parseSeen(JSON.stringify(['a', 'b']))).toEqual(['a', 'b']);
    expect(parseSeen('{not json')).toBeNull();
    expect(parseSeen(JSON.stringify({ ids: ['a'] }))).toBeNull();
    expect(parseSeen(JSON.stringify([1, 2]))).toBeNull();
  });

  it('keeps the newest ids when the stored list reaches its cap', () => {
    const store = new MemoryStorage();
    const many = Array.from({ length: SEEN_LIMIT + 5 }, (_, index) => `message:${index}`);
    const source = selectSeenSource(ACCOUNT_A, null, store) as Extract<
      SeenSource,
      { kind: 'account' }
    >;
    const result = mergeSeen(source, ACCOUNT_A, many, store);
    expect(result.state).toHaveLength(SEEN_LIMIT);
    expect(result.state?.[result.state.length - 1]).toBe(`message:${SEEN_LIMIT + 4}`);
  });

  it('uses the account prefix for every stored account key', () => {
    expect(accountStorageKey('user_a').startsWith(`${ACCOUNT_SEEN_PREFIX}.`)).toBe(true);
    expect(accountStorageKey('user_a')).not.toContain('@');
  });
});
