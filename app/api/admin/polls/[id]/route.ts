import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { diffFields, readJson, uuidSchema } from '@/lib/admin-content-server';
import { isUniqueViolation, loadPollAdmin, pollHasVotes, saveOptions } from '@/lib/polls-admin-server';
import { pollTally } from '@/lib/polls-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { pollColumns, pollSchema } from '../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Detail ankety s průběžnými výsledky (správce je vidí vždy). */
export async function GET(req: Request, { params }: Params) {
  try {
    await requireModulePermission(req, 'polls', 'view');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const poll = await loadPollAdmin(id);
    if (!poll) return jsonError('not_found', 404);
    return NextResponse.json({ poll, tally: await pollTally(id) }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/polls/[id]');
  }
}

export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'polls', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = pollSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const current = await loadPollAdmin(id);
    if (!current) return jsonError('not_found', 404);
    const locked = await pollHasVotes(id);
    // Po prvním hlasu se nemění pravidla hlasování (jinak by výsledky nebyly srovnatelné).
    if (locked && (current.kind !== parsed.data.kind || current.multiple !== parsed.data.multiple || current.vote_mode !== parsed.data.vote_mode || current.max_choices !== pollColumns(parsed.data).max_choices)) {
      return jsonError('locked', 409);
    }
    const columns = pollColumns(parsed.data);
    const { error } = await getServerSupabase().from('polls').update(columns).eq('id', id);
    if (error) {
      if (isUniqueViolation(error)) return jsonError('slug_taken', 409);
      throw error;
    }
    if ((await saveOptions(id, parsed.data.options, locked)) === 'locked') return jsonError('locked', 409);
    const { options: _o, ...before } = current;
    void _o;
    const { oldValue, newValue } = diffFields(before as Record<string, unknown>, columns);
    await logAdminAction(ctx, { action: 'poll.updated', targetType: 'poll', targetId: id, oldValue, newValue });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/polls/[id]');
  }
}

export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'polls', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const { data, error } = await getServerSupabase().from('polls').delete().eq('id', id).select('slug, status').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    await logAdminAction(ctx, { action: 'poll.deleted', targetType: 'poll', targetId: id, oldValue: data });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/polls/[id]');
  }
}
