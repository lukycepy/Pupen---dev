import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, requireUser } from '@/lib/auth';
import type { SiteModule } from '@/lib/content';
import { getModuleAccess } from '@/lib/public-content';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** „Mohlo by tě zajímat“ (AI-030): nadcházející veřejné akce stejného typu, na které už jsi chodil/a. */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const none = NextResponse.json({ events: [] }, { headers: NO_STORE_HEADERS });
    if ((await getModuleAccess('ai' as SiteModule)) !== 'ok' || (await getModuleAccess('events')) !== 'ok') return none;
    const db = getServerSupabase();
    const mine = (await db.from('event_registrations').select('event_id, event:events(event_type)').eq('user_id', ctx.user.id).eq('status', 'confirmed').limit(200)).data ?? [];
    const types = [...new Set(mine.map((r) => (r.event as unknown as { event_type: string } | null)?.event_type).filter((t): t is string => !!t))];
    if (!types.length) return none;
    const { data } = await db.from('events').select('id, slug, title_cs, title_en, starts_at').in('event_type', types).eq('visibility', 'public').eq('status', 'published').is('deleted_at', null).gt('starts_at', new Date().toISOString()).order('starts_at').limit(10);
    const registered = new Set(mine.map((r) => r.event_id));
    return NextResponse.json({ events: (data ?? []).filter((e) => !registered.has(e.id)).slice(0, 3) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'ai/recommend');
  }
}
