import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabase-server';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { loadTicketBundle, isTicketWalletEligible, type TicketBundle } from '../ticket-lookup';
import { getModuleVisibility } from '@/lib/site/modules-server';

export type WalletRequestContext = { bundle: TicketBundle; lang: 'cs' | 'en'; url: URL };

/** Společný začátek wallet endpointů: rate-limit, token → vstupenka, kontrola stavu. */
export async function resolveWalletRequest(req: Request, bucket: string): Promise<WalletRequestContext | NextResponse> {
  if ((await getModuleVisibility('wallet').catch(() => 'hidden')) === 'hidden') {
    return NextResponse.json({ ok: false, error: 'NOT_FOUND' }, { status: 404 });
  }
  const url = new URL(req.url);
  const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'cs';
  const ip = getClientIp(req) || 'unknown';
  const rl = await rateLimit({ bucket, key: ip, windowMs: 60_000, max: 30 });
  if (!rl.ok) {
    return NextResponse.json(
      { ok: false, error: 'RATE_LIMIT' },
      { status: 429, headers: { 'Retry-After': String(Math.ceil(rl.retryAfterMs / 1000)) } },
    );
  }
  const bundle = await loadTicketBundle(getServerSupabase(), url.searchParams.get('token'));
  if (!bundle) return NextResponse.json({ ok: false, error: 'TICKET_NOT_FOUND' }, { status: 404 });
  if (!isTicketWalletEligible(bundle.rsvp.status)) {
    return NextResponse.json({ ok: false, error: 'TICKET_NOT_ACTIVE', status: bundle.rsvp.status }, { status: 409 });
  }
  return { bundle, lang, url };
}

export function walletErrorResponse(error: unknown) {
  const e = error as { message?: string; provider?: string };
  if (e?.message === 'WALLET_NOT_CONFIGURED') {
    // Čistá stavová odpověď bez názvů souborů/hodnot – detail vidí jen admin v Pupen Control.
    return NextResponse.json({ ok: false, error: 'WALLET_NOT_CONFIGURED', provider: e.provider || null }, { status: 503 });
  }
  console.error('[wallet]', e?.message || error);
  return NextResponse.json({ ok: false, error: 'WALLET_ERROR' }, { status: 500 });
}
