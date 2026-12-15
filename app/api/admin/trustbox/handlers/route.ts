import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { TRUSTBOX_MAX_HANDLERS } from '@/lib/trustbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Pověřené osoby schránky důvěry (ADM-005). Spravuje jen superadmin; obsah podnětů tím sám nezíská. */
async function requireSuperadmin(req: Request, level: 'view' | 'edit') {
  const ctx = await requireModulePermission(req, 'trustbox', level);
  if (ctx.profile.role !== 'superadmin') throw new Error('Forbidden');
  return ctx;
}

export async function GET(req: Request) {
  try {
    await requireSuperadmin(req, 'view');
    const supabase = getServerSupabase();
    const { data, error } = await supabase.from('trustbox_handlers').select('user_id, created_at').order('created_at');
    if (error) throw error;
    const ids = (data ?? []).map((h) => h.user_id as string);
    const { data: profiles, error: profileError } = ids.length
      ? await supabase.from('profiles').select('id, email, full_name').in('id', ids)
      : { data: [], error: null };
    if (profileError) throw profileError;
    const byId = new Map((profiles ?? []).map((p) => [p.id as string, p]));
    return NextResponse.json(
      {
        items: (data ?? []).map((h) => ({ user_id: h.user_id, created_at: h.created_at, email: byId.get(h.user_id as string)?.email ?? null, full_name: byId.get(h.user_id as string)?.full_name ?? null })),
        max: TRUSTBOX_MAX_HANDLERS,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/trustbox/handlers');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireSuperadmin(req, 'edit');
    const parsed = z.object({ email: z.string().trim().toLowerCase().email().max(254) }).strict().safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const supabase = getServerSupabase();
    const { data: profile, error } = await supabase.from('profiles').select('id, role, is_active').eq('email', parsed.data.email).maybeSingle();
    if (error) throw error;
    if (!profile || !profile.is_active) return jsonError('not_found', 404);
    if (!['admin', 'moderator', 'superadmin'].includes(String(profile.role))) return jsonError('handler_role', 409);
    const { error: insertError } = await supabase.from('trustbox_handlers').insert({ user_id: profile.id, added_by: ctx.user.id });
    if (insertError) {
      const code = (insertError as { code?: string }).code;
      if (code === '23505') return jsonError('conflict', 409);
      if (code === 'P0001') return jsonError('handlers_limit', 409);
      throw insertError;
    }
    await logAdminAction(ctx, { action: 'trustbox.handler_added', targetType: 'user', targetId: profile.id as string });
    return NextResponse.json({ ok: true }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/trustbox/handlers');
  }
}
