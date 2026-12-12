import crypto from 'node:crypto';
import { getServerSupabase } from '@/lib/supabase-server';

/**
 * Web Push (RFC 8030/8291/8292) bez externí knihovny.
 * Konfigurace: VAPID_PUBLIC_KEY (base64url, nekomprimovaný P-256 bod, 65 B), VAPID_PRIVATE_KEY (base64url, 32 B),
 * VAPID_SUBJECT (mailto:… nebo https://…). Bez nich je push vypnutý a vše vrací { disabled: true }.
 * Klíče lze vygenerovat: node -e "const e=require('crypto').createECDH('prime256v1');e.generateKeys();console.log(e.getPublicKey('base64url'),e.getPrivateKey('base64url'))"
 */
export type PushConfig = { publicKey: string; privateKey: string; subject: string };
export type PushPayload = { title: string; body?: string; url?: string; tag?: string };
export type PushSubscriptionInput = { endpoint: string; keys?: { p256dh?: string; auth?: string } };

/** Push služby prohlížečů; jiné endpointy neukládáme (ochrana proti SSRF). */
const PUSH_HOST_SUFFIXES = ['fcm.googleapis.com', 'android.googleapis.com', 'updates.push.services.mozilla.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];

export function getPushConfig(): PushConfig | null {
  const publicKey = String(process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '').trim();
  const privateKey = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = String(process.env.VAPID_SUBJECT || '').trim();
  if (!publicKey || !privateKey || !/^(mailto:|https:\/\/)/.test(subject)) return null;
  try {
    if (Buffer.from(publicKey, 'base64url').length !== 65 || Buffer.from(privateKey, 'base64url').length !== 32) return null;
  } catch {
    return null;
  }
  return { publicKey, privateKey, subject };
}

export function isAllowedPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 1000) return false;
  try {
    const u = new URL(endpoint);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return PUSH_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
  } catch {
    return false;
  }
}

const b64u = (b: Buffer | string) => Buffer.from(b).toString('base64url');

function vapidJwt(cfg: PushConfig, endpoint: string) {
  const pub = Buffer.from(cfg.publicKey, 'base64url');
  const key = crypto.createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', d: cfg.privateKey, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) },
    format: 'jwk',
  });
  const header = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: cfg.subject }));
  const data = `${header}.${claims}`;
  const sig = crypto.sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' });
  return `${data}.${b64u(sig)}`;
}

/** Šifrování payloadu dle RFC 8291 (aes128gcm, jeden záznam). */
function encryptPayload(payload: Buffer, p256dh: string, authSecret: string) {
  const uaPublic = Buffer.from(p256dh, 'base64url');
  const auth = Buffer.from(authSecret, 'base64url');
  const ecdh = crypto.createECDH('prime256v1');
  const asPublic = ecdh.generateKeys();
  const shared = ecdh.computeSecret(uaPublic);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, auth, keyInfo, 32));
  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

type SubRow = { id: string; endpoint: string; p256dh: string | null; auth: string | null; failed_count: number | null };

async function sendOne(cfg: PushConfig, sub: SubRow, payload: PushPayload | null) {
  const headers: Record<string, string> = {
    TTL: '86400',
    Urgency: 'normal',
    Authorization: `vapid t=${vapidJwt(cfg, sub.endpoint)}, k=${cfg.publicKey}`,
  };
  let body: Buffer | undefined;
  if (payload && sub.p256dh && sub.auth) {
    body = encryptPayload(Buffer.from(JSON.stringify(payload).slice(0, 3000)), sub.p256dh, sub.auth);
    headers['Content-Encoding'] = 'aes128gcm';
    headers['Content-Type'] = 'application/octet-stream';
  }
  const res = await fetch(sub.endpoint, { method: 'POST', headers, body: body ? new Uint8Array(body) : undefined, signal: AbortSignal.timeout(8000) });
  return res.status;
}

/** Odešle push všem odběrům daných uživatelů. Neplatné odběry (404/410) smaže. */
export async function sendPushToUsers(userIds: string[], payload: PushPayload) {
  const cfg = getPushConfig();
  if (!cfg) return { disabled: true as const, sent: 0, failed: 0 };
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return { disabled: false as const, sent: 0, failed: 0 };
  const sb = getServerSupabase();
  const subs: SubRow[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const r = await sb.from('push_subscriptions').select('id, endpoint, p256dh, auth, failed_count').in('user_id', ids.slice(i, i + 200));
    if (r.error) return { disabled: false as const, sent: 0, failed: 0, error: r.error.message };
    subs.push(...((r.data || []) as SubRow[]));
  }
  let sent = 0;
  let failed = 0;
  for (const sub of subs) {
    if (!isAllowedPushEndpoint(sub.endpoint)) continue;
    let status = 0;
    try {
      status = await sendOne(cfg, sub, payload);
    } catch {
      status = 0;
    }
    if (status >= 200 && status < 300) {
      sent += 1;
      await sb.from('push_subscriptions').update({ last_success_at: new Date().toISOString(), failed_count: 0 }).eq('id', sub.id);
    } else if (status === 404 || status === 410) {
      failed += 1;
      await sb.from('push_subscriptions').delete().eq('id', sub.id);
    } else {
      failed += 1;
      const n = Number(sub.failed_count || 0) + 1;
      // Po 10 neúspěších po sobě odběr zahodíme.
      if (n >= 10) await sb.from('push_subscriptions').delete().eq('id', sub.id);
      else await sb.from('push_subscriptions').update({ failed_count: n }).eq('id', sub.id);
    }
  }
  return { disabled: false as const, sent, failed };
}
