import { NextResponse } from 'next/server';
import { requireMember } from '@/lib/server-auth';
import { getServerSupabase } from '@/lib/supabase-server';
import { walletErrorResponse } from '@/lib/tickets/wallet/http';
import { loadMemberCard } from '@/lib/wallet/member-card';
import { memberWalletResponse, parseProvider, providerUnavailable } from '@/lib/wallet/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/member/card/wallet?provider=apple|google[&format=json] – digitální členská karta přihlášeného člena. */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const provider = parseProvider(url);
    if (!provider) return NextResponse.json({ ok: false, error: 'BAD_PROVIDER' }, { status: 400 });
    const { user } = await requireMember(req);
    const unavailable = await providerUnavailable(provider, { member: true });
    if (unavailable) return unavailable;
    const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'cs';
    const card = await loadMemberCard(getServerSupabase(), user.id, lang);
    if (!card) return NextResponse.json({ ok: false, error: 'NOT_FOUND' }, { status: 404 });
    return await memberWalletResponse(provider, card, lang, url);
  } catch (error) {
    const m = error instanceof Error ? error.message : '';
    if (m === 'Unauthorized' || m === 'Forbidden') return NextResponse.json({ ok: false, error: m }, { status: m === 'Unauthorized' ? 401 : 403 });
    return walletErrorResponse(error);
  }
}
