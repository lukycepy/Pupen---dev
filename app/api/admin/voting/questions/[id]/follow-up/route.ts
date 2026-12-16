import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';
import { QUESTION_COLUMNS, computeResult, normalizeQuestion, questionQuorum } from '@/lib/voting';
import { loadSession, tallyQuestion } from '@/lib/voting-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ kind: z.enum(['task', 'event']), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null) }).strict();

/**
 * Ze schváleného bodu založí úkol nebo interní položku kalendáře (VOT-029). Kromě voting/edit je potřeba i
 * oprávnění k cílovému modulu; od každého druhu nejvýš jeden záznam na bod.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'voting', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { kind, date } = parsed.data;
    await requireModulePermission(req, kind === 'task' ? 'tasks' : 'calendar', 'edit');
    if (kind === 'event' && !date) return jsonError('invalid_input', 400);

    const supabase = getServerSupabase();
    const { data: row, error } = await supabase.from('voting_questions').select(QUESTION_COLUMNS).eq('id', id).maybeSingle();
    if (error) throw error;
    if (!row) return jsonError('not_found', 404);
    const question = normalizeQuestion(row as Record<string, unknown>);
    const session = await loadSession(question.session_id);
    if (!session) return jsonError('not_found', 404);
    const verdict = question.status === 'closed' ? computeResult(question, await tallyQuestion(id), questionQuorum(question, session.quorum_required)).verdict : null;
    if (verdict !== 'approved' && verdict !== 'decided') return jsonError('invalid_status', 409);
    const column = kind === 'task' ? 'follow_up_task_id' : 'follow_up_entry_id';
    if (question[column]) return jsonError('already_exists', 409);

    const insert =
      kind === 'task'
        ? supabase.from('tasks').insert({ title: question.title_cs.slice(0, 200), description: question.description_cs, due_date: date, position: Date.now(), created_by: ctx.user.id })
        : supabase.from('calendar_entries').insert({ title_cs: question.title_cs.slice(0, 200), title_en: question.title_en.slice(0, 200), description_cs: question.description_cs.slice(0, 4000), category: 'deadline', audience: 'internal', all_day: true, start_date: date, end_date: date });
    const { data: created, error: insertError } = await insert.select('id').single();
    if (insertError) throw insertError;
    const { error: linkError } = await supabase.from('voting_questions').update({ [column]: created.id }).eq('id', id);
    if (linkError) throw linkError;
    await logAdminAction(ctx, { action: 'voting_question.follow_up', targetType: 'voting_question', targetId: id, details: { kind, created_id: created.id } });
    return NextResponse.json({ ok: true, id: created.id }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/voting/questions/[id]/follow-up');
  }
}
