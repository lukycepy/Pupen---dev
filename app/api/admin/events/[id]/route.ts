import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { diffFields, readJson, uniqueSlug, uuidSchema } from '@/lib/admin-content-server';
import { eventQuality, type AdminEvent } from '@/lib/content';
import { getServerSupabase } from '@/lib/supabase-server';
import { EVENT_ADMIN_COLUMNS, eventFieldsErrorCode, eventFieldsSchema, newPrivateToken } from '../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

const Body = z
  .object({
    action: z.enum(['save', 'trash', 'restore', 'regenerate_token']).default('save'),
    fields: eventFieldsSchema.optional(),
    force: z.boolean().optional(),
  })
  .strict();

async function load(id: string): Promise<AdminEvent | null> {
  const { data, error } = await getServerSupabase().from('events').select(EVENT_ADMIN_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return (data as AdminEvent | null) ?? null;
}

/** Detail akce včetně interního checklistu (EVT-025) a směn organizátorů (EVT-024). */
export async function GET(req: Request, { params }: Params) {
  try {
    await requireModulePermission(req, 'events', 'view');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const supabase = getServerSupabase();
    const [item, checklist, shifts] = await Promise.all([
      load(id),
      supabase.from('event_checklist_items').select('*').eq('event_id', id).order('phase').order('position').order('created_at'),
      supabase.from('event_organizer_shifts').select('*').eq('event_id', id).order('starts_at', { ascending: true, nullsFirst: false }).order('created_at'),
    ]);
    if (checklist.error) throw checklist.error;
    if (shifts.error) throw shifts.error;
    if (!item) return jsonError('not_found', 404);
    return NextResponse.json({ item, checklist: checklist.data ?? [], shifts: shifts.data ?? [] }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]');
  }
}

/**
 * Úprava akce. Zveřejnění (stav jiný než koncept) hlídá kontrolu kvality (ADM-051), `force` ji přeskočí.
 * Viditelnost „tajný odkaz“ automaticky vytvoří token, regenerate_token ho vymění (starý odkaz přestane platit).
 */
export async function PATCH(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError(eventFieldsErrorCode(parsed.error), 400);
    const { action, fields, force } = parsed.data;

    const current = await load(id);
    if (!current) return jsonError('not_found', 404);
    if (current.deleted_at && action !== 'restore') return jsonError('in_trash', 409);

    const update: Record<string, unknown> = {};
    if (action === 'save' && fields) {
      Object.assign(update, fields);
      update.slug = fields.slug && fields.slug !== current.slug ? await uniqueSlug('events', fields.slug, id) : current.slug;
      const next = { ...current, ...fields };
      if (current.status === 'draft' && fields.status !== 'draft' && eventQuality(next).length && !force) return jsonError('quality_issues', 422);
      if (fields.visibility === 'private_link' && !current.private_token) update.private_token = newPrivateToken();
    }
    if (action === 'trash') update.deleted_at = new Date().toISOString();
    if (action === 'restore') update.deleted_at = null;
    if (action === 'regenerate_token') {
      if (current.visibility !== 'private_link') return jsonError('invalid_status', 409);
      update.private_token = newPrivateToken();
    }

    const { data, error } = await getServerSupabase().from('events').update(update).eq('id', id).select(EVENT_ADMIN_COLUMNS).single();
    if (error) throw error;

    const { oldValue, newValue } = diffFields(current as unknown as Record<string, unknown>, update);
    const actionName = { save: 'event.updated', trash: 'event.trashed', restore: 'event.restored', regenerate_token: 'event.token_regenerated' }[action];
    await logAdminAction(ctx, { action: actionName, targetType: 'event', targetId: id, oldValue, newValue, details: force ? { forced: true } : undefined });
    return NextResponse.json({ item: data }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]');
  }
}

/** Trvalé smazání jen z koše (checklist a směny se smažou kaskádou). */
export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const current = await load(id);
    if (!current) return jsonError('not_found', 404);
    if (!current.deleted_at) return jsonError('not_in_trash', 409);
    const { error } = await getServerSupabase().from('events').delete().eq('id', id);
    if (error) throw error;
    await logAdminAction(ctx, { action: 'event.deleted', targetType: 'event', targetId: id, oldValue: { slug: current.slug, title_cs: current.title_cs } });
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]');
  }
}
