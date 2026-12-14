import { NextResponse } from 'next/server';
import { loadPublicSiteSettings } from '@/lib/site-settings-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Veřejná nastavení webu: název, kontaktní e-mail, informační banner a zapnuté přihlašovací metody.
 * Čte jen klíče s is_public (anon klíč, RLS). Při chybě DB vrací výchozí hodnoty.
 */
export async function GET() {
  const settings = await loadPublicSiteSettings();
  return NextResponse.json(settings, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=60' } });
}
