import { NextResponse } from 'next/server';
import { buildApplePkpass, buildMemberCardPkpass } from './apple';
import { buildGoogleMemberCardSaveUrl, buildGoogleWalletSaveUrl } from './google';
import { getWalletAvailability, type WalletViewer } from './availability';
import type { TicketBundle } from '@/lib/tickets/ticket-lookup';
import type { MemberCardData } from './member-card';

export type WalletProvider = 'apple' | 'google';

export function parseProvider(url: URL): WalletProvider | null {
  const p = url.searchParams.get('provider');
  return p === 'apple' || p === 'google' ? p : null;
}

/** Vrátí 404, pokud je modul pro žadatele skrytý, 503 pokud poskytovatel není nakonfigurovaný (tlačítka se pak ani nezobrazí). */
export async function providerUnavailable(provider: WalletProvider, viewer: WalletViewer) {
  const a = await getWalletAvailability(viewer);
  if (!a.moduleEnabled) return NextResponse.json({ ok: false, error: 'NOT_FOUND' }, { status: 404 });
  if (!a[provider]) return NextResponse.json({ ok: false, error: 'WALLET_NOT_CONFIGURED', provider }, { status: 503 });
  return null;
}

function pkpassResponse(buf: Buffer, filename: string) {
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.apple.pkpass',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}

function googleResponse(url: string, req: URL) {
  if (req.searchParams.get('format') === 'json') return NextResponse.json({ ok: true, url }, { headers: { 'Cache-Control': 'no-store' } });
  return NextResponse.redirect(url, 302);
}

export async function ticketWalletResponse(provider: WalletProvider, bundle: TicketBundle, lang: 'cs' | 'en', url: URL) {
  if (provider === 'apple') return pkpassResponse(await buildApplePkpass(bundle, lang), 'pupen-ticket.pkpass');
  return googleResponse(buildGoogleWalletSaveUrl(bundle, lang), url);
}

export async function memberWalletResponse(provider: WalletProvider, card: MemberCardData, lang: 'cs' | 'en', url: URL) {
  if (provider === 'apple') return pkpassResponse(await buildMemberCardPkpass(card, lang), 'pupen-clenska-karta.pkpass');
  return googleResponse(buildGoogleMemberCardSaveUrl(card, lang), url);
}
