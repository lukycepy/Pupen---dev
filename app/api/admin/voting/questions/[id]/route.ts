import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { diffFields, readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { QUESTION_COLUMNS, normalizeQuestion } from '@/lib/voting';
import { questionSchema } from '../../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/**
 * Úprava bodu. Dokud čeká (pending), jde změnit cokoli; po otevření jen texty a pořadí
 * (pravidla hlasování zamyká i trigger v DB, aby nešlo dodatečně změnit tajnost nebo možnosti).
 */
export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = questionSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const supabase = getServerSupabase();
    const { data: row, error: loadError } = await supabase.from('voting_questions').select(QUESTION_COLUMNS).eq('id', id).maybeSingle();
    if (loadError) throw loadError;
    if (!row) return jsonError('not_found', 404);
    const current = normalizeQuestion(row as Record<string, unknown>);

    const update: Record<string, unknown> =
      current.status === 'pending'
        ? parsed.data
        : {
            sort_order: parsed.data.sort_order,
            title_cs: parsed.data.title_cs,
            title_en: parsed.data.title_en,
            description_cs: parsed.data.description_cs,
            description_en: parsed.data.description_en,
            // Časové okno jde po otevření prodloužit nebo zkrátit (VOT-007); pravidla hlasování ne.
            opens_at: parsed.data.opens_at,
            closes_at: parsed.data.closes_at,
            discussion_enabled: parsed.data.discussion_enabled,
          };
    if (current.status !== 'pending') {
      const locked = (['question_type', 'is_secret', 'max_choices', 'options', 'allow_vote_change', 'audience_group'] as const).some(
        (k) => JSON.stringify(current[k]) !== JSON.stringify(parsed.data[k]),
      );
      if (locked) return jsonError('question_locked', 409);
    }
    const { data, error } = await supabase.from('voting_questions').update(update).eq('id', id).select(QUESTION_COLUMNS).single();
    if (error) {
      if (error.message?.includes('question_locked')) return jsonError('question_locked', 409);
      throw error;
    }
    const { oldValue, newValue } = diffFields(current as unknown as Record<string, unknown>, update);
    await logAdminAction(ctx, { action: 'voting_question.updated', targetType: 'voting_question', targetId: id, oldValue, newValue });
    return NextResponse.json({ item: normalizeQuestion(data as Record<string, unknown>) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/questions/[id]');
  }
}

/** Smazat jde jen bod, o kterém se ještě nehlasovalo. */
export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const { data, error } = await getServerSupabase().from('voting_questions').delete().eq('id', id).eq('status', 'pending').select('title_cs, session_id').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('question_locked', 409);
    await logAdminAction(ctx, { action: 'voting_question.deleted', targetType: 'voting_question', targetId: id, oldValue: data });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/questions/[id]');
  }
}
