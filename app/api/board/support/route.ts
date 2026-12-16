import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { SUPPORTABLE } from '@/lib/board';
import { boardOn } from '@/lib/board-server';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Hlas pro nápad nebo podpis petice; jeden na účet, jde odvolat. */
export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!(await boardOn())) return jsonError('not_found', 404);
    const parsed = z.object({ id: uuidSchema, on: z.boolean() }).safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    if (!rateLimit(`support:${ctx.user.id}`, 60, 600_000).ok) return jsonError('rate_limited', 429);
    const db = getServerSupabase();
    const { data } = await db.from('board_items').select('kind').eq('id', parsed.data.id).eq('status', 'published').maybeSingle();
    if (!data || !SUPPORTABLE.includes(data.kind)) return jsonError('not_found', 404);
    const row = { item_id: parsed.data.id, user_id: ctx.user.id };
    const { error } = parsed.data.on ? await db.from('board_support').upsert(row) : await db.from('board_support').delete().match(row);
    if (error) throw error;
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'board/support');
  }
}
