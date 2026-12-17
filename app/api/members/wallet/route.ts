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
    const url = data?.is_member && data.is_active && data.member_card_token
      ? walletLink({ kind: 'member', id: `member_${ctx.user.id}`, title: data.full_name || 'Pupen', subtitle: 'Členská kartička', barcode: `${base}/cs/clen/overeni/${data.member_card_token}` }, base)
      : null;
    return NextResponse.json({ url, apple: !!url || (!!data?.is_member && !!data.is_active && !!data.member_card_token) ? appleWalletEnabled() : false }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'members/wallet');
  }
}
