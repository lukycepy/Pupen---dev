import { NextResponse } from 'next/server';
import { adminToolsOn } from '@/lib/admin-tools-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { CONTENT_MODULES, EXTRA_SITE_MODULES, type SiteModule } from '@/lib/content';
import { MEMBER_MODULES } from '@/lib/members';
import { getReadableModules, getReaderSupabase } from '@/lib/public-content';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Moduly Modulu 2 a 4 a další moduly s veřejnou stránkou (Kalendář), které aktuální návštěvník smí vidět (pro Navbar a Footer). Skryté moduly se nevrací.
 * Odpověď závisí na session (cookie `pupen-at`), proto je soukromá a bez cache.
 */
export async function GET() {
  const supabase = await getReaderSupabase();
  const modules = [...(await getReadableModules<SiteModule>([...CONTENT_MODULES, ...MEMBER_MODULES, ...EXTRA_SITE_MODULES], supabase))];
  // Vlastní odkazy v menu (ADM-027), jen se zapnutými Nástroji správy.
  const links = (await adminToolsOn()) ? ((await getServerSupabase().from('nav_links').select('label_cs, label_en, href').eq('active', true).order('position').limit(12)).data ?? []) : [];
  return NextResponse.json({ modules, links }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } });
}
