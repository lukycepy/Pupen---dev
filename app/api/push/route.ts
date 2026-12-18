import { NextResponse } from 'next/server';
import { rateLimit } from '@/lib/rate-limit';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import type { SiteModule } from '@/lib/content';
import { getModuleAccess } from '@/lib/public-content';
import { isPushEndpoint, pushConfigured } from '@/lib/push';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Veřejný klíč pro odběr a poslední zpráva pro service worker (zpráva nesmí obsahovat osobní údaje). */
export async function GET() {
  try {
    if ((await getModuleAccess('analytics' as SiteModule)) === 'hidden') return jsonError('not_found', 404);
    const { data } = await getServerSupabase().from('push_messages').select('title, body, url').gte('created_at', new Date(Date.now() - 86_400_000).toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle();
    return NextResponse.json({ key: pushConfigured() ? process.env.VAPID_PUBLIC_KEY : null, latest: data }, { headers: NO_STORE_HEADERS });
  } catch {
    return jsonError('server_error', 500);
  }
}

const Body = z.object({ endpoint: z.string().max(700), active: z.boolean() }).strict();

export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!rateLimit(`${req.url.split('/api/')[1]?.split('?')[0]}:${ctx.user.id}`, 60, 60_000).ok) return jsonError('rate_limited', 429);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success || !isPushEndpoint(parsed.data.endpoint)) return jsonError('invalid_input', 400);
    const db = getServerSupabase();
    const { error } = parsed.data.active
      ? await db.from('push_subscriptions').upsert({ endpoint: parsed.data.endpoint, user_id: ctx.user.id })
      : await db.from('push_subscriptions').delete().match({ endpoint: parsed.data.endpoint, user_id: ctx.user.id });
    if (error) throw error;
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'push');
  }
}
