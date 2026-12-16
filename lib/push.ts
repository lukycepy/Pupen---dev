import { createPrivateKey, sign } from 'node:crypto';

/** Web Push bez knihovny a bez payloadu: stačí VAPID JWT. Text si service worker stáhne z /api/push. */
export const pushConfigured = () => !!process.env.VAPID_PUBLIC_KEY && !!process.env.VAPID_PRIVATE_KEY;

/** Jen známé push služby prohlížečů, aby server nešlo použít k volání cizích adres. */
export function isPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/.test(u.hostname);
  } catch {
    return false;
  }
}

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

export function vapidHeader(endpoint: string, publicKey: string, privateKey: string): string {
  const pub = Buffer.from(publicKey, 'base64url');
  const key = createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', d: privateKey, x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33, 65).toString('base64url') },
    format: 'jwk',
  });
  const body = `${b64({ typ: 'JWT', alg: 'ES256' })}.${b64({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 3600, sub: 'mailto:info@pupen.org' })}`;
  const signature = sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `vapid t=${body}.${signature}, k=${publicKey}`;
}

/** Vrací 'gone' u zaniklého odběru, aby ho volající smazal. */
export async function sendPush(endpoint: string): Promise<'ok' | 'gone' | 'error'> {
  if (!pushConfigured() || !isPushEndpoint(endpoint)) return 'error';
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { TTL: '3600', Urgency: 'high', 'Content-Length': '0', Authorization: vapidHeader(endpoint, process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!) },
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!res) return 'error';
  return res.status === 404 || res.status === 410 ? 'gone' : res.ok ? 'ok' : 'error';
}
