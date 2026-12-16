import { NextResponse } from 'next/server';
import { getPublicBaseUrl } from '@/lib/public-base-url';
import { getServerSupabase } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

/** Krátké odkazy a dynamické QR (ADM-018, ADM-038): cíl jde kdykoli změnit v administraci. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (/^[a-z0-9-]{2,60}$/.test(slug)) {
    const res = await Promise.resolve(getServerSupabase().rpc('redirect_hit', { p_slug: slug })).catch(() => null);
    const target = res?.data as string | null | undefined;
    if (target) return NextResponse.redirect(new URL(target, getPublicBaseUrl()), { status: 302, headers: { 'Cache-Control': 'no-store' } });
  }
  return new NextResponse('404', { status: 404 });
}
