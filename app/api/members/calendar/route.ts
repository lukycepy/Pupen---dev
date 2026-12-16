import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { CALENDAR_CATEGORIES, todayPrague } from '@/lib/calendar';
import { AVAILABILITY_KINDS } from '@/lib/calendar-extras';
import { getModuleAccess } from '@/lib/public-content';
import type { SiteModule } from '@/lib/content';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const visible = async () => (await getModuleAccess('calendar' as SiteModule)) === 'ok';
const isMember = async (id: string) => !!(await getServerSupabase().from('profiles').select('is_member').eq('id', id).maybeSingle()).data?.is_member;

/** Vlastní dostupnost a odběr změn v kalendáři. */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!(await visible())) return NextResponse.json({ enabled: false }, { headers: NO_STORE_HEADERS });
    const db = getServerSupabase();
    const [away, sub] = await Promise.all([
      db.from('member_availability').select('id, kind, start_date, end_date').eq('user_id', ctx.user.id).gte('end_date', todayPrague()).order('start_date'),
      db.from('calendar_subscriptions').select('categories').eq('user_id', ctx.user.id).maybeSingle(),
    ]);
    return NextResponse.json({ enabled: true, member: await isMember(ctx.user.id), away: away.data ?? [], categories: sub.data?.categories ?? [] }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'members/calendar');
  }
}

const schema = z.union([
  z.object({ categories: z.array(z.enum(CALENDAR_CATEGORIES)).max(10) }),
  z.object({ kind: z.enum(AVAILABILITY_KINDS), start_date: z.string().date(), end_date: z.string().date() }),
  z.object({ remove: uuidSchema }),
]);

export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!(await visible())) return jsonError('not_found', 404);
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    const b = parsed.data;
    const db = getServerSupabase();
    let result;
    if ('categories' in b) result = await db.from('calendar_subscriptions').upsert({ user_id: ctx.user.id, categories: b.categories, updated_at: new Date().toISOString() });
    else if ('remove' in b) result = await db.from('member_availability').delete().eq('id', b.remove).eq('user_id', ctx.user.id);
    else {
      // Dostupnost sleduje vedení, zadávají ji jen členové.
      if (!(await isMember(ctx.user.id))) return jsonError('forbidden', 403);
      if (b.end_date < b.start_date) return jsonError('invalid', 400);
      const count = (await db.from('member_availability').select('id', { count: 'exact', head: true }).eq('user_id', ctx.user.id).gte('end_date', todayPrague())).count ?? 0;
      if (count >= 30) return jsonError('rate_limited', 429);
      result = await db.from('member_availability').insert({ user_id: ctx.user.id, ...b });
    }
    if (result.error) throw result.error;
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'members/calendar');
  }
}
