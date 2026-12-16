import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { loadBlocksWithCounts } from '@/lib/event-program-server';
import { effectiveAccess } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

const Body = z
  .object({
    id: uuidSchema.optional(),
    starts_at: z.string().datetime({ offset: true }),
    ends_at: z.string().datetime({ offset: true }),
    title_cs: z.string().trim().min(1).max(200),
    title_en: z.string().trim().max(200),
    location: z.string().trim().max(200),
    signup: z.boolean(),
    capacity: z.number().int().min(1).max(100000).nullable(),
  })
  .strict()
  .refine((b) => Date.parse(b.ends_at) > Date.parse(b.starts_at));

export async function GET(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'view');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    return NextResponse.json({ items: await loadBlocksWithCounts(id), canEdit: effectiveAccess(ctx.profile, 'events') === 'edit' }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/blocks');
  }
}

export async function POST(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { id: blockId, ...fields } = parsed.data;
    const supabase = getServerSupabase();
    const { error } = blockId
      ? await supabase.from('event_blocks').update(fields).eq('id', blockId).eq('event_id', id)
      : await supabase.from('event_blocks').insert({ ...fields, event_id: id });
    if (error) {
      if (error.code === '23503') return jsonError('not_found', 404);
      throw error;
    }
    await logAdminAction(ctx, { action: 'event.program_updated', targetType: 'event', targetId: id, details: { block_id: blockId ?? null, title: fields.title_cs } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/blocks');
  }
}

export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    const blockId = new URL(req.url).searchParams.get('block') || '';
    if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(blockId).success) return jsonError('not_found', 404);
    const { error } = await getServerSupabase().from('event_blocks').delete().eq('id', blockId).eq('event_id', id);
    if (error) throw error;
    await logAdminAction(ctx, { action: 'event.program_updated', targetType: 'event', targetId: id, details: { deleted_block: blockId } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/blocks');
  }
}
