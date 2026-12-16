import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { boardOn, commentsEnabled } from '@/lib/board-server';
import { rateLimit } from '@/lib/rate-limit';
import { getReaderSupabase } from '@/lib/public-content';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const target = z.object({ target: z.enum(['article', 'event']), target_id: uuidSchema });

/** Komentovat a číst lze jen pod obsahem, který přihlášený opravdu vidí (RLS). */
async function open(t: z.infer<typeof target>): Promise<boolean> {
  if (!(await boardOn()) || !(await commentsEnabled())) return false;
  const supabase = await getReaderSupabase();
  if (!supabase) return false;
  const { data } = await supabase.from(t.target === 'article' ? 'articles' : 'events').select('id').eq('id', t.target_id).maybeSingle();
  return !!data;
}

/** Komentáře jen pro přihlášené; vypnuté = { enabled: false }. */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    const parsed = target.safeParse(Object.fromEntries(new URL(req.url).searchParams));
    if (!parsed.success) return jsonError('invalid', 400);
    if (!(await open(parsed.data))) return NextResponse.json({ enabled: false, comments: [] }, { headers: NO_STORE_HEADERS });
    const db = getServerSupabase();
    const { data, error } = await db.from('content_comments').select('id, user_id, body, created_at').match(parsed.data).eq('hidden', false).order('created_at').limit(200);
    if (error) throw error;
    const ids = [...new Set((data ?? []).map((c) => c.user_id))];
    const people = ids.length ? ((await db.from('profiles').select('id, full_name, username').in('id', ids)).data ?? []) : [];
    const comments = (data ?? []).map((c) => {
      const p = people.find((x) => x.id === c.user_id);
      return { id: c.id, body: c.body, created_at: c.created_at, author: p?.full_name || p?.username || '', mine: c.user_id === ctx.user.id };
    });
    return NextResponse.json({ enabled: true, comments }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'board/comments');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    const parsed = target.extend({ body: z.string().trim().min(1).max(2000) }).safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    const { body, ...t } = parsed.data;
    if (!(await open(t))) return jsonError('not_found', 404);
    if (!rateLimit(`comment:${ctx.user.id}`, 10, 600_000).ok) return jsonError('rate_limited', 429);
    const { error } = await getServerSupabase().from('content_comments').insert({ ...t, body, user_id: ctx.user.id });
    if (error) throw error;
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'board/comments');
  }
}

export async function DELETE(req: Request) {
  try {
    const ctx = await requireUser(req);
    const id = new URL(req.url).searchParams.get('id') ?? '';
    if (!uuidSchema.safeParse(id).success) return jsonError('invalid', 400);
    const { error } = await getServerSupabase().from('content_comments').delete().eq('id', id).eq('user_id', ctx.user.id);
    if (error) throw error;
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'board/comments');
  }
}
