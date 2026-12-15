import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { QUESTION_COLUMNS, normalizeQuestion } from '@/lib/voting';
import { loadSession, makeRoomForQuestion } from '@/lib/voting-server';
import { insertPositionSchema, questionSchema } from '../../../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Nový bod k hlasování. Lze ho doplnit i za jednání (koncept, probíhající nebo přerušená schůze); do uzavřené
 * a archivované schůze ne. Volitelné `position`: `end` (výchozí) nebo `next` (hned za otevřený / poslední bod).
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const raw = (await readJson(req)) as Record<string, unknown> | null;
    const { position: rawPosition, ...rest } = raw && typeof raw === 'object' ? raw : ({} as Record<string, unknown>);
    const position = insertPositionSchema.safeParse(rawPosition ?? 'end');
    const parsed = questionSchema.safeParse(rest);
    if (!parsed.success || !position.success) return jsonError('invalid_input', 400);
    const session = await loadSession(id);
    if (!session) return jsonError('not_found', 404);
    if (session.status === 'archived' || session.status === 'closed') return jsonError('invalid_status', 409);
    const sortOrder = await makeRoomForQuestion(id, position.data);
    const { data, error } = await getServerSupabase()
      .from('voting_questions')
      .insert({ ...parsed.data, sort_order: sortOrder, session_id: id, status: 'pending' })
      .select(QUESTION_COLUMNS)
      .single();
    if (error) throw error;
    await logAdminAction(ctx, { action: 'voting_question.created', targetType: 'voting_question', targetId: data.id, newValue: { ...parsed.data, sort_order: sortOrder, session_id: id }, details: { position: position.data, session_status: session.status } });
    return NextResponse.json({ item: normalizeQuestion(data as Record<string, unknown>) }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/sessions/[id]/questions');
  }
}
