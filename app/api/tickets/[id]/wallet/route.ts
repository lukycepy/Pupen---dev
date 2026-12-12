import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { getBearerToken } from '@/lib/server-auth';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { isTicketWalletEligible, loadTicketBundle } from '@/lib/tickets/ticket-lookup';
import { normalizeTicketToken } from '@/lib/tickets/token';
import { cleanManageToken, hashManageToken } from '@/lib/events/ticketing';
import { walletErrorResponse } from '@/lib/tickets/wallet/http';
import { parseProvider, providerUnavailable, ticketWalletResponse } from '@/lib/wallet/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/tickets/[id]/wallet?provider=apple|google[&token=…][&lang=cs][&format=json]
 * Vlastnictví: přihlášený uživatel (Bearer, e-mail registrace) nebo platný token z e-mailu
 * (management token nebo QR token této vstupenky). Apple → `.pkpass`, Google → 302 na Save URL.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const url = new URL(req.url);
    const provider = parseProvider(url);
    if (!provider) return NextResponse.json({ ok: false, error: 'BAD_PROVIDER' }, { status: 400 });
    const rl = await rateLimit({ bucket: 'wallet_ticket', key: getClientIp(req) || 'unknown', windowMs: 60_000, max: 30 });
    if (!rl.ok) return NextResponse.json({ ok: false, error: 'RATE_LIMIT' }, { status: 429 });

    const { id } = await ctx.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: false, error: 'TICKET_NOT_FOUND' }, { status: 404 });
    const supabase = getServerSupabase();
    const r = await supabase.from('rsvp').select('id, email, qr_token, qr_code, manage_token_hash').eq('id', id).maybeSingle();
    if (r.error || !r.data) return NextResponse.json({ ok: false, error: 'TICKET_NOT_FOUND' }, { status: 404 });

    let owner = false;
    const bearer = getBearerToken(req);
    if (bearer) {
      const u = await supabase.auth.getUser(bearer);
      const email = u.data.user?.email?.toLowerCase();
      owner = !!email && email === String(r.data.email || '').toLowerCase();
    }
    const rawToken = url.searchParams.get('token') || '';
    if (!owner && rawToken) {
      const manage = cleanManageToken(rawToken);
      const qr = normalizeTicketToken(rawToken);
      owner = (!!r.data.manage_token_hash && manage.length >= 20 && hashManageToken(manage) === r.data.manage_token_hash) || (!!qr && (qr === r.data.qr_token || qr === r.data.qr_code));
    }
    if (!owner) return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 });
    const unavailable = await providerUnavailable(provider, { email: r.data.email });
    if (unavailable) return unavailable;

    const bundle = await loadTicketBundle(supabase, r.data.qr_token || r.data.qr_code);
    if (!bundle) return NextResponse.json({ ok: false, error: 'TICKET_NOT_FOUND' }, { status: 404 });
    if (!isTicketWalletEligible(bundle.rsvp.status)) return NextResponse.json({ ok: false, error: 'TICKET_NOT_ACTIVE' }, { status: 409 });
    return await ticketWalletResponse(provider, bundle, url.searchParams.get('lang') === 'en' ? 'en' : 'cs', url);
  } catch (error) {
    return walletErrorResponse(error);
  }
}
