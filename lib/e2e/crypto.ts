'use client';

import { canonicalJwk, sanitizePublicJwk, type PublicJwk } from './shared';

/**
 * E2E šifrování v prohlížeči (Web Crypto API):
 * - identita: ECDH P-256, privátní klíč jen v IndexedDB zařízení,
 * - konverzace: ECDH → HKDF-SHA-256 → AES-256-GCM, každá zpráva má vlastní náhodné 12B IV,
 * - záloha: privátní klíč zašifrovaný heslem (PBKDF2-SHA-256 → AES-256-GCM).
 */

const enc = new TextEncoder();
const dec = new TextDecoder();
const subtle = () => {
  if (typeof window === 'undefined' || !window.crypto?.subtle) throw new Error('E2E_UNSUPPORTED');
  return window.crypto.subtle;
};

export const toB64 = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
};
export const fromB64 = (b64: string) => {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
};
const randomBytes = (n: number) => window.crypto.getRandomValues(new Uint8Array(n));
const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();

export type Identity = { privateKey: CryptoKey; publicJwk: PublicJwk; fingerprint: string };

export async function fingerprintOf(jwk: PublicJwk) {
  return hex(await subtle().digest('SHA-256', enc.encode(canonicalJwk(jwk))));
}

export async function generateIdentity(): Promise<Identity> {
  const pair = await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const raw = await subtle().exportKey('jwk', pair.publicKey);
  const publicJwk = sanitizePublicJwk(raw);
  if (!publicJwk) throw new Error('E2E_KEYGEN_FAILED');
  return { privateKey: pair.privateKey, publicJwk, fingerprint: await fingerprintOf(publicJwk) };
}

const importPublic = (jwk: PublicJwk) => subtle().importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, []);

/** Symetrický klíč konverzace; oběma stranám vyjde stejný (info = seřazená ID účastníků). */
export async function deriveConversationKey(me: Identity, myId: string, peerJwk: PublicJwk, peerId: string) {
  const shared = await subtle().deriveBits({ name: 'ECDH', public: await importPublic(peerJwk) }, me.privateKey, 256);
  const hkdf = await subtle().importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const info = enc.encode(`pupen-e2e-chat:v1:${[myId, peerId].sort().join(':')}`);
  const salt = await subtle().digest('SHA-256', enc.encode('pupen-e2e-chat-salt:v1'));
  return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info }, hkdf, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptMessage(key: CryptoKey, plaintext: string) {
  const iv = randomBytes(12);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plaintext));
  return { ciphertext: toB64(ct), iv: toB64(iv) };
}

export async function decryptMessage(key: CryptoKey, ciphertext: string, iv: string) {
  const pt = await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, key, fromB64(ciphertext));
  return dec.decode(pt);
}

// --- Záloha / přenos privátního klíče --------------------------------------------

export type KeyBackup = { v: 1; fingerprint: string; salt: string; iv: string; iterations: number; ciphertext: string };
export const BACKUP_ITERATIONS = 600_000;

async function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const base = await subtle().importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function exportBackup(me: Identity, password: string): Promise<KeyBackup> {
  if (password.length < 10) throw new Error('E2E_WEAK_PASSWORD');
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const jwk = await subtle().exportKey('jwk', me.privateKey);
  const key = await passwordKey(password, salt, BACKUP_ITERATIONS);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(jwk)));
  return { v: 1, fingerprint: me.fingerprint, salt: toB64(salt), iv: toB64(iv), iterations: BACKUP_ITERATIONS, ciphertext: toB64(ct) };
}

export async function importBackup(backup: KeyBackup, password: string): Promise<Identity> {
  let jwk: JsonWebKey;
  try {
    const key = await passwordKey(password, fromB64(backup.salt), backup.iterations);
    jwk = JSON.parse(dec.decode(await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(backup.iv) }, key, fromB64(backup.ciphertext))));
  } catch {
    throw new Error('E2E_BAD_PASSWORD');
  }
  const publicJwk = sanitizePublicJwk({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y });
  if (!publicJwk) throw new Error('E2E_BAD_BACKUP');
  const privateKey = await subtle().importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const fingerprint = await fingerprintOf(publicJwk);
  if (fingerprint !== backup.fingerprint) throw new Error('E2E_BAD_BACKUP');
  return { privateKey, publicJwk, fingerprint };
}

export function parseBackup(input: unknown): KeyBackup | null {
  const b = input as Partial<KeyBackup> | null;
  if (!b || typeof b !== 'object') return null;
  if (typeof b.fingerprint !== 'string' || typeof b.salt !== 'string' || typeof b.iv !== 'string' || typeof b.ciphertext !== 'string') return null;
  const iterations = Number(b.iterations);
  if (!Number.isInteger(iterations) || iterations < 100_000 || iterations > 5_000_000) return null;
  return { v: 1, fingerprint: b.fingerprint, salt: b.salt, iv: b.iv, iterations, ciphertext: b.ciphertext };
}

// --- IndexedDB: privátní klíč zůstává jen v tomto prohlížeči ------------------------

const DB = 'pupen-e2e';
const STORE = 'identities';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const r = run(db.transaction(STORE, mode).objectStore(STORE));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  } finally {
    db.close();
  }
}

export async function loadIdentity(userId: string): Promise<Identity | null> {
  const v = (await tx('readonly', (s) => s.get(userId))) as Identity | undefined;
  return v?.privateKey && v.publicJwk && v.fingerprint ? v : null;
}

export async function saveIdentity(userId: string, id: Identity) {
  await tx('readwrite', (s) => s.put(id, userId));
}

export async function deleteIdentity(userId: string) {
  await tx('readwrite', (s) => s.delete(userId));
}
