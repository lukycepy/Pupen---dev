import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { computeResult, questionQuorum, normalizeQuestion, QUESTION_COLUMNS, tiebreakChoices } from '@/lib/voting';
import { loadSession, tallyQuestion } from '@/lib/voting-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ option: z.string().min(2).max(16) }).strict();

/**
 * Rozhodující hlas předsedy při rovnosti hlasů (VOT-037). Zapíše se otevřeně jako samostatné rozhodnutí (nikdy ne
 * jako hlas v tajném hlasování), jen u uzavřeného bodu, který skutečně skončil rovností, a nelze ho změnit
 * (trigger `voting_questions_tiebreak_guard`). Oprávnění voting 'edit', audit log.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);

    const supabase = getServerSupabase();
    const { data: row, error: loadError } = await supabase.from('voting_questions').select(QUESTION_COLUMNS).eq('id', id).maybeSingle();
    if (loadError) throw loadError;
    if (!row) return jsonError('not_found', 404);
    const question = normalizeQuestion(row as Record<string, unknown>);
    if (question.status !== 'closed' || question.tiebreak_option) return jsonError('invalid_status', 409);
    const session = await loadSession(question.session_id);
    if (!session || session.status === 'archived') return jsonError('invalid_status', 409);

    const result = computeResult(question, await tallyQuestion(id), questionQuorum(question, session.quorum_required));
    if (!tiebreakChoices(question, result).includes(parsed.data.option)) return jsonError('invalid_option', 400);

    const { data, error } = await supabase
      .from('voting_questions')
      .update({ tiebreak_option: parsed.data.option, tiebreak_by: ctx.user.id, tiebreak_at: new Date().toISOString() })
      .eq('id', id)
      .is('tiebreak_option', null)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('invalid_status', 409);
    await logAdminAction(ctx, { action: 'voting_question.tiebreak', targetType: 'voting_question', targetId: id, newValue: { option: parsed.data.option }, details: { session_id: question.session_id, title: question.title_cs } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/questions/[id]/tiebreak');
  }
}
