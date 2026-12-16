import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Šifrování citlivých polí v DB (SEC-011), AES-256-GCM s klíčem FIELD_ENCRYPTION_KEY.
 * Bez klíče se ukládá čitelný text; dříve uložené čitelné hodnoty se čtou beze změny.
 */
const PREFIX = 'enc1:';
const key = () => {
  const secret = (process.env.FIELD_ENCRYPTION_KEY ?? '').trim();
  return secret.length >= 32 ? createHash('sha256').update(`pupen-field:${secret}`).digest() : null;
};

export function sealField(value: string): string {
  const k = key();
  if (!k) return value;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', k, iv);
  const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

export function openField(value: string): string {
  if (!value?.startsWith(PREFIX)) return value;
  try {
    const data = Buffer.from(value.slice(PREFIX.length), 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key()!, data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return '?';
  }
}
