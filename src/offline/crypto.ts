/**
 * Local encryption at rest.
 *
 * A randomly generated AES-GCM master key encrypts each sensitive record.
 * The master key is wrapped by a key derived from a high-entropy recovery
 * passphrase (PBKDF2-SHA-256). Only the wrapped key, salt and a verification
 * token are stored; the unlocked key lives in module memory and is cleared on
 * lock. AES-GCM nonces are fresh random values for every encryption.
 *
 * This protects a lost or sleeping device. It does not protect data while the
 * app is unlocked, from malware, or from a malicious browser extension.
 */
import { deleteVault, getVault, setVault } from './offlineDb';
import type { VaultRecord } from './types';

export const ENCRYPTED_PREFIX = 'enc:v1:';
const ITERATIONS = 310_000;
const SALT_BYTES = 16;
const NONCE_BYTES = 12;
const CHECK_TEXT = 'MaSBA-vault-verification-v1';

export interface EncryptedBlob {
  iv: string;
  data: string;
}

export class VaultLockedError extends Error {
  constructor(message = 'Local records are encrypted. Unlock with the recovery passphrase.') {
    super(message);
    this.name = 'VaultLockedError';
  }
}

let masterKey: CryptoKey | null = null;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

async function importAesKey(bytes: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function deriveWrappingKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', encode(passphrase), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function encryptBytes(bytes: Uint8Array, key: CryptoKey): Promise<EncryptedBlob> {
  const iv = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
  return { iv: toBase64(iv), data: toBase64(new Uint8Array(encrypted)) };
}

async function decryptBytes(blob: EncryptedBlob, key: CryptoKey): Promise<Uint8Array> {
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(blob.iv) },
      key,
      fromBase64(blob.data),
    ),
  );
}

export function strongPassphrase(passphrase: string): boolean {
  return passphrase.length >= 12 && !/^\d+$/.test(passphrase);
}

export async function vaultExists(): Promise<boolean> {
  return Boolean(await getVault());
}

/** Creates a new vault. Refuses to overwrite an existing one. */
export async function createVault(passphrase: string): Promise<void> {
  if (!strongPassphrase(passphrase)) {
    throw new Error(
      'Use a recovery passphrase of at least 12 characters with non-digit characters.',
    );
  }
  if (await vaultExists()) throw new Error('A recovery vault already exists on this device.');
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const wrapping = await deriveWrappingKey(passphrase, salt);
  const keyBytes = crypto.getRandomValues(new Uint8Array(32));
  const wrappedKey = await encryptBytes(keyBytes, wrapping);
  masterKey = await importAesKey(keyBytes);
  const check = await encryptBytes(encode(CHECK_TEXT), masterKey);
  const record: VaultRecord = {
    key: 'vault',
    version: 1,
    salt: toBase64(salt),
    iterations: ITERATIONS,
    wrappedKey,
    check,
    createdAt: new Date().toISOString(),
  };
  await setVault(record);
}

/** Returns false for a wrong passphrase or a missing vault. */
export async function unlockVault(passphrase: string): Promise<boolean> {
  const record = await getVault();
  if (!record || record.version !== 1) return false;
  try {
    const wrapping = await deriveWrappingKey(passphrase, fromBase64(record.salt));
    const keyBytes = await decryptBytes(record.wrappedKey, wrapping);
    const candidate = await importAesKey(keyBytes);
    const check = decode(await decryptBytes(record.check, candidate));
    if (check !== CHECK_TEXT) return false;
    masterKey = candidate;
    return true;
  } catch {
    return false;
  }
}

export function lockVault(): void {
  masterKey = null;
}

export function getVaultKey(): CryptoKey | null {
  return masterKey;
}

export function isEncrypted(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith(ENCRYPTED_PREFIX);
}

export async function encryptString(text: string): Promise<string> {
  const key = masterKey;
  if (!key) throw new VaultLockedError();
  const blob = await encryptBytes(encode(text), key);
  return `${ENCRYPTED_PREFIX}${JSON.stringify(blob)}`;
}

export async function decryptString<T = string>(stored: string): Promise<T> {
  if (!isEncrypted(stored)) return stored as unknown as T;
  const key = masterKey;
  if (!key) throw new VaultLockedError();
  let blob: EncryptedBlob;
  try {
    blob = JSON.parse(stored.slice(ENCRYPTED_PREFIX.length)) as EncryptedBlob;
  } catch {
    throw new Error('This local record is damaged. Restore from an authorised cloud backup.');
  }
  return decode(await decryptBytes(blob, key)) as unknown as T;
}

export async function encryptJson(value: unknown): Promise<string> {
  return encryptString(JSON.stringify(value));
}

export async function decryptJson<T>(stored: string): Promise<T> {
  return JSON.parse(await decryptString(stored)) as T;
}

/** Removes the vault record and the in-memory key. Recovery must come from cloud. */
export async function destroyVault(): Promise<void> {
  lockVault();
  await deleteVault();
}
