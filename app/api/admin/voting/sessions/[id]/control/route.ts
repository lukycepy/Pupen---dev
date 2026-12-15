import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { VOTING_LIMITS } from '@/lib/voting';
import { loadQuestions, loadSession } from '@/lib/voting-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z
  .object({
    action: z.enum(['open', 'close', 'next', 'pause', 'resume']),
    question_id: z.string().uuid().optional(),
    reason: z.string().trim().max(VOTING_LIMITS.pauseReason).optional(),
  })
  .strict();

/**
 * Ovládací pult moderátora: Otevřít bod → Uzavřít bod → Další bod. Hlasovat jde jen v aktivní schůzi
 * a vždy jen o jednom bodu (pojistkou je i unikátní index v DB).
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { action, question_id, reason } = parsed.data;

    const session = await loadSession(id);
    if (!session) return jsonError('not_found', 404);
    const supabase = getServerSupabase();

    // Přerušení a obnovení schůze: otevřený bod zůstává otevřený, jen se v pauze nehlasuje (cast_vote odmítne hlas).
    if (action === 'pause' || action === 'resume') {
      const from = action === 'pause' ? 'active' : 'paused';
      if (session.status !== from) return jsonError('invalid_status', 409);
      const update = action === 'pause' ? { status: 'paused', pause_reason: reason || null } : { status: 'active', pause_reason: null };
      const { data, error } = await supabase.from('voting_sessions').update(update).eq('id', id).eq('status', from).select('id').maybeSingle();
      if (error) throw error;
      if (!data) return jsonError('invalid_status', 409);
      await logAdminAction(ctx, {
        action: action === 'pause' ? 'voting_session.paused' : 'voting_session.resumed',
        targetType: 'voting_session',
        targetId: id,
        oldValue: { status: from },
        newValue: action === 'pause' ? { status: 'paused', pause_reason: reason || null } : { status: 'active' },
      });
      return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
    }

    if (session.status === 'paused') return jsonError('session_paused', 409);
    if (session.status !== 'active') return jsonError('session_not_active', 409);
    const questions = await loadQuestions(id);
    const open = questions.find((q) => q.status === 'open');

    const closeOpen = async () => {
      if (!open) return;
      const { error } = await supabase.from('voting_questions').update({ status: 'closed' }).eq('id', open.id).eq('status', 'open');
      if (error) throw error;
      await logAdminAction(ctx, { action: 'voting_question.closed', targetType: 'voting_question', targetId: open.id, details: { session_id: id } });
    };
    const openQuestion = async (qid: string) => {
      const { data, error } = await supabase.from('voting_questions').update({ status: 'open' }).eq('id', qid).eq('session_id', id).eq('status', 'pending').select('id').maybeSingle();
      if (error) {
        if (error.code === '23505') return false;
        throw error;
      }
      if (!data) return false;
      await logAdminAction(ctx, { action: 'voting_question.opened', targetType: 'voting_question', targetId: qid, details: { session_id: id } });
      return true;
    };

    if (action === 'close') {
      if (!open) return jsonError('invalid_status', 409);
      await closeOpen();
    } else if (action === 'open') {
      if (!question_id) return jsonError('invalid_input', 400);
      if (open) return jsonError('question_already_open', 409);
      if (!(await openQuestion(question_id))) return jsonError('invalid_status', 409);
    } else {
      const next = questions.find((q) => q.status === 'pending');
      await closeOpen();
      if (next && !(await openQuestion(next.id))) return jsonError('invalid_status', 409);
      if (!next && !open) return jsonError('no_pending', 409);
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/sessions/[id]/control');
  }
}
