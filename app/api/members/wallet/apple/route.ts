import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { buildPkpass } from '@/lib/apple-wallet';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Členská kartička jako Apple Wallet (.pkpass), jen aktivní člen. Bez nastavených certifikátů 404. */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const { data } = await getServerSupabase().from('profiles').select('full_name, member_card_token, is_member, is_active').eq('id', ctx.user.id).maybeSingle();
    if (!data?.is_member || !data.is_active || !data.member_card_token) return jsonError('not_found', 404);
    const pkpass = await buildPkpass({ kind: 'member', serial: `member_${ctx.user.id}`, title: data.full_name || 'Pupen', subtitle: 'Členská kartička', barcode: `${getPublicBaseUrl()}/cs/clen/overeni/${data.member_card_token}` });
    if (!pkpass) return jsonError('not_found', 404);
    return new NextResponse(new Uint8Array(pkpass), { headers: { ...NO_STORE_HEADERS, 'Content-Type': 'application/vnd.apple.pkpass', 'Content-Disposition': 'attachment; filename="pupen-clen.pkpass"' } });
  } catch (error) {
    return authErrorResponse(error, 'members/wallet/apple');
  }
}
