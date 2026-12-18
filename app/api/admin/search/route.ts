import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, requireUser } from '@/lib/auth';
import { hasModulePermission } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Hit = { key: string; label: string; tab: string };

/** Znaky, které by rozbily PostgREST filtr `or(...)`, se z hledaného textu odstraní. */
const clean = (q: string) => q.replace(/[^\p{L}\p{N}@.\s_-]/gu, ' ').trim().slice(0, 60);

/**
 * Globální hledání záznamů v administraci (Ctrl+K): uživatelé, aktuality, akce a objednávky e-shopu.
 * Každý zdroj se vrací jen s oprávněním `<modul>/view` (superadmin vše); bez oprávnění je zdroj prázdný.
 */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const q = clean(new URL(req.url).searchParams.get('q') ?? '');
    if (q.length < 2) return NextResponse.json({ hits: [] }, { headers: NO_STORE_HEADERS });
    const db = getServerSupabase();
    const can = (m: string) => hasModulePermission(ctx.profile, m, 'view');
    const like = `*${q.replace(/\s+/g, '*')}*`;
    const [users, news, events, orders] = await Promise.all([
      can('users') ? db.from('profiles').select('id, full_name, email').or(`full_name.ilike."${like}",email.ilike."${like}",username.ilike."${like}"`).limit(5) : null,
      can('news') ? db.from('articles').select('id, title_cs').ilike('title_cs', like).is('deleted_at', null).limit(5) : null,
      can('events') ? db.from('events').select('id, title_cs').ilike('title_cs', like).is('deleted_at', null).limit(5) : null,
      can('shop') ? db.from('shop_orders').select('id, number, email').or(`email.ilike."${like}"`).limit(5) : null,
    ]);
    const hits: Hit[] = [
      ...(users?.data ?? []).map((u) => ({ key: `u:${u.id}`, label: `${(u.full_name as string) || (u.email as string)} · ${u.email as string}`, tab: 'users' })),
      ...(news?.data ?? []).map((a) => ({ key: `n:${a.id}`, label: a.title_cs as string, tab: 'news' })),
      ...(events?.data ?? []).map((e) => ({ key: `e:${e.id}`, label: e.title_cs as string, tab: 'events' })),
      ...(orders?.data ?? []).map((o) => ({ key: `o:${o.id}`, label: `#${o.number as number} · ${o.email as string}`, tab: 'shop' })),
    ];
    return NextResponse.json({ hits }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/search');
  }
}
