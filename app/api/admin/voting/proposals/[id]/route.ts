import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { PROPOSAL_COLUMNS, QUESTION_COLUMNS, normalizeOptions, normalizeQuestion } from '@/lib/voting';
import { loadSession, makeRoomForQuestion } from '@/lib/voting-server';
import { proposalApproveSchema, proposalRejectSchema } from '../../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.discriminatedUnion('action', [proposalApproveSchema, proposalRejectSchema]);

/**
 * Vyřízení členského návrhu bodu. `approve`: vloží bod (`pending`, s navrhovatelem) na konec nebo jako další bod,
 * s možností upravit znění / tajnost. `reject`: zamítne s volitelným důvodem. Návrh se nejdřív „zabere“
 * (pending → approved/rejected), takže souběžný druhý klik dostane 409.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const body = parsed.data;
    const supabase = getServerSupabase();
    const now = new Date().toISOString();

    const { data: claimed, error } = await supabase
      .from('voting_member_proposals')
      .update(
        body.action === 'reject'
          ? { status: 'rejected', rejection_reason: body.reason || null, reviewed_by: ctx.user.id, reviewed_at: now }
          : { status: 'approved', reviewed_by: ctx.user.id, reviewed_at: now },
      )
      .eq('id', id)
      .eq('status', 'pending')
      .select(PROPOSAL_COLUMNS)
      .maybeSingle();
    if (error) throw error;
    if (!claimed) {
      const { data: exists } = await supabase.from('voting_member_proposals').select('id').eq('id', id).maybeSingle();
      return jsonError(exists ? 'invalid_status' : 'not_found', exists ? 409 : 404);
    }
    const proposal = claimed as unknown as Record<string, unknown> & { session_id: string; proposed_by: string; title_cs: string };

    if (body.action === 'reject') {
      await logAdminAction(ctx, { action: 'voting_proposal.rejected', targetType: 'voting_proposal', targetId: id, details: { session_id: proposal.session_id, title: proposal.title_cs, reason: body.reason ?? null } });
      return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
    }

    const revert = () => supabase.from('voting_member_proposals').update({ status: 'pending', reviewed_by: null, reviewed_at: null, approved_question_id: null }).eq('id', id);
    try {
      const session = await loadSession(proposal.session_id);
      if (!session || session.status === 'closed' || session.status === 'archived') {
        await revert();
        return jsonError('invalid_status', 409);
      }
      const order = await makeRoomForQuestion(proposal.session_id, body.position);
      const edit = body.edit ?? {};
      const options = normalizeOptions(proposal.options);
      const { data: created, error: insertError } = await supabase
        .from('voting_questions')
        .insert({
          session_id: proposal.session_id,
          sort_order: order,
          title_cs: edit.title_cs ?? proposal.title_cs,
          title_en: edit.title_en ?? '',
          description_cs: edit.description_cs ?? ((proposal.description_cs as string | null) || ''),
          description_en: edit.description_en ?? '',
          question_type: proposal.question_type,
          options,
          max_choices: proposal.max_choices,
          is_secret: edit.is_secret ?? proposal.is_secret,
          status: 'pending',
          proposed_by: proposal.proposed_by,
        })
        .select(QUESTION_COLUMNS)
        .single();
      if (insertError) throw insertError;
      const { error: linkError } = await supabase.from('voting_member_proposals').update({ approved_question_id: created.id }).eq('id', id);
      if (linkError) throw linkError;
      await logAdminAction(ctx, {
        action: 'voting_proposal.approved',
        targetType: 'voting_proposal',
        targetId: id,
        details: { session_id: proposal.session_id, question_id: created.id, position: body.position, edited: Object.keys(edit) },
      });
      return NextResponse.json({ item: normalizeQuestion(created as Record<string, unknown>) }, { status: 201, headers: NO_STORE_HEADERS });
    } catch (inner) {
      await revert();
      throw inner;
    }
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/proposals/[id]');
  }
}
