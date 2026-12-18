import { createHmac, timingSafeEqual } from 'node:crypto';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';

export const MEMBER_POSITION_DEFAULT = 'Řadový člen';

export type MemberCard = { userId: string; serial: string; name: string; position: string; status: string; barcode: string };

export const memberSerial = (userId: string) => `member_${userId}`;

/** Text stavu na kartičce podle posledního vypsaného příspěvku (dnes = datum v Europe/Prague, ISO). */
export function feeStatusLabel(fee: { status: string; due_on: string | null } | null, today: string): string {
  if (!fee || fee.status === 'paid' || fee.status === 'exempt') return fee ? 'AKTIVNÍ – ZAPLACENO' : 'AKTIVNÍ';
  return fee.due_on && fee.due_on >= today ? `EXPIRUJE ${fee.due_on.split('-').reverse().join('. ')}` : 'NEZAPLACENO';
}

/** Údaje členské kartičky; null pro neaktivního nebo neověřeného člena. Společné pro Google i Apple Wallet. */
export async function loadMemberCard(userId: string): Promise<MemberCard | null> {
  const db = getServerSupabase();
  const { data: p, error } = await db.from('profiles').select('full_name, member_position, member_card_token, is_member, is_active').eq('id', userId).maybeSingle();
  if (error) throw error;
  if (!p?.is_member || !p.is_active || !p.member_card_token) return null;
  const { data: fee } = await db.from('member_fees').select('status, due_on').eq('user_id', userId).order('period', { ascending: false }).limit(1).maybeSingle();
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(new Date());
  return {
    userId,
    serial: memberSerial(userId),
    name: (p.full_name as string) || 'Pupen',
    position: ((p.member_position as string) || '').trim() || MEMBER_POSITION_DEFAULT,
    status: feeStatusLabel(fee as { status: string; due_on: string | null } | null, today),
    barcode: `${getPublicBaseUrl()}/cs/clen/overeni/${p.member_card_token}`,
  };
}

/** Token, kterým se zařízení Apple prokazuje u webové služby pasu (HMAC sériového čísla). */
export function appleAuthToken(serial: string): string {
  const secret = process.env.WALLET_AUTH_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return createHmac('sha256', secret).update(`apple-pass:${serial}`).digest('hex').slice(0, 40);
}

/** Hlavička `Authorization: ApplePass <token>` od zařízení Apple; porovnání v konstantním čase. */
export function applePassAuthorized(req: Request, serial: string): boolean {
  const given = Buffer.from((req.headers.get('authorization') ?? '').replace(/^ApplePass\s+/i, '').trim());
  const expected = Buffer.from(appleAuthToken(serial));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Id uživatele ze sériového čísla `member_<uuid>`, jinak null. */
export function userIdFromSerial(serial: string): string | null {
  return /^member_[0-9a-f-]{36}$/i.test(serial) ? serial.slice(7) : null;
}
