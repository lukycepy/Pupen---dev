/**
 * Sdílené (server i prohlížeč) pomocníky E2E chatu. Server nikdy nevidí plaintext ani privátní klíč –
 * kontroluje jen tvar veřejného klíče (JWK, ECDH P-256) a jeho otisk.
 */
export type PublicJwk = { kty: 'EC'; crv: 'P-256'; x: string; y: string };

const B64URL = /^[A-Za-z0-9_-]{43}$/;

/** Ověří a zúží JWK na veřejné složky; privátní `d` nebo jiný typ klíče → null. */
export function sanitizePublicJwk(input: unknown): PublicJwk | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const j = input as Record<string, unknown>;
  if ('d' in j) return null;
  if (j.kty !== 'EC' || j.crv !== 'P-256') return null;
  if (typeof j.x !== 'string' || typeof j.y !== 'string' || !B64URL.test(j.x) || !B64URL.test(j.y)) return null;
  return { kty: 'EC', crv: 'P-256', x: j.x, y: j.y };
}

/** Kanonický řetězec pro otisk (RFC 7638 – pořadí klíčů crv, kty, x, y). */
export function canonicalJwk(jwk: PublicJwk) {
  return JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });
}

export const FINGERPRINT_RE = /^[0-9A-F]{64}$/;
export const IV_B64_RE = /^[A-Za-z0-9+/]{16}$/;
export const CIPHERTEXT_B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/** Čitelná podoba otisku: 16 skupin po 4 znacích. */
export function formatFingerprint(fp: string) {
  return (fp.match(/.{1,4}/g) || []).join(' ');
}
