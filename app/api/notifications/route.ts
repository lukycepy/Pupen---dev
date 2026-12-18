import { NextResponse } from 'next/server';
import { rateLimit } from '@/lib/rate-limit';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { adminToolsOn } from '@/lib/admin-tools-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Notifikační centrum (ADM-002): jen vlastní upozornění a předvolby. */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!(await adminToolsOn())) return NextResponse.json({ enabled: false }, { headers: NO_STORE_HEADERS });
    const db = getServerSupabase();
    const [items, prefs] = await Promise.all([
      db.from('notifications').select('id, title, url, read_at, created_at').eq('user_id', ctx.user.id).order('created_at', { ascending: false }).limit(30),
      db.from('notification_prefs').select('email, quiet_from, quiet_to').eq('user_id', ctx.user.id).maybeSingle(),
    ]);
    if (items.error) throw items.error;
    return NextResponse.json({ enabled: true, items: items.data, prefs: prefs.data ?? { email: false, quiet_from: 22, quiet_to: 7 } }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'notifications');
  }
}

const hour = z.number().int().min(0).max(23);
const schema = z.union([z.object({ read: z.union([uuidSchema, z.literal('all')]) }), z.object({ email: z.boolean(), quiet_from: hour, quiet_to: hour })]);

export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!rateLimit(`${req.url.split('/api/')[1]?.split('?')[0]}:${ctx.user.id}`, 60, 60_000).ok) return jsonError('rate_limited', 429);
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    const db = getServerSupabase();
    if ('read' in parsed.data) {
      let q = db.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', ctx.user.id).is('read_at', null);
      if (parsed.data.read !== 'all') q = q.eq('id', parsed.data.read);
      const { error } = await q;
      if (error) throw error;
    } else {
      const { error } = await db.from('notification_prefs').upsert({ user_id: ctx.user.id, ...parsed.data });
      if (error) throw error;
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'notifications');
  }
}
