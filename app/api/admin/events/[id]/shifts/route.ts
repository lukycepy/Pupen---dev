import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

const iso = z.string().datetime({ offset: true }).nullable();
const ShiftFields = z.object({
  role: z.string().trim().min(1).max(80),
  person_name: z.string().trim().max(120).default(''),
  starts_at: iso.default(null),
  ends_at: iso.default(null),
  note: z.string().trim().max(500).default(''),
});
const validRange = (s: { starts_at?: string | null; ends_at?: string | null }) => !s.starts_at || !s.ends_at || Date.parse(s.ends_at) >= Date.parse(s.starts_at);
const PostBody = ShiftFields.strict().refine(validRange);
const PatchBody = ShiftFields.partial().extend({ shift_id: uuidSchema }).strict().refine(validRange);
const DeleteBody = z.object({ shift_id: uuidSchema }).strict();

async function eventExists(id: string) {
  const { data, error } = await getServerSupabase().from('events').select('id').eq('id', id).maybeSingle();
  if (error) throw error;
  return !!data;
}

/** Směny organizátorů akce (EVT-024): kdo je na vstupu, baru, foto, úklidu. */
export async function POST(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success || !(await eventExists(id))) return jsonError('not_found', 404);
    const parsed = PostBody.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { data, error } = await getServerSupabase().from('event_organizer_shifts').insert({ ...parsed.data, event_id: id }).select('*').single();
    if (error) throw error;
    await logAdminAction(ctx, { action: 'event.shift_added', targetType: 'event', targetId: id, newValue: parsed.data });
    return NextResponse.json({ item: data }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/shifts');
  }
}

export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = PatchBody.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { shift_id, ...fields } = parsed.data;
    const supabase = getServerSupabase();
    const { data: current, error: loadError } = await supabase.from('event_organizer_shifts').select('*').eq('id', shift_id).eq('event_id', id).maybeSingle();
    if (loadError) throw loadError;
    if (!current) return jsonError('not_found', 404);
    const merged = { ...current, ...fields };
    if (!validRange(merged)) return jsonError('invalid_input', 400);
    const { data, error } = await supabase.from('event_organizer_shifts').update(fields).eq('id', shift_id).select('*').single();
    if (error) throw error;
    await logAdminAction(ctx, { action: 'event.shift_updated', targetType: 'event', targetId: id, newValue: { shift_id, ...fields } });
    return NextResponse.json({ item: data }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/shifts');
  }
}

export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = DeleteBody.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { data, error } = await getServerSupabase().from('event_organizer_shifts').delete().eq('id', parsed.data.shift_id).eq('event_id', id).select('role').maybeSingle();
    if (error) throw error;
    if (!data) return jsonError('not_found', 404);
    await logAdminAction(ctx, { action: 'event.shift_removed', targetType: 'event', targetId: id, oldValue: { shift_id: parsed.data.shift_id, role: data.role } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/shifts');
  }
}
