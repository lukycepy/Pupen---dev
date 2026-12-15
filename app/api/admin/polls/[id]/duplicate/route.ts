import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { loadPollAdmin, saveOptions } from '@/lib/polls-admin-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Kopie ankety jako koncept (např. anketa spokojenosti na další semestr, VOT-028). */
export async function POST(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'polls', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const source = await loadPollAdmin(id);
    if (!source) return jsonError('not_found', 404);
    const supabase = getServerSupabase();
    const suffix = Date.now().toString(36);
    const { id: _id, options, created_at: _c, updated_at: _u, calendar_entry_id: _e, ...rest } = source;
    void _id;
    void _c;
    void _u;
    void _e;
    const { data, error } = await supabase
      .from('polls')
      .insert({ ...rest, slug: `${source.slug.slice(0, 70)}-${suffix}`, status: 'draft', opens_at: null, closes_at: null, created_by: ctx.user.id })
      .select('id')
      .single();
    if (error) throw error;
    await saveOptions(data.id as string, options, false);
    await logAdminAction(ctx, { action: 'poll.duplicated', targetType: 'poll', targetId: data.id as string, details: { source: id } });
    return NextResponse.json({ id: data.id }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/polls/[id]/duplicate');
  }
}
