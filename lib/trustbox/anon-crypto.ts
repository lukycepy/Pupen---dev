import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, randomInt, timingSafeEqual } from 'crypto';

/**
 * Aplikační šifrování anonymní schránky důvěry (AES-256-GCM).
 * Klíč: TRUSTBOX_ENCRYPTION_KEY = 32 bajtů jako hex (64 znaků) nebo base64.
 * Z hlavního klíče se přes HKDF odvozuje šifrovací klíč a pepř pro hashe kódů.
 */

type Keys = { enc: Buffer; pepper: Buffer };
let cached: { raw: string; keys: Keys | null } | null = null;

function decodeKey(raw: string): Buffer | null {
  const v = raw.trim();
  if (!v) return null;
  if (/^[0-9a-f]{64}$/i.test(v)) return Buffer.from(v, 'hex');
  try {
    const b = Buffer.from(v, 'base64');
    if (b.length === 32) return b;
  } catch {}
  return null;
}

function getKeys(): Keys | null {
  const raw = String(process.env.TRUSTBOX_ENCRYPTION_KEY || '');
  if (cached && cached.raw === raw) return cached.keys;
  const master = decodeKey(raw);
  const keys = master
    ? {
        enc: Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), 'pupen-trustbox-enc-v1', 32)),
        pepper: Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), 'pupen-trustbox-pepper-v1', 32)),
      }
    : null;
  cached = { raw, keys };
  return keys;
}

export function isAnonTrustBoxConfigured() {
  return getKeys() !== null;
}

export class TrustBoxNotConfiguredError extends Error {
  constructor() {
    super('TRUSTBOX_NOT_CONFIGURED');
  }
}

function requireKeys(): Keys {
  const k = getKeys();
  if (!k) throw new TrustBoxNotConfiguredError();
  return k;
}

/** Zašifruje libovolnou JSON hodnotu → "v1.<iv>.<tag>.<ciphertext>" (base64url). */
export function encryptJson(value: unknown): string {
  const { enc } = requireKeys();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', enc, iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(value ?? null), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), ct.toString('base64url')].join('.');
}

export function decryptJson<T = unknown>(payload: string): T | null {
  const { enc } = requireKeys();
  const parts = String(payload || '').split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', enc, Buffer.from(parts[1], 'base64url'));
    decipher.setAuthTag(Buffer.from(parts[2], 'base64url'));
    const pt = Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64url')), decipher.final()]);
    return JSON.parse(pt.toString('utf8')) as T;
  } catch {
    return null;
  }
}

/** SHA-256 s pepřem (tajný kód podnětu, ověřovací kód). */
export function pepperedHash(value: string, scope: string) {
  const { pepper } = requireKeys();
  return createHash('sha256').update(pepper).update(`|${scope}|`).update(value).digest('hex');
}

export function safeHexEqual(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

/**
 * Klíč pro rate limit bez uložení IP: HMAC(IP) s denně rotující solí.
 * Ze záznamu nelze IP zpětně získat a druhý den se nedá ani porovnat.
 */
export function anonymousRateKey(ip: string) {
  const day = new Date().toISOString().slice(0, 10);
  const secret = getKeys()?.pepper || Buffer.from(String(process.env.CRON_SECRET || 'pupen'));
  return createHmac('sha256', secret).update(`${day}|${ip}`).digest('hex').slice(0, 32);
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Tajný kód podnětu: 16 znaků ve skupinách po 4 (≈80 bitů). */
export function generateSecretCode() {
  let out = '';
  for (let i = 0; i < 16; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out.match(/.{4}/g)!.join('-');
}

export function normalizeSecretCode(input: unknown) {
  return String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
}

export function generateVerificationCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function randomToken() {
  return randomBytes(32).toString('base64url');
}
