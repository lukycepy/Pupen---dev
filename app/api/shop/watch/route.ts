import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, jsonError } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getClientIp } from '@/lib/client-ip';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';
import { shopVisitor } from '../guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ variant_id: uuidSchema, email: z.string().trim().toLowerCase().email().max(200) }).strict();

/** Hlídací pes (SHP-016): jeden e-mail, až bude varianta zase skladem; pak se záznam smaže. */
export async function POST(req: Request) {
  if (!rateLimit(`shop-watch:${getClientIp(req.headers) ?? 'unknown'}`, 10, 60 * 60_000).ok) return jsonError('rate_limited', 429);
  try {
    if (!(await shopVisitor(req))) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { error } = await getServerSupabase().from('shop_watch').upsert(parsed.data, { onConflict: 'variant_id,email' });
    if (error) return jsonError('invalid_input', 400);
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[shop/watch]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}
