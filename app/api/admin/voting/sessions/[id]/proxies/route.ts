import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { loadSession } from '@/lib/voting-server';
import { displayName } from '@/lib/real-name';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };
/** Nejvýš tolik plných mocí smí držet jeden člen. */
const MAX_PER_HOLDER = 2;

export async function GET(req: Request, { params }: Params) {
  try {
    await requireModulePermission(req, 'voting', 'view');
    const { id } = await params;
    const session = uuidSchema.safeParse(id).success ? await loadSession(id) : null;
    if (!session) return jsonError('not_found', 404);
    const supabase = getServerSupabase();
    const [proxies, members] = await Promise.all([
      supabase.from('voting_proxies').select('from_user, to_user').eq('session_id', id).order('created_at'),
      supabase.from('profiles').select('id, full_name, username').eq('is_member', true).eq('is_active', true).order('full_name').limit(2000),
    ]);
    if (proxies.error) throw proxies.error;
    if (members.error) throw members.error;
    return NextResponse.json(
      { enabled: session.allow_proxies, items: proxies.data, members: (members.data ?? []).map((m) => ({ id: m.id as string, name: displayName(m as Parameters<typeof displayName>[0]) })) },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/sessions/[id]/proxies');
  }
}

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('toggle'), enabled: z.boolean() }).strict(),
  z.object({ action: z.literal('add'), from_user: uuidSchema, to_user: uuidSchema }).strict(),
  z.object({ action: z.literal('remove'), from_user: uuidSchema }).strict(),
]);

export async function POST(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await params;
    const session = uuidSchema.safeParse(id).success ? await loadSession(id) : null;
    if (!session) return jsonError('not_found', 404);
    if (session.status === 'closed' || session.status === 'archived') return jsonError('invalid_status', 409);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const body = parsed.data;
    const supabase = getServerSupabase();

    if (body.action === 'toggle') {
      const { error } = await supabase.from('voting_sessions').update({ allow_proxies: body.enabled }).eq('id', id);
      if (error) throw error;
    } else if (body.action === 'remove') {
      const { error } = await supabase.from('voting_proxies').delete().eq('session_id', id).eq('from_user', body.from_user);
      if (error) throw error;
    } else {
      if (!session.allow_proxies || body.from_user === body.to_user) return jsonError('invalid_input', 400);
      const { data: rows, error } = await supabase.from('voting_proxies').select('from_user, to_user').eq('session_id', id);
      if (error) throw error;
      const list = rows ?? [];
      // Bez řetězení (zmocněnec sám nesmí mít hlas předaný a naopak) a s limitem na zmocněnce.
      if (list.some((r) => r.from_user === body.to_user || r.to_user === body.from_user || r.from_user === body.from_user)) return jsonError('already_exists', 409);
      if (list.filter((r) => r.to_user === body.to_user).length >= MAX_PER_HOLDER) return jsonError('proxy_limit', 409);
      const { error: insertError } = await supabase.from('voting_proxies').insert({ session_id: id, from_user: body.from_user, to_user: body.to_user });
      if (insertError) throw insertError;
    }
    await logAdminAction(ctx, { action: 'voting_session.proxies_changed', targetType: 'voting_session', targetId: id, details: { ...body } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/sessions/[id]/proxies');
  }
}
