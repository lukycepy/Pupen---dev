import { createClient } from '@supabase/supabase-js';
import type { AuthenticatorTransportFuture, WebAuthnCredential } from '@simplewebauthn/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { getPublicBaseUrl, getPublicHost } from '@/lib/public-base-url';

/**
 * Serverové pomocníky pro Passkeys (WebAuthn) – Vlna 1, Blok C.
 *
 * - RP ID se odvozuje z hlavičky Origin (jen povolené hosty), případně z env `WEBAUTHN_RP_ID`.
 * - Výzvy (challenges) leží v `public.webauthn_challenges` (jen service role), jsou jednorázové a platí 5 min.
 * - Session po přihlášení Passkey vzniká přes GoTrue admin `generateLink(magiclink)` + `verifyOtp(token_hash)`,
 *   takže je to standardní Supabase session (access + refresh token) kompatibilní s lokální GoTrue.
 */

export const WEBAUTHN_RP_NAME = 'Pupen';
const CHALLENGE_TTL_MS = 5 * 60_000;

type Supabase = ReturnType<typeof getServerSupabase>;

export class WebAuthnError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function splitEnv(v: string | undefined) {
  return String(v || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function getAllowedRpIds() {
  const fromEnv = splitEnv(process.env.WEBAUTHN_ALLOWED_RP_IDS);
  if (fromEnv.length) return fromEnv;
  const out = new Set(['pupen.org', 'sandbox.pupen.org', getPublicHost().toLowerCase()]);
  if (process.env.NODE_ENV !== 'production') out.add('localhost');
  return Array.from(out);
}

/** Povolené originy pro daný RP ID (ověřuje je simplewebauthn proti clientDataJSON). */
export function getExpectedOrigins(rpID: string) {
  const extra = splitEnv(process.env.WEBAUTHN_ORIGINS);
  if (rpID === 'localhost') {
    const port = process.env.PORT || '3000';
    return Array.from(new Set([`http://localhost:${port}`, 'http://localhost:3000', ...extra]));
  }
  return Array.from(new Set([`https://${rpID}`, ...extra]));
}

/** RP ID pro aktuální požadavek: env > Origin hlavička (jen povolené) > veřejná URL webu. */
export function resolveRpId(req: Request) {
  const forced = String(process.env.WEBAUTHN_RP_ID || '').trim().toLowerCase();
  if (forced) return forced;

  const allowed = getAllowedRpIds();
  const originHeader = req.headers.get('origin') || '';
  if (originHeader) {
    try {
      const u = new URL(originHeader);
      const host = u.hostname.toLowerCase();
      const secure = u.protocol === 'https:' || host === 'localhost';
      if (secure && allowed.includes(host)) return host;
    } catch {}
    throw new WebAuthnError('Origin not allowed for passkeys', 400);
  }

  try {
    return new URL(getPublicBaseUrl()).hostname.toLowerCase();
  } catch {
    return 'pupen.org';
  }
}

export function toBase64Url(bytes: Uint8Array) {
  return Buffer.from(bytes).toString('base64url');
}

export function fromBase64Url(s: string) {
  return new Uint8Array(Buffer.from(String(s || ''), 'base64url'));
}

export async function storeChallenge(
  supabase: Supabase,
  input: { challenge: string; type: 'registration' | 'authentication'; rpID: string; userId?: string | null; email?: string | null },
) {
  // Úklid starých výzev (best-effort).
  void supabase.rpc('webauthn_cleanup_challenges').then(
    () => undefined,
    () => undefined,
  );
  const res = await supabase
    .from('webauthn_challenges')
    .insert([
      {
        challenge: input.challenge,
        type: input.type,
        rp_id: input.rpID,
        user_id: input.userId || null,
        email: input.email || null,
        expires_at: new Date(Date.now() + CHALLENGE_TTL_MS).toISOString(),
      },
    ])
    .select('id')
    .single();
  if (res.error) throw res.error;
  return String(res.data.id);
}

type ChallengeRow = { id: string; challenge: string; type: string; rp_id: string | null; user_id: string | null; expires_at: string };

/** Jednorázově spotřebuje výzvu (DELETE … RETURNING), takže ji nelze použít dvakrát. */
export async function consumeChallenge(
  supabase: Supabase,
  input: { id: unknown; type: 'registration' | 'authentication'; userId?: string | null },
) {
  const id = String(input.id || '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new WebAuthnError('Invalid challenge', 400);
  const res = await supabase.from('webauthn_challenges').delete().eq('id', id).eq('type', input.type).select('id, challenge, type, rp_id, user_id, expires_at');
  if (res.error) throw res.error;
  const row = (res.data || [])[0] as ChallengeRow | undefined;
  if (!row) throw new WebAuthnError('Challenge not found or already used', 400);
  if (Date.parse(row.expires_at) <= Date.now()) throw new WebAuthnError('Challenge expired', 400);
  if (input.userId !== undefined && String(row.user_id || '') !== String(input.userId || '')) throw new WebAuthnError('Challenge mismatch', 400);
  if (!row.rp_id) throw new WebAuthnError('Challenge without RP ID', 400);
  return { challenge: row.challenge, rpID: row.rp_id };
}

export type PasskeyRow = {
  id: string;
  user_id: string;
  credential_id: string;
  public_key: string;
  counter: number | string;
  transports: string[] | null;
  device_name: string | null;
  device_type: string | null;
  backed_up: boolean | null;
  rp_id: string | null;
  created_at: string;
  last_used_at: string | null;
};

export const PASSKEY_PUBLIC_COLUMNS = 'id, device_name, device_type, backed_up, transports, rp_id, created_at, last_used_at';

export function rowToCredential(row: PasskeyRow): WebAuthnCredential {
  return {
    id: row.credential_id,
    publicKey: fromBase64Url(row.public_key),
    counter: Number(row.counter || 0),
    transports: (row.transports || []) as AuthenticatorTransportFuture[],
  };
}

/** Odhad názvu zařízení z User-Agentu (uživatel jej může přepsat). */
export function guessDeviceName(req: Request) {
  const ua = String(req.headers.get('user-agent') || '');
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return [browser, os].filter(Boolean).join(' · ') || 'Passkey';
}

/**
 * Vytvoří plnohodnotnou Supabase session pro uživatele (po úspěšném ověření Passkey).
 * GoTrue: admin generateLink(magiclink) → hashed_token → verifyOtp(token_hash). Žádný e-mail se neodesílá.
 */
export async function createSessionForUser(email: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!url || !anonKey) throw new Error('Missing Supabase env');

  const admin = getServerSupabase();
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error) throw link.error;
  const tokenHash = link.data?.properties?.hashed_token;
  if (!tokenHash) throw new Error('Session link generation failed');

  const anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const verified = await anon.auth.verifyOtp({ type: 'magiclink', token_hash: tokenHash });
  if (verified.error) throw verified.error;
  const session = verified.data?.session;
  if (!session?.access_token || !session.refresh_token) throw new Error('Session creation failed');
  return session;
}
