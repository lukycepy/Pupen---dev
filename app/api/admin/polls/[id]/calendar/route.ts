import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { uuidSchema } from '@/lib/admin-content-server';
import { hasModulePermission } from '@/lib/rbac';
import { isPollFinished, pollWinner } from '@/lib/polls';
import { loadPollAdmin } from '@/lib/polls-admin-server';
import { pollTally } from '@/lib/polls-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/**
 * CAL-023: vítězný termín uzavřené termínové ankety → interní položka kalendáře (kategorie schůzka).
 * Vyžaduje polls/edit i calendar/edit. Při shodě hlasů nic nezakládá (rozhodne správce ručně).
 */
export async function POST(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'polls', 'edit');
    if (!hasModulePermission(ctx.profile, 'calendar', 'edit')) return jsonError('forbidden', 403);
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const poll = await loadPollAdmin(id);
    if (!poll) return jsonError('not_found', 404);
    if (poll.kind !== 'date' || !isPollFinished(poll)) return jsonError('invalid_input', 400);
    if (poll.calendar_entry_id) return jsonError('duplicate', 409);
    const winner = pollWinner(poll.options, await pollTally(id));
    if (!winner?.starts_at) return jsonError('poll_no_winner', 409);

    const supabase = getServerSupabase();
    const { data, error } = await supabase
      .from('calendar_entries')
      .insert({
        title_cs: poll.title_cs.slice(0, 200),
        title_en: poll.title_en.slice(0, 200),
        description_cs: poll.description_cs.slice(0, 4000),
        description_en: poll.description_en.slice(0, 4000),
        category: 'meeting',
        scope: 'pupen',
        audience: 'internal',
        all_day: false,
        starts_at: winner.starts_at,
        ends_at: winner.ends_at,
        dedupe_key: `poll:${poll.id}`,
        created_by: ctx.user.id,
      })
      .select('id')
      .single();
    if (error) {
      if ((error as { code?: string }).code === '23505') return jsonError('duplicate', 409);
      throw error;
    }
    const { error: linkError } = await supabase.from('polls').update({ calendar_entry_id: data.id }).eq('id', id);
    if (linkError) throw linkError;
    await logAdminAction(ctx, { action: 'poll.calendar_created', targetType: 'poll', targetId: id, newValue: { calendar_entry_id: data.id, starts_at: winner.starts_at } });
    return NextResponse.json({ calendar_entry_id: data.id }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/polls/[id]/calendar');
  }
}
