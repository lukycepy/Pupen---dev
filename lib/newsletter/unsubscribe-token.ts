import crypto from 'node:crypto';
import { getPublicBaseUrl } from '@/lib/public-base-url';

/**
 * Podepsaný odhlašovací token (HMAC-SHA256 z normalizovaného e-mailu, zkrácený na 128 bitů → 22 znaků base64url).
 *
 * Odkaz `…/unsubscribe?email=<e-mail>&t=<token>` je v hlavičce List-Unsubscribe i v patičce newsletteru.
 * Stránka /unsubscribe i API /api/newsletter/unsubscribe token ověřují:
 * - `valid`   – token sedí k e-mailu,
 * - `missing` – odkaz bez tokenu (e-maily odeslané před zavedením podpisu) → povoleno kvůli zpětné kompatibilitě,
 *               dokud není nastaveno `UNSUBSCRIBE_REQUIRE_TOKEN=1`,
 * - `invalid` – token je přítomen, ale nesedí (přepsaný e-mail, padělek) → odmítnuto.
 *
 * Tajný klíč: `UNSUBSCRIBE_SIGNING_SECRET` (doporučeno, ≥ 32 znaků). Bez něj se odvodí z
 * `SUPABASE_SERVICE_ROLE_KEY`. Změna klíče zneplatní tokeny v již odeslaných e-mailech.
 */

const TOKEN_LENGTH = 22;

export type UnsubscribeTokenStatus = 'valid' | 'missing' | 'invalid';

export function getUnsubscribeSigningSecretSource(): 'env' | 'derived' | 'none' {
  if (String(process.env.UNSUBSCRIBE_SIGNING_SECRET || '').trim().length >= 16) return 'env';
  if (String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()) return 'derived';
  return 'none';
}

function getSecret(): string | null {
  const explicit = String(process.env.UNSUBSCRIBE_SIGNING_SECRET || '').trim();
  if (explicit.length >= 16) return explicit;
  const base = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!base) return null;
  return crypto.createHmac('sha256', base).update('pupen-unsubscribe-signing-v1').digest('hex');
}

function normalizeEmail(email: unknown) {
  return String(email || '').trim().toLowerCase();
}

function computeToken(email: string, secret: string) {
  return crypto
    .createHmac('sha256', secret)
    .update(`pupen-unsubscribe:v1:${email}`)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
    .slice(0, TOKEN_LENGTH);
}

/** Token pro e-mail; bez tajného klíče `null` (odkaz pak zůstane bez tokenu, nic se nerozbije). */
export function signUnsubscribeEmail(email: unknown): string | null {
  const e = normalizeEmail(email);
  const secret = getSecret();
  if (!e || !secret) return null;
  return computeToken(e, secret);
}

export function verifyUnsubscribeToken(email: unknown, token: unknown): UnsubscribeTokenStatus {
  const t = String(token || '').trim();
  if (!t) return 'missing';
  const e = normalizeEmail(email);
  const secret = getSecret();
  if (!e || !secret) return 'invalid';
  const expected = Buffer.from(computeToken(e, secret));
  const given = Buffer.from(t);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given) ? 'valid' : 'invalid';
}

/** Odkazy bez tokenu (staré e-maily) jsou povoleny, dokud není `UNSUBSCRIBE_REQUIRE_TOKEN=1`. */
export function isUnsubscribeTokenRequired() {
  const v = String(process.env.UNSUBSCRIBE_REQUIRE_TOKEN || '').trim().toLowerCase();
  return v === '1' || v === 'true';
}

export function isUnsubscribeTokenAccepted(status: UnsubscribeTokenStatus) {
  if (status === 'valid') return true;
  if (status === 'missing') return !isUnsubscribeTokenRequired();
  return false;
}

/**
 * Odhlašovací URL s podpisem: `{base}/unsubscribe?email=…&t=…[&n=…&v=…]`.
 * GET = potvrzovací stránka v prohlížeči, POST = one-click (RFC 8058) přes poštovního klienta.
 */
export function buildUnsubscribeUrl(
  email: string,
  extra?: { campaignId?: string | null; variant?: string | null; baseUrl?: string | null },
) {
  const e = normalizeEmail(email);
  const qs = new URLSearchParams({ email: e });
  const t = signUnsubscribeEmail(e);
  if (t) qs.set('t', t);
  if (extra?.campaignId) qs.set('n', extra.campaignId);
  if (extra?.variant) qs.set('v', extra.variant);
  const base = String(extra?.baseUrl || '').trim().replace(/\/+$/, '') || getPublicBaseUrl();
  return `${base}/unsubscribe?${qs.toString()}`;
}
