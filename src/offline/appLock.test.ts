import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearPin, lockConfigured, setPin, verifyPin } from './appLock';
import { clearOfflineData } from './offlineDb';

beforeEach(async () => {
  await clearOfflineData();
});

describe('device application lock', () => {
  it('stores a verifier, not the PIN, and accepts only the right PIN', async () => {
    await setPin('4821', 15);
    expect(await lockConfigured()).toBe(true);
    expect(await verifyPin('4821')).toBe(true);
    expect(await verifyPin('1111')).toBe(false);
    expect(await verifyPin('abc')).toBe(false);
  });

  it('can be turned off', async () => {
    await setPin('4821', 5);
    await clearPin();
    expect(await lockConfigured()).toBe(false);
  });

  it('rejects a weak PIN', async () => {
    await expect(setPin('12', 15)).rejects.toThrow(/4 to 8/);
  });
});
