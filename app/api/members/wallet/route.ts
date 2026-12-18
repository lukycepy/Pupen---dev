import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, requireUser } from '@/lib/auth';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';
import { appleWalletEnabled } from '@/lib/apple-wallet';
import { loadMemberCard } from '@/lib/member-card';
import { walletLink } from '@/lib/wallet';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Odkaz pro uložení vlastní členské kartičky do Google Wallet (MEM-009). */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const card = await loadMemberCard(ctx.user.id);
    const base = getPublicBaseUrl();
    // Přehled přímo na kartě: funkce a počet platných vstupenek (po změně příspěvku nebo funkce se karta přepíše cronem wallet).
    let ticketInfo = '';
    const { data: regs } = await getServerSupabase().from('event_registrations').select('event:events(title_cs, starts_at)').eq('user_id', ctx.user.id).eq('status', 'confirmed').is('checked_in_at', null).limit(50);
    const upcoming = ((regs ?? []) as unknown as { event: { title_cs: string; starts_at: string } | null }[]).map((r) => r.event).filter((e): e is { title_cs: string; starts_at: string } => !!e && Date.parse(e.starts_at) > Date.now()).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    if (upcoming.length) ticketInfo = ` · Vstupenky: ${upcoming.length}, nejbližší ${upcoming[0].title_cs}`;
    const url = card ? walletLink({ kind: 'member', id: card.serial, title: card.name, subtitle: card.status, barcode: card.barcode, info: `${card.position}${ticketInfo}` }, base) : null;
    return NextResponse.json({ url, apple: card ? appleWalletEnabled() : false }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'members/wallet');
  }
}
