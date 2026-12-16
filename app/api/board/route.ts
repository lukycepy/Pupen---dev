import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { ALL_KINDS, EXPIRY_DAYS, USER_KINDS, type Kind } from '@/lib/board';
import { boardOn, listItems, optionalUser } from '@/lib/board-server';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    if (!(await boardOn())) return jsonError('not_found', 404);
    const kind = new URL(req.url).searchParams.get('kind') as Kind;
    if (!ALL_KINDS.includes(kind)) return jsonError('invalid', 400);
    const user = await optionalUser(req);
    return NextResponse.json({ items: await listItems(kind, user?.user.id ?? null) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('[board]', error instanceof Error ? error.message : error);
    return jsonError('server_error', 500);
  }
}

const schema = z.object({
  kind: z.enum(USER_KINDS),
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().max(4000),
  contact: z.string().trim().max(200).default(''),
  rating: z.number().int().min(1).max(5).nullish(),
});

/** Nová položka od přihlášeného; čeká na schválení. */
export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!(await boardOn())) return jsonError('not_found', 404);
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success || (parsed.data.kind === 'review' && !parsed.data.rating)) return jsonError('invalid', 400);
    if (!rateLimit(`board:${ctx.user.id}`, 10, 3_600_000).ok) return jsonError('rate_limited', 429);
    const { kind, rating, ...row } = parsed.data;
    const days = EXPIRY_DAYS[kind];
    const { error } = await getServerSupabase().from('board_items').insert({ ...row, kind, rating: kind === 'review' ? rating : null, author_id: ctx.user.id, expires_at: days ? new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10) : null });
    if (error) return jsonError(error.code === '23505' ? 'conflict' : 'server_error', error.code === '23505' ? 409 : 500);
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'board');
  }
}

/** Autor může svou položku stáhnout. */
export async function DELETE(req: Request) {
  try {
    const ctx = await requireUser(req);
    const id = new URL(req.url).searchParams.get('id') ?? '';
    if (!uuidSchema.safeParse(id).success) return jsonError('invalid', 400);
    const { error } = await getServerSupabase().from('board_items').delete().eq('id', id).eq('author_id', ctx.user.id);
    if (error) throw error;
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'board');
  }
}
