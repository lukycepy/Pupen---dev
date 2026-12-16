import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { shopVisitor } from '../guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ design_id: uuidSchema, vote: z.boolean() }).strict();

/** Hlas pro příští design merche (SHP-044): jen přihlášený, jeden hlas na návrh. */
export async function POST(req: Request) {
  try {
    const visitor = await shopVisitor(req);
    if (!visitor) return jsonError('not_found', 404);
    if (!visitor.ctx) return jsonError('unauthorized', 401);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const db = getServerSupabase();
    const row = { design_id: parsed.data.design_id, user_id: visitor.ctx.user.id };
    const { error } = parsed.data.vote ? await db.from('shop_design_votes').upsert(row) : await db.from('shop_design_votes').delete().match(row);
    if (error) return jsonError('invalid_input', 400);
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[shop/designs]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
