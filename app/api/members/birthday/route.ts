import { NextResponse } from 'next/server';
import { rateLimit } from '@/lib/rate-limit';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { automationActive } from '@/lib/automation-config';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Datum narození a souhlas s přáním (AUT-043). Jen vlastní řádek, jen se zapnutou automatizací. */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!(await automationActive('birthdays'))) return NextResponse.json({ enabled: false }, { headers: NO_STORE_HEADERS });
    const { data, error } = await getServerSupabase().from('profiles').select('birth_date, birthday_greetings').eq('id', ctx.user.id).maybeSingle();
    if (error) throw error;
    return NextResponse.json({ enabled: true, ...data }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'members/birthday');
  }
}

const schema = z.object({ birth_date: z.string().date().nullable(), birthday_greetings: z.boolean() });

export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!rateLimit(`${new URL(req.url).pathname}:${ctx.user.id}`, 60, 60_000).ok) return jsonError('rate_limited', 429);
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    if (!(await automationActive('birthdays'))) return jsonError('not_found', 404);
    // Bez souhlasu se datum neukládá.
    const row = parsed.data.birthday_greetings ? parsed.data : { birth_date: null, birthday_greetings: false };
    const { error } = await getServerSupabase().from('profiles').update(row).eq('id', ctx.user.id);
    if (error) throw error;
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'members/birthday');
  }
}
