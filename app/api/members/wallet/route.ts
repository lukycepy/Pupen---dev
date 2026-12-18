import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, requireUser } from '@/lib/auth';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';
import { appleWalletEnabled } from '@/lib/apple-wallet';
import { walletLink } from '@/lib/wallet';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Odkaz pro uložení vlastní členské kartičky do Google Wallet (MEM-009). */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const { data } = await getServerSupabase().from('profiles').select('full_name, member_card_token, is_member, is_active').eq('id', ctx.user.id).maybeSingle();
    const base = getPublicBaseUrl();
    // Přehled přímo na kartě: počet platných vstupenek a nejbližší akce (karta se ale znovu nevystavuje samo, viz NEW-027).
    let info: string | undefined;
    const { data: regs } = await getServerSupabase().from('event_registrations').select('event:events(title_cs, starts_at)').eq('user_id', ctx.user.id).eq('status', 'confirmed').is('checked_in_at', null).limit(50);
    const upcoming = ((regs ?? []) as unknown as { event: { title_cs: string; starts_at: string } | null }[]).map((r) => r.event).filter((e): e is { title_cs: string; starts_at: string } => !!e && Date.parse(e.starts_at) > Date.now()).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    if (upcoming.length) info = `Platné vstupenky: ${upcoming.length} · nejbližší: ${upcoming[0].title_cs}`;
    const url = data?.is_member && data.is_active && data.member_card_token
      ? walletLink({ kind: 'member', id: `member_${ctx.user.id}`, title: data.full_name || 'Pupen', subtitle: 'Členská kartička', barcode: `${base}/cs/clen/overeni/${data.member_card_token}`, info }, base)
      : null;
    return NextResponse.json({ url, apple: !!url || (!!data?.is_member && !!data.is_active && !!data.member_card_token) ? appleWalletEnabled() : false }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'members/wallet');
  }
}
