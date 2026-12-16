import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { diffFields, readJson, uuidSchema } from '@/lib/admin-content-server';
import { countEligibleVoters } from '@/lib/members-server';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';
import { PROPOSAL_COLUMNS, SESSION_COLUMNS, computeResult, questionQuorum, normalizeOptions, projectionIsLive, type MemberProposal } from '@/lib/voting';
import { countParticipants, loadNamedVotes, loadProfileNames, loadQuestions, loadSession, tallyQuestion } from '@/lib/voting-server';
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
    const [questions, eligibleCount, tokenRow, proposalRows] = await Promise.all([
      loadQuestions(id),
      countEligibleVoters(),
      supabase.from('voting_sessions').select('projection_token').eq('id', id).single(),
      supabase.from('voting_member_proposals').select(PROPOSAL_COLUMNS).eq('session_id', id).order('created_at', { ascending: false }).limit(100),
    ]);
    if (tokenRow.error) throw tokenRow.error;
    if (proposalRows.error) throw proposalRows.error;
    const proposerIds = (proposalRows.data ?? []).map((r) => (r as unknown as { proposed_by: string }).proposed_by);
    const proposerNames = await loadProfileNames(proposerIds);
    const proposals = (proposalRows.data ?? []).map((r) => {
      const row = r as unknown as Record<string, unknown> & { proposed_by: string };
      const { proposed_by, ...rest } = row;
      return { ...(rest as unknown as MemberProposal), options: normalizeOptions(row.options), proposer_name: proposerNames.get(proposed_by) ?? '—' };
    });
    const participants = await countParticipants(questions.map((q) => q.id));
    const items = await Promise.all(
      questions.map(async (q) => ({
        ...q,
        participants: participants.get(q.id) ?? 0,
        result: q.status === 'closed' ? computeResult(q, await tallyQuestion(q.id), questionQuorum(q, session.quorum_required)) : null,
        named_votes: q.status === 'closed' ? await loadNamedVotes(q) : null,
      })),
    );
    return NextResponse.json(
      {
        session,
        questions: items,
        proposals,
        eligibleCount,
        projection: { token: tokenRow.data.projection_token as string, live: projectionIsLive(session) },
        canEdit: effectiveAccess(ctx.profile, 'voting') === 'edit',
        canDelete: ctx.profile.role === 'superadmin',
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
      if (current.status === 'active' || current.status === 'paused') {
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

/**
 * Trvalé smazání schůze (jen superadmin, v jakémkoli stavu). Body, účast i hlasy se smažou kaskádou (FK ON DELETE
 * CASCADE). Do auditu jde ID, název, stav a počet bodů; samotné hlasy se nelogují (CUST-002).
 */
export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'edit');
    if (ctx.profile.role !== 'superadmin') return jsonError('forbidden', 403);
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const supabase = getServerSupabase();
    const session = await loadSession(id);
    if (!session) return jsonError('not_found', 404);
    const { count, error: countError } = await supabase.from('voting_questions').select('id', { count: 'exact', head: true }).eq('session_id', id);
    if (countError) throw countError;
    const { data, error } = await supabase.from('voting_sessions').delete().eq('id', id).select('id').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    await logAdminAction(ctx, {
      action: 'voting_session.deleted',
      targetType: 'voting_session',
      targetId: id,
      oldValue: { id, title_cs: session.title_cs, title_en: session.title_en, status: session.status, questions: count ?? 0 },
    });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/sessions/[id]');
  }
}
