import crypto from 'node:crypto';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { createSignedToken, verifySignedToken } from '@/lib/signed-token';

/**
 * Data digitální členské karty + podepsaný (HMAC) ověřovací odkaz v QR kódu.
 * Ověření nevyžaduje přihlášení a neprozradí e-mail – jen jméno, stav a platnost.
 */

export type MemberCardData = {
  userId: string;
  name: string;
  memberNo: string | null;
  role: string | null;
  active: boolean;
  validUntil: string | null;
  statusLabel: { cs: string; en: string };
  verifyUrl: string;
};

function secret() {
  const explicit = String(process.env.TICKET_SIGNING_SECRET || '').trim();
  const base = explicit.length >= 16 ? explicit : String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!base) return null;
  return crypto.createHmac('sha256', base).update('pupen-member-card-v1').digest('hex');
}

export function buildMemberVerifyUrl(userId: string, lang: 'cs' | 'en' = 'cs') {
  const s = secret();
  const token = s ? createSignedToken({ t: 'member', u: userId }, s) : '';
  return `${getPublicBaseUrl()}/api/member/card/verify?lang=${lang}&token=${encodeURIComponent(token)}`;
}

export function verifyMemberToken(token: string): string | null {
  const s = secret();
  if (!s || !token) return null;
  try {
    const r = verifySignedToken(token, s);
    if (!r.ok) return null;
    const p = r.payload as { t?: string; u?: string };
    return p?.t === 'member' && typeof p.u === 'string' && /^[0-9a-f-]{36}$/i.test(p.u) ? p.u : null;
  } catch {
    return null;
  }
}

type SupabaseLike = { from: (table: string) => any };

export async function loadMemberCard(supabase: SupabaseLike, userId: string, lang: 'cs' | 'en'): Promise<MemberCardData | null> {
  const res = await supabase.from('profiles').select('id, first_name, last_name, email, is_member, member_no, member_expires_at').eq('id', userId).maybeSingle();
  if (res.error || !res.data) return null;
  const p = res.data as Record<string, any>;
  let role: string | null = null;
  try {
    const r = await supabase.from('app_user_roles').select('app_roles(name)').eq('user_id', userId).limit(1).maybeSingle();
    const rel = r.data?.app_roles as { name?: string } | Array<{ name?: string }> | undefined;
    role = (Array.isArray(rel) ? rel[0]?.name : rel?.name) || null;
  } catch {}
  const expires = p.member_expires_at ? String(p.member_expires_at) : null;
  const active = p.is_member === true && (!expires || new Date(expires).getTime() > Date.now());
  return {
    userId,
    name: `${p.first_name || ''} ${p.last_name || ''}`.trim() || String(p.email || ''),
    memberNo: p.member_no != null ? String(p.member_no) : null,
    role,
    active,
    validUntil: expires,
    statusLabel: active ? { cs: 'Aktivní člen', en: 'Active member' } : { cs: 'Neaktivní', en: 'Inactive' },
    verifyUrl: buildMemberVerifyUrl(userId, lang),
  };
}
