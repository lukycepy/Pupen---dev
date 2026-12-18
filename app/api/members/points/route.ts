import { randomBytes } from 'node:crypto';
import { rateLimit } from '@/lib/rate-limit';
import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import type { SiteModule } from '@/lib/content';
import { getModuleAccess } from '@/lib/public-content';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Hodnota hodiny v Kč; 0 nebo skrytý e-shop = vypnuto. */
async function rate(): Promise<number> {
  if ((await getModuleAccess('shop' as SiteModule)) !== 'ok') return 0;
  const { data } = await getServerSupabase().from('site_settings').select('value').eq('key', 'shop.loyalty').maybeSingle();
  return Number((data?.value as { hour_value?: number } | null)?.hour_value) || 0;
}

export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const value = await rate();
    if (!value) return NextResponse.json({ enabled: false }, { headers: NO_STORE_HEADERS });
    const db = getServerSupabase();
    const [worked, used] = await Promise.all([
      db.from('member_hours').select('hours').eq('user_id', ctx.user.id).eq('approved', true),
      db.from('loyalty_redemptions').select('hours, code, created_at').eq('user_id', ctx.user.id).order('created_at', { ascending: false }),
    ]);
    const hours = Math.max(0, Math.floor((worked.data ?? []).reduce((s, h) => s + Number(h.hours), 0) - (used.data ?? []).reduce((s, r) => s + r.hours, 0)));
    return NextResponse.json({ enabled: true, hours, value: hours * value, codes: (used.data ?? []).map((r) => r.code) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'members/points');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!rateLimit(`${req.url.split('/api/')[1]?.split('?')[0]}:${ctx.user.id}`, 60, 60_000).ok) return jsonError('rate_limited', 429);
    const value = await rate();
    if (!value) return jsonError('not_found', 404);
    const code = `BODY-${randomBytes(5).toString('hex').toUpperCase()}`;
    const { data, error } = await getServerSupabase().rpc('loyalty_redeem', { p_user: ctx.user.id, p_rate: value, p_code: code });
    if (error) throw error;
    if (!data) return jsonError('conflict', 409);
    return NextResponse.json({ code, value: data }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'members/points');
  }
}
