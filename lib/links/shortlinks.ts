import crypto from 'crypto';
import { getServerSupabase } from '@/lib/supabase-server';

/** Zkracovač odkazů pupen.org/link/[slug] – sdílená serverová logika. */

export const SHORT_LINK_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** Slugy, které by kolidovaly s podstránkami nebo byly matoucí. */
const RESERVED_SLUGS = new Set(['admin', 'api', 'link', 'links', 'login', 'odemknout']);

export type ShortLinkRow = {
  id: string;
  created_at: string;
  updated_at: string;
  slug: string;
  target_url: string;
  title: string | null;
  note: string | null;
  is_active: boolean;
  expires_at: string | null;
  password_hash: string | null;
  click_count: number;
  last_clicked_at: string | null;
  created_by: string | null;
  created_by_email: string | null;
};

export const SHORT_LINK_PUBLIC_COLUMNS =
  'id, created_at, updated_at, slug, target_url, title, note, is_active, expires_at, click_count, last_clicked_at, created_by_email';

export function normalizeSlug(input: unknown) {
  return String(input ?? '').trim().replace(/^\/+|\/+$/g, '').replace(/^link\//i, '');
}

export function validateSlug(slug: string): string | null {
  if (!slug) return 'Slug je prázdný.';
  if (!SHORT_LINK_SLUG_RE.test(slug)) return 'Slug smí obsahovat jen písmena bez diakritiky, číslice, „-“ a „_“ (max. 64 znaků).';
  if (RESERVED_SLUGS.has(slug.toLowerCase())) return 'Tento slug je rezervovaný.';
  return null;
}

/** Náhodný slug bez zaměnitelných znaků (0/O, 1/l/I). */
export function generateSlug(length = 8) {
  const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

/** Cíl: absolutní http(s) URL, nebo interní cesta začínající „/“ (ne „//“). */
export function normalizeTargetUrl(input: unknown): string | null {
  const raw = String(input ?? '').trim();
  if (!raw || raw.length > 2048) return null;
  if (raw.startsWith('/')) {
    if (raw.startsWith('//') || raw.startsWith('/\\')) return null;
    return raw;
  }
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

const SCRYPT_N = 16384;
const SCRYPT_KEYLEN = 32;

export function hashLinkPassword(password: string) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT_KEYLEN, { N: SCRYPT_N });
  return `scrypt$${SCRYPT_N}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyLinkPassword(password: string, stored: string | null | undefined) {
  if (!stored) return true;
  const parts = String(stored).split('$');
  if (parts.length !== 4 || parts[0] !== 'scrypt') return false;
  const n = Number(parts[1]);
  if (!Number.isFinite(n) || n < 1024) return false;
  try {
    const salt = Buffer.from(parts[2], 'base64');
    const expected = Buffer.from(parts[3], 'base64');
    const actual = crypto.scryptSync(String(password || ''), salt, expected.length, { N: n });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function isShortLinkExpired(row: Pick<ShortLinkRow, 'expires_at'>, now = Date.now()) {
  if (!row.expires_at) return false;
  const t = Date.parse(row.expires_at);
  return Number.isFinite(t) && t <= now;
}

const BOT_UA_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|whatsapp|telegram|discord|skype|linkedin|headless|curl\/|wget\//i;

export function isLikelyBot(userAgent: string | null | undefined) {
  const ua = String(userAgent || '');
  return !ua || BOT_UA_RE.test(ua);
}

export async function findShortLinkBySlug(slug: string): Promise<ShortLinkRow | null> {
  if (!SHORT_LINK_SLUG_RE.test(slug)) return null;
  const supabase = getServerSupabase();
  // Slug je case-insensitive (unikátní index na lower(slug)); ilike bez zástupných znaků.
  const escaped = slug.replace(/[\\%_]/g, (c) => `\\${c}`);
  const res = await supabase.from('short_links').select('*').ilike('slug', escaped).limit(1).maybeSingle<ShortLinkRow>();
  if (res.error) return null;
  return res.data || null;
}

export async function registerShortLinkClick(linkId: string, userAgent?: string | null) {
  if (isLikelyBot(userAgent)) return;
  try {
    const supabase = getServerSupabase();
    await supabase.rpc('short_link_register_click', { p_link_id: linkId });
  } catch {}
}

/** Absolutní URL cíle (interní cesta → doména webu). */
export function resolveTargetUrl(target: string, origin: string) {
  if (target.startsWith('/')) return new URL(target, origin).toString();
  return target;
}
