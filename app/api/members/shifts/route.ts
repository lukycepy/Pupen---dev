import { NextResponse } from 'next/server';
import { rateLimit } from '@/lib/rate-limit';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, requireUser } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { adminToolsOn } from '@/lib/admin-tools-server';
import { loadMemberProfile } from '@/lib/members-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Dobrovolnické směny (ADM-040): člen se sám přihlásí na vypsanou volnou směnu. */
export async function GET(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!(await adminToolsOn()) || !(await loadMemberProfile(ctx.user.id)).is_member) return NextResponse.json({ shifts: [] }, { headers: NO_STORE_HEADERS });
    const { data, error } = await getServerSupabase()
      .from('event_organizer_shifts')
      .select('id, role, starts_at, user_id, person_name, event:events!inner(title_cs, title_en, starts_at, deleted_at, status)')
      .gte('event.starts_at', new Date().toISOString())
      .neq('event.status', 'draft')
      .is('event.deleted_at', null)
      .or(`user_id.eq.${ctx.user.id},and(user_id.is.null,person_name.eq."")`)
      .limit(100);
    if (error) throw error;
    return NextResponse.json({ shifts: data.map((s) => ({ id: s.id, role: s.role, starts_at: s.starts_at, event: s.event, mine: s.user_id === ctx.user.id })) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'members/shifts');
  }
}

const schema = z.object({ id: uuidSchema, claim: z.boolean() });

export async function POST(req: Request) {
  try {
    const ctx = await requireUser(req);
    if (!rateLimit(`${new URL(req.url).pathname}:${ctx.user.id}`, 60, 60_000).ok) return jsonError('rate_limited', 429);
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    if (!(await adminToolsOn())) return jsonError('not_found', 404);
    const member = await loadMemberProfile(ctx.user.id);
    if (!member.is_member) return jsonError('forbidden', 403);
    const db = getServerSupabase();
    const profile = await db.from('profiles').select('full_name').eq('id', ctx.user.id).maybeSingle();
    // Podmínka v UPDATE brání tomu, aby směnu dostali dva.
    const q = parsed.data.claim
      ? db.from('event_organizer_shifts').update({ user_id: ctx.user.id, person_name: String(profile.data?.full_name || ctx.user.email || '').slice(0, 120) }).eq('id', parsed.data.id).is('user_id', null).eq('person_name', '')
      : db.from('event_organizer_shifts').update({ user_id: null, person_name: '' }).eq('id', parsed.data.id).eq('user_id', ctx.user.id);
    const { data, error } = await q.select('id');
    if (error) throw error;
    if (!data.length) return jsonError('conflict', 409);
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'members/shifts');
  }
}
