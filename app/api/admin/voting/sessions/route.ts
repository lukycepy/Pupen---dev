import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { countEligibleVoters } from '@/lib/members-server';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';
import { SESSION_COLUMNS } from '@/lib/voting';
import { sessionSchema } from '../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Schůze a hlasovací bloky (ADM-014, VOT-001). */
export async function GET(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'view');
    const [{ data, error }, eligibleCount] = await Promise.all([
      getServerSupabase().from('voting_sessions').select(SESSION_COLUMNS).order('created_at', { ascending: false }).limit(200),
      countEligibleVoters(),
    ]);
    if (error) throw error;
    return NextResponse.json({ items: data ?? [], eligibleCount, canEdit: effectiveAccess(ctx.profile, 'voting') === 'edit' }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/sessions');
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'edit');
    const parsed = sessionSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { data, error } = await getServerSupabase()
      .from('voting_sessions')
      .insert({ ...parsed.data, status: 'draft', created_by: ctx.user.id })
      .select(SESSION_COLUMNS)
      .single();
    if (error) throw error;
    await logAdminAction(ctx, { action: 'voting_session.created', targetType: 'voting_session', targetId: data.id, newValue: parsed.data });
    return NextResponse.json({ item: data }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/sessions');
  }
}
