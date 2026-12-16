import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { QUESTION_COLUMNS, VOTING_LIMITS, normalizeQuestion } from '@/lib/voting';
import { countParticipants, loadSession, makeRoomForQuestion } from '@/lib/voting-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DEFAULT_REASON = 'Vyhlášeno opakované hlasování';
const Body = z.object({ reason: z.string().trim().max(VOTING_LIMITS.annulReason).optional() }).strict();

/**
 * Opakované hlasování (nové kolo) jedním kliknutím. Uzavřený bod se zneplatní (`annulled`) a hned za něj se vloží
 * kopie zadání jako nový čekající bod (round_number + 1). U již zrušeného bodu se jen vloží další kolo.
 * Hlasy se mezi koly nepřenášejí; tajnost drží trigger v DB u nového bodu stejně jako u prvního kola.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = Body.safeParse((await readJson(req)) ?? {});
    if (!parsed.success) return jsonError('invalid_input', 400);

    const supabase = getServerSupabase();
    const { data: row, error: loadError } = await supabase.from('voting_questions').select(QUESTION_COLUMNS).eq('id', id).maybeSingle();
    if (loadError) throw loadError;
    if (!row) return jsonError('not_found', 404);
    const source = normalizeQuestion(row as Record<string, unknown>);
    if (source.status !== 'closed' && source.status !== 'annulled') return jsonError('invalid_status', 409);
    const session = await loadSession(source.session_id);
    if (!session || session.status === 'archived') return jsonError('invalid_status', 409);

    let votesCast: number | null = null;
    if (source.status === 'closed') {
      votesCast = (await countParticipants([id])).get(id) ?? 0;
      const { data, error } = await supabase
        .from('voting_questions')
        .update({ status: 'annulled', annulled_reason: parsed.data.reason || DEFAULT_REASON, annulled_at: new Date().toISOString(), annulled_by: ctx.user.id })
        .eq('id', id)
        .eq('status', 'closed')
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) return jsonError('invalid_status', 409);
    }

    const order = await makeRoomForQuestion(source.session_id, 'next', source.sort_order);
    const { data: created, error } = await supabase
      .from('voting_questions')
      .insert({
        session_id: source.session_id,
        sort_order: order,
        title_cs: source.title_cs,
        title_en: source.title_en,
        description_cs: source.description_cs,
        description_en: source.description_en,
        question_type: source.question_type,
        audience_group: source.audience_group,
        discussion_enabled: source.discussion_enabled,
        options: source.options,
        max_choices: source.max_choices,
        is_secret: source.is_secret,
        status: 'pending',
        round_number: source.round_number + 1,
        parent_question_id: source.parent_question_id ?? source.id,
        proposed_by: source.proposed_by,
      })
      .select(QUESTION_COLUMNS)
      .single();
    if (error) throw error;

    await logAdminAction(ctx, {
      action: 'voting_question.revote',
      targetType: 'voting_question',
      targetId: created.id as string,
      details: {
        session_id: source.session_id,
        source_question_id: id,
        source_status: source.status,
        round_number: source.round_number + 1,
        annulled_source: source.status === 'closed',
        votes_cast_in_source: votesCast,
        reason: source.status === 'closed' ? parsed.data.reason || DEFAULT_REASON : null,
      },
    });
    return NextResponse.json({ item: normalizeQuestion(created as Record<string, unknown>) }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/questions/[id]/revote');
  }
}
