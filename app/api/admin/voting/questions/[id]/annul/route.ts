import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { VOTING_LIMITS } from '@/lib/voting';
import { countParticipants, loadSession } from '@/lib/voting-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ reason: z.string().trim().min(1).max(VOTING_LIMITS.annulReason) }).strict();

/**
 * Zrušení (zneplatnění) hlasování o bodu: otevřený nebo uzavřený bod → `annulled` s důvodem. Odevzdané hlasy
 * zůstávají v DB (u tajného bodu bez vazby na člena), ale bod se nepočítá a v zápisu je označen jako neplatný.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);

    const supabase = getServerSupabase();
    const { data: row, error: loadError } = await supabase.from('voting_questions').select('id, session_id, title_cs, status, round_number').eq('id', id).maybeSingle();
    if (loadError) throw loadError;
    if (!row) return jsonError('not_found', 404);
    const session = await loadSession(row.session_id as string);
    if (!session || session.status === 'archived') return jsonError('invalid_status', 409);

    const { data, error } = await supabase
      .from('voting_questions')
      .update({ status: 'annulled', annulled_reason: parsed.data.reason, annulled_at: new Date().toISOString(), annulled_by: ctx.user.id })
      .eq('id', id)
      .in('status', ['open', 'closed'])
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('invalid_status', 409);

    const participants = (await countParticipants([id])).get(id) ?? 0;
    await logAdminAction(ctx, {
      action: 'voting_question.annulled',
      targetType: 'voting_question',
      targetId: id,
      oldValue: { status: row.status },
      newValue: { status: 'annulled', annulled_reason: parsed.data.reason },
      details: { session_id: row.session_id, title: row.title_cs, round_number: row.round_number, votes_cast: participants },
    });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/questions/[id]/annul');
  }
}
