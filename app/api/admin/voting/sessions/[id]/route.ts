import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { diffFields, readJson, uuidSchema } from '@/lib/admin-content-server';
import { countEligibleVoters } from '@/lib/members-server';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';
import { SESSION_COLUMNS, computeResult, projectionIsLive } from '@/lib/voting';
import { countParticipants, loadNamedVotes, loadQuestions, loadSession, tallyQuestion } from '@/lib/voting-server';
import { SESSION_TRANSITIONS, sessionPatchSchema } from '../../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/**
 * Detail schůze pro ovládací pult: body, počet hlasujících (živě), výsledky uzavřených bodů a token projekce.
 * Průběžné součty otevřeného bodu nevrací ani správci: výsledek se ukáže až po uzavření (CUST-002).
 */
export async function GET(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'view');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const session = await loadSession(id);
    if (!session) return jsonError('not_found', 404);
    const supabase = getServerSupabase();
    const [questions, eligibleCount, tokenRow] = await Promise.all([
      loadQuestions(id),
      countEligibleVoters(),
      supabase.from('voting_sessions').select('projection_token').eq('id', id).single(),
    ]);
    if (tokenRow.error) throw tokenRow.error;
    const participants = await countParticipants(questions.map((q) => q.id));
    const items = await Promise.all(
      questions.map(async (q) => ({
        ...q,
        participants: participants.get(q.id) ?? 0,
        result: q.status === 'closed' ? computeResult(q, await tallyQuestion(q.id), session.quorum_required) : null,
        named_votes: q.status === 'closed' ? await loadNamedVotes(q) : null,
      })),
    );
    return NextResponse.json(
      {
        session,
        questions: items,
        eligibleCount,
        projection: { token: tokenRow.data.projection_token as string, live: projectionIsLive(session) },
        canEdit: effectiveAccess(ctx.profile, 'voting') === 'edit',
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/sessions/[id]');
  }
}

/** Úprava schůze a změna stavu (draft → active → closed → archived; uzavřenou lze znovu otevřít). */
export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = sessionPatchSchema.safeParse(await readJson(req));
    if (!parsed.success || !Object.keys(parsed.data).length) return jsonError('invalid_input', 400);
    const current = await loadSession(id);
    if (!current) return jsonError('not_found', 404);
    const body = parsed.data;
    const supabase = getServerSupabase();

    if (body.status && body.status !== current.status) {
      if (!SESSION_TRANSITIONS[current.status]?.includes(body.status)) return jsonError('invalid_status', 409);
      // Odchod z běžící schůze uzavře i právě otevřený bod.
      if (current.status === 'active') {
        const { error } = await supabase.from('voting_questions').update({ status: 'closed' }).eq('session_id', id).eq('status', 'open');
        if (error) throw error;
      }
    } else {
      delete body.status;
    }

    const { data, error } = await supabase.from('voting_sessions').update(body).eq('id', id).select(SESSION_COLUMNS).single();
    if (error) {
      if (error.code === '23505') return jsonError('another_active', 409);
      throw error;
    }
    const { oldValue, newValue } = diffFields(current, body);
    await logAdminAction(ctx, {
      action: body.status ? 'voting_session.status_changed' : 'voting_session.updated',
      targetType: 'voting_session',
      targetId: id,
      oldValue,
      newValue,
    });
    return NextResponse.json({ item: data }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/sessions/[id]');
  }
}

/** Smazat jde jen koncept (bez hlasů). Proběhlé schůze se archivují, aby zůstal auditovatelný záznam. */
export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const { data, error } = await getServerSupabase().from('voting_sessions').delete().eq('id', id).eq('status', 'draft').select('title_cs').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('invalid_status', 409);
    await logAdminAction(ctx, { action: 'voting_session.deleted', targetType: 'voting_session', targetId: id, oldValue: data });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/sessions/[id]');
  }
}
