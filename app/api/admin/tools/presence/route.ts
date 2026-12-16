import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { adminToolsOn } from '@/lib/admin-tools-server';
import { isStaff } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Kdo má právě otevřenou stejnou záložku (ADM-042). */
export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!isStaff(ctx.profile)) return jsonError('forbidden', 403);
    const parsed = z.object({ page: z.string().regex(/^[a-z]{2,40}$/) }).safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    if (!(await adminToolsOn())) return NextResponse.json({ others: [] }, { headers: NO_STORE_HEADERS });
    const db = getServerSupabase();
    await db.from('admin_presence').upsert({ page: parsed.data.page, user_id: ctx.user.id, seen_at: new Date().toISOString() });
    const seen = await db.from('admin_presence').select('user_id').eq('page', parsed.data.page).neq('user_id', ctx.user.id).gte('seen_at', new Date(Date.now() - 70_000).toISOString());
    const ids = (seen.data ?? []).map((s) => s.user_id as string);
    const people = ids.length ? await db.from('profiles').select('full_name, username').in('id', ids) : { data: [] };
    return NextResponse.json({ others: (people.data ?? []).map((p) => p.full_name || p.username || '?') }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/presence');
  }
}
