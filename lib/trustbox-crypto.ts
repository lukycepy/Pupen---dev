import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import { CODE_ALPHABET } from '@/lib/trustbox';

/**
 * Šifrování Schránky důvěry na aplikační úrovni (SEC-011). Klíč TRUSTBOX_ENCRYPTION_KEY je jen v env aplikace,
 * v DB je jen šifrový text, takže únik zálohy DB obsah neprozradí. Odvozené podklíče: šifrování a HMAC kódu.
 */

export function isTrustboxConfigured(): boolean {
  return (process.env.TRUSTBOX_ENCRYPTION_KEY ?? '').trim().length >= 32;
}

function subkey(purpose: 'enc' | 'code'): Buffer {
  const secret = (process.env.TRUSTBOX_ENCRYPTION_KEY ?? '').trim();
  if (secret.length < 32) throw new Error('TRUSTBOX_ENCRYPTION_KEY chybí nebo je kratší než 32 znaků');
  return createHash('sha256').update(`pupen-trustbox:${purpose}:`).update(secret).digest();
}

export function encryptBuffer(plain: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', subkey('enc'), iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function decryptBuffer(data: Buffer): Buffer {
  const decipher = createDecipheriv('aes-256-gcm', subkey('enc'), data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
}

export function encryptJson(value: unknown): string {
  return `v1:${encryptBuffer(Buffer.from(JSON.stringify(value), 'utf8')).toString('base64url')}`;
}

export function decryptJson<T>(value: string): T | null {
  try {
    if (!value.startsWith('v1:')) return null;
    return JSON.parse(decryptBuffer(Buffer.from(value.slice(3), 'base64url')).toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function hashCode(code: string): string {
  return createHmac('sha256', subkey('code')).update(code).digest('hex');
}

export function generateCode(): string {
  const groups: string[] = [];
  for (let g = 0; g < 5; g += 1) {
    let group = '';
    for (let i = 0; i < 4; i += 1) group += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    groups.push(group);
  }
  return groups.join('-');
}

export function generateLabel(): string {
  let out = '';
  for (let i = 0; i < 5; i += 1) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}
