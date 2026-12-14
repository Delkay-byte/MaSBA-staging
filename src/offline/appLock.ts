import { getAppLock, setAppLock } from './offlineDb';

const ITERATIONS = 210_000;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function derive(pin: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return toBase64(new Uint8Array(bits));
}

function equalConstantTime(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) {
    difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return difference === 0;
}

export function validPin(pin: string): boolean {
  return /^\d{4,8}$/.test(pin);
}

export async function lockConfigured(): Promise<boolean> {
  const record = await getAppLock();
  return Boolean(record?.enabled);
}

export async function lockTimeout(): Promise<number> {
  const record = await getAppLock();
  return record?.timeoutMinutes ?? 15;
}

/**
 * Stores only a salted PBKDF2 verifier, never the PIN. This protects against
 * casual access to an unlocked browser profile, not against malware or a
 * determined attacker with the device.
 */
export async function setPin(pin: string, timeoutMinutes: number): Promise<void> {
  if (!validPin(pin)) throw new Error('Use a 4 to 8 digit PIN.');
  if (!(timeoutMinutes >= 1 && timeoutMinutes <= 240)) {
    throw new Error('The lock timeout must be between 1 and 240 minutes.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const verifier = await derive(pin, salt, ITERATIONS);
  await setAppLock({
    key: 'appLock',
    enabled: true,
    salt: toBase64(salt),
    verifier,
    iterations: ITERATIONS,
    timeoutMinutes,
    updatedAt: new Date().toISOString(),
  });
}

export async function verifyPin(pin: string): Promise<boolean> {
  const record = await getAppLock();
  if (!record?.enabled) return true;
  if (!validPin(pin)) return false;
  const candidate = await derive(pin, fromBase64(record.salt), record.iterations);
  return equalConstantTime(candidate, record.verifier);
}

export async function clearPin(): Promise<void> {
  const record = await getAppLock();
  if (!record) return;
  await setAppLock({ ...record, enabled: false, updatedAt: new Date().toISOString() });
}

export async function setLockTimeout(timeoutMinutes: number): Promise<void> {
  const record = await getAppLock();
  if (!record) throw new Error('Set a PIN first.');
  if (!(timeoutMinutes >= 1 && timeoutMinutes <= 240)) {
    throw new Error('The lock timeout must be between 1 and 240 minutes.');
  }
  await setAppLock({ ...record, timeoutMinutes, updatedAt: new Date().toISOString() });
}
