import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireUser } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { ModuleHidden, assertMemberModule } from '@/lib/members-server';
import { rateLimit } from '@/lib/rate-limit';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ reason: z.string().trim().max(1000).optional() }).strict();

/** Člen podá žádost o ukončení členství (MEM-035). Jen eviduje záměr; rozhoduje správce. Service role až po requireUser. */
export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    await assertMemberModule(ctx, 'members');
    if (!rateLimit(`members-end:${ctx.user.id}`, 5, 10 * 60_000).ok) return jsonError('rate_limited', 429);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const supabase = getServerSupabase();
    const { data: me, error: meError } = await supabase.from('profiles').select('is_member, membership_status').eq('id', ctx.user.id).maybeSingle();
    if (meError) throw meError;
    if (!me || !(me.is_member === true || me.membership_status === 'member' || me.membership_status === 'paused')) return jsonError('not_member', 403);
    const { error } = await supabase
      .from('profiles')
      .update({ membership_end_requested_at: new Date().toISOString(), membership_end_reason: parsed.data.reason || null })
      .eq('id', ctx.user.id);
    if (error) throw error;
    await logAdminAction(ctx, { action: 'member.end_requested', targetType: 'profile', targetId: ctx.user.id, details: { has_reason: !!parsed.data.reason } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'members/end-request');
  }
}

/** Stažení žádosti o ukončení členství. */
export async function DELETE(req: Request) {
  try {
    const ctx = await requireUser(req);
    await assertMemberModule(ctx, 'members');
    const { error } = await getServerSupabase().from('profiles').update({ membership_end_requested_at: null, membership_end_reason: null }).eq('id', ctx.user.id);
    if (error) throw error;
    await logAdminAction(ctx, { action: 'member.end_request_withdrawn', targetType: 'profile', targetId: ctx.user.id });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof ModuleHidden) return jsonError('not_found', 404);
    return authErrorResponse(error, 'members/end-request');
  }
}
