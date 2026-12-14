import { NextResponse } from 'next/server';
import { CONTENT_MODULES } from '@/lib/content';
import { getReadableModules, getReaderSupabase } from '@/lib/public-content';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Moduly Modulu 2, které aktuální návštěvník smí vidět (pro Navbar a Footer). Skryté moduly se nevrací.
 * Odpověď závisí na session (cookie `pupen-at`), proto je soukromá a bez cache.
 */
export async function GET() {
  const supabase = await getReaderSupabase();
  const modules = [...(await getReadableModules(CONTENT_MODULES, supabase))];
  return NextResponse.json({ modules }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } });
}
