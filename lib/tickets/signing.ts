import crypto from 'node:crypto';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { parseTicketCode } from './token';

/**
 * Kryptografický podpis QR kódu vstupenky (HMAC-SHA256, zkrácený na 96 bitů → 16 znaků base64url).
 *
 * QR obsahuje `…/admin/tickets/validate?token=<token>.<podpis>`. Čtečka u vstupu ověří podpis ještě před
 * dotazem do DB: padělaný, přepsaný nebo poškozený kód se okamžitě odmítne a zapíše jako podezřelý pokus.
 * Starší vstupenky bez podpisu zůstávají platné (`signature: 'missing'`) – ověří se jen proti DB.
 *
 * Tajný klíč: `TICKET_SIGNING_SECRET` (doporučeno, ≥ 32 znaků). Bez něj se odvodí z
 * `SUPABASE_SERVICE_ROLE_KEY` (stabilní mezi restarty; změna klíče zneplatní podpisy, ne vstupenky).
 */

const SIGNATURE_LENGTH = 16;

export type TicketSignatureStatus = 'valid' | 'missing' | 'invalid';

export function getTicketSigningSecretSource(): 'env' | 'derived' | 'none' {
  if (String(process.env.TICKET_SIGNING_SECRET || '').trim().length >= 16) return 'env';
  if (String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()) return 'derived';
  return 'none';
}

function getSecret(): string | null {
  const explicit = String(process.env.TICKET_SIGNING_SECRET || '').trim();
  if (explicit.length >= 16) return explicit;
  const base = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!base) return null;
  return crypto.createHmac('sha256', base).update('pupen-ticket-signing-v1').digest('hex');
}

function computeSignature(token: string, secret: string) {
  return crypto
    .createHmac('sha256', secret)
    .update(`pupen-ticket:v1:${token}`)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
    .slice(0, SIGNATURE_LENGTH);
}

/** `<token>.<podpis>`; bez tajného klíče vrátí holý token (nic se nerozbije). */
export function signTicketToken(token: string) {
  const clean = parseTicketCode(token).token;
  if (!clean) return '';
  const secret = getSecret();
  return secret ? `${clean}.${computeSignature(clean, secret)}` : clean;
}

/** Ověří kód z QR / ručního zadání. */
export function verifyTicketCode(raw: unknown): { token: string; signature: TicketSignatureStatus } {
  const { token, signature } = parseTicketCode(raw);
  if (!token) return { token: '', signature: 'invalid' };
  if (!signature) return { token, signature: 'missing' };
  const secret = getSecret();
  if (!secret) return { token, signature: 'missing' };
  const expected = computeSignature(token, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  return { token, signature: ok ? 'valid' : 'invalid' };
}

/** URL validační stránky pořadatele s podepsaným tokenem (obsah QR kódu). */
export function buildSignedTicketValidateUrl(token: string, lang: 'cs' | 'en' = 'cs') {
  return `${getPublicBaseUrl()}/${lang}/admin/tickets/validate?token=${encodeURIComponent(signTicketToken(token))}`;
}
