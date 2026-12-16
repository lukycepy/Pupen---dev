import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { loadEventExtrasAdmin } from '@/lib/event-extras-server';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

const Body = z
  .object({
    recap_cs: z.string().trim().max(2000),
    recap_en: z.string().trim().max(2000),
    attendees: z.number().int().min(0).max(100000).nullable(),
    questions_enabled: z.boolean(),
    guest_name: z.string().trim().max(160),
    certificate_enabled: z.boolean(),
    transfer_enabled: z.boolean(),
  })
  .strict();

/** Doplňky akce, dotazy pro hosta a počet odbavených (events/view). */
export async function GET(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'view');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const supabase = getServerSupabase();
    const [extras, questions, checked] = await Promise.all([
      loadEventExtrasAdmin(id),
      supabase.from('event_questions').select('id, question, author_name, created_at').eq('event_id', id).order('created_at').limit(500),
      supabase.from('event_registrations').select('id', { count: 'exact', head: true }).eq('event_id', id).not('checked_in_at', 'is', null),
    ]);
    if (questions.error) throw questions.error;
    return NextResponse.json(
      { extras, questions: questions.data ?? [], checkedIn: checked.count ?? 0, canEdit: effectiveAccess(ctx.profile, 'events') === 'edit' },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/extras');
  }
}

export async function PUT(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { error } = await getServerSupabase().from('event_extras').upsert({ event_id: id, ...parsed.data, updated_at: new Date().toISOString() }, { onConflict: 'event_id' });
    if (error) {
      if (error.code === '23503') return jsonError('not_found', 404);
      throw error;
    }
    await logAdminAction(ctx, { action: 'event.extras_updated', targetType: 'event', targetId: id, details: { questions: parsed.data.questions_enabled, certificate: parsed.data.certificate_enabled, transfer: parsed.data.transfer_enabled } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/extras');
  }
}

/** Smazání nevhodného dotazu (?question=<uuid>). */
export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    const questionId = new URL(req.url).searchParams.get('question') || '';
    if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(questionId).success) return jsonError('not_found', 404);
    const { error } = await getServerSupabase().from('event_questions').delete().eq('id', questionId).eq('event_id', id);
    if (error) throw error;
    await logAdminAction(ctx, { action: 'event.question_deleted', targetType: 'event', targetId: id, details: { question_id: questionId } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/extras');
  }
}
