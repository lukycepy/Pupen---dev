import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission, requireUser } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Platnost zámku v sekundách; klient obnovuje heartbeatem každých 20 s. */
const TTL_SECONDS = 60;

const Body = z
  .object({ resource: z.enum(['news', 'events']), id: z.string().uuid(), action: z.enum(['acquire', 'takeover', 'release']) })
  .strict();

/**
 * Zámek úprav záznamu (ADM edit lock). `acquire` zámek získá nebo obnoví (heartbeat), cizí platný zámek vrátí jako `held_by`;
 * `takeover` smí jen superadmin (audit); `release` uvolní vlastní zámek. Oprávnění `<modul>/edit`.
 */
export async function POST(req: Request) {
  try {
    await requireUser(req);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { resource, id, action } = parsed.data;
    const ctx = await requireModulePermission(req, resource, 'edit');
    const db = getServerSupabase();
    const me = ctx.user.id;
    const now = new Date();
    const expires = new Date(now.getTime() + TTL_SECONDS * 1000).toISOString();

    if (action === 'release') {
      await db.from('edit_locks').delete().match({ resource, record_id: id, user_id: me });
      return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
    }

    const { data: cur, error } = await db.from('edit_locks').select('user_id, expires_at').match({ resource, record_id: id }).maybeSingle();
    if (error) throw error;
    const heldByOther = cur && cur.user_id !== me && Date.parse(cur.expires_at as string) > now.getTime();

    if (heldByOther && !(action === 'takeover' && ctx.profile.role === 'superadmin')) {
      const { data: p } = await db.from('profiles').select('full_name, username').eq('id', cur.user_id as string).maybeSingle();
      return NextResponse.json({ ok: false, held_by: (p?.full_name as string) || (p?.username as string) || '?', until: cur.expires_at }, { headers: NO_STORE_HEADERS });
    }
    const { error: upErr } = await db.from('edit_locks').upsert({ resource, record_id: id, user_id: me, expires_at: expires, created_at: now.toISOString() }, { onConflict: 'resource,record_id' });
    if (upErr) throw upErr;
    if (heldByOther) await logAdminAction(ctx, { action: 'edit_lock.takeover', targetType: resource, targetId: id, details: { previous_user: cur.user_id } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/locks');
  }
}
