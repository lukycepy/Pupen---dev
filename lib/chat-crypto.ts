/**
 * Koncové šifrování chatu (COM-043) přes WebCrypto. Soukromý klíč neopouští zařízení (jen šifrovaná záloha do souboru).
 * Klíč místnosti (AES-GCM 256) se pro každého člena zabalí klíčem odvozeným přes ECDH P-256.
 */
const subtle = () => globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const toB64 = (data: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(data as ArrayBuffer)));
export const fromB64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const random = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));
const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;

export async function generateIdentity(): Promise<{ publicKey: string; privateJwk: JsonWebKey }> {
  const pair = await subtle().generateKey(ECDH, true, ['deriveKey']);
  return { publicKey: toB64(await subtle().exportKey('raw', pair.publicKey)), privateJwk: await subtle().exportKey('jwk', pair.privateKey) };
}
/** Klíč pro běžné používání: neexportovatelný, takže ho skript ze stránky nevyčte. */
export const importPrivate = (jwk: JsonWebKey) => subtle().importKey('jwk', jwk, ECDH, false, ['deriveKey']);
export const publicFromJwk = (jwk: JsonWebKey) => {
  const part = (v: string) => fromB64(v.replace(/-/g, '+').replace(/_/g, '/'));
  return toB64(new Uint8Array([4, ...part(jwk.x!), ...part(jwk.y!)]));
};

async function wrapKey(mine: CryptoKey, theirPublic: string): Promise<CryptoKey> {
  const theirs = await subtle().importKey('raw', fromB64(theirPublic), ECDH, false, []);
  return subtle().deriveKey({ name: 'ECDH', public: theirs }, mine, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function seal(key: CryptoKey, text: string | Uint8Array, context: string): Promise<{ iv: string; cipher: string }> {
  const iv = random(12);
  const data = typeof text === 'string' ? enc.encode(text) : text;
  const out = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(context) }, key, data as BufferSource);
  return { iv: toB64(iv), cipher: toB64(out) };
}
export async function openBytes(key: CryptoKey, iv: string, cipher: string, context: string): Promise<Uint8Array> {
  return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(iv), additionalData: enc.encode(context) }, key, fromB64(cipher)));
}
export const open = async (key: CryptoKey, iv: string, cipher: string, context: string) => dec.decode(await openBytes(key, iv, cipher, context));

export const newRoomKey = () => random(32);
export const importRoomKey = (raw: Uint8Array) => subtle().importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);

export async function wrapRoomKey(mine: CryptoKey, theirPublic: string, roomKey: Uint8Array, roomId: string) {
  const { iv, cipher } = await seal(await wrapKey(mine, theirPublic), roomKey, `room:${roomId}`);
  return { wrapped: cipher, iv };
}
export async function unwrapRoomKey(mine: CryptoKey, wrapperPublic: string, wrapped: string, iv: string, roomId: string): Promise<Uint8Array> {
  return openBytes(await wrapKey(mine, wrapperPublic), iv, wrapped, `room:${roomId}`);
}

/** Otisk veřejného klíče k ověření z očí do očí. */
export async function fingerprint(publicKey: string): Promise<string> {
  const hash = new Uint8Array(await subtle().digest('SHA-256', fromB64(publicKey)));
  return (Array.from(hash.slice(0, 10), (b) => b.toString(16).padStart(2, '0')).join('').match(/.{4}/g) ?? []).join(' ').toUpperCase();
}

async function passKey(passphrase: string, salt: Uint8Array) {
  const base = await subtle().importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', salt: salt as BufferSource, iterations: 600_000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
/** Záloha klíče do souboru, chráněná heslem. Na server se neposílá. */
export async function exportBackup(jwk: JsonWebKey, passphrase: string): Promise<string> {
  const salt = random(16);
  return JSON.stringify({ v: 1, salt: toB64(salt), ...(await seal(await passKey(passphrase, salt), JSON.stringify(jwk), 'backup')) });
}
export async function importBackup(file: string, passphrase: string): Promise<JsonWebKey> {
  const { salt, iv, cipher } = JSON.parse(file) as { salt: string; iv: string; cipher: string };
  return JSON.parse(await open(await passKey(passphrase, fromB64(salt)), iv, cipher, 'backup'));
}
