import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { QUESTION_COLUMNS, normalizeQuestion } from '@/lib/voting';
import { loadSession } from '@/lib/voting-server';
import { questionSchema } from '../../../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Nový bod k hlasování. Do archivované schůze body nepřidáváme. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = questionSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const session = await loadSession(id);
    if (!session) return jsonError('not_found', 404);
    if (session.status === 'archived') return jsonError('invalid_status', 409);
    const { data, error } = await getServerSupabase()
      .from('voting_questions')
      .insert({ ...parsed.data, session_id: id, status: 'pending' })
      .select(QUESTION_COLUMNS)
      .single();
    if (error) throw error;
    await logAdminAction(ctx, { action: 'voting_question.created', targetType: 'voting_question', targetId: data.id, newValue: { ...parsed.data, session_id: id } });
    return NextResponse.json({ item: normalizeQuestion(data as Record<string, unknown>) }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/sessions/[id]/questions');
  }
}
