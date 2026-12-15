import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uniqueSlug, uuidSchema } from '@/lib/admin-content-server';
import type { AdminEvent } from '@/lib/content';
import { getServerSupabase } from '@/lib/supabase-server';
import { EVENT_ADMIN_COLUMNS, newPrivateToken } from '../../schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DAY_MS = 24 * 60 * 60 * 1000;
const Body = z
  .object({
    /** Počet kopií: 1 = šablona (EVT-020), víc = opakovaná akce po interval_days (EVT-021). */
    count: z.number().int().min(1).max(12).default(1),
    /** 0 = stejné datum (šablona k úpravě), jinak posun každé další kopie. */
    interval_days: z.number().int().min(0).max(365).default(0),
    copy_checklist: z.boolean().default(true),
  })
  .strict();

/** Duplikace akce jedním klikem. Kopie jsou vždy koncepty, bez poznámek po akci a se směnami bez jmen. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    const parsed = Body.safeParse((await readJson(req)) ?? {});
    if (!parsed.success) return jsonError('invalid_input', 400);
    const { count, interval_days, copy_checklist } = parsed.data;
    if (count > 1 && interval_days === 0) return jsonError('invalid_input', 400);

    const supabase = getServerSupabase();
    const { data: source, error } = await supabase.from('events').select(EVENT_ADMIN_COLUMNS).eq('id', id).maybeSingle();
    if (error) throw error;
    if (!source) return jsonError('not_found', 404);
    const event = source as AdminEvent;

    const { data: checklist, error: checklistError } = copy_checklist
      ? await supabase.from('event_checklist_items').select('phase, title, assignee, position').eq('event_id', id)
      : { data: [], error: null };
    if (checklistError) throw checklistError;

    const seriesId = count > 1 ? event.series_id ?? randomUUID() : null;
    if (seriesId && !event.series_id) {
      const { error: seriesError } = await supabase.from('events').update({ series_id: seriesId }).eq('id', id);
      if (seriesError) throw seriesError;
    }

    const created: { id: string; slug: string }[] = [];
    for (let i = 1; i <= count; i += 1) {
      const shift = interval_days * i * DAY_MS;
      const startsAt = new Date(Date.parse(event.starts_at) + shift).toISOString();
      const endsAt = event.ends_at ? new Date(Date.parse(event.ends_at) + shift).toISOString() : null;
      const slugBase = interval_days ? `${event.slug}-${startsAt.slice(0, 10)}` : `${event.slug}-kopie`;
      const slug = await uniqueSlug('events', slugBase);
      const { data: row, error: insertError } = await supabase
        .from('events')
        .insert({
          slug,
          title_cs: event.title_cs,
          title_en: event.title_en,
          description_cs: event.description_cs,
          description_en: event.description_en,
          event_type: event.event_type,
          location_name: event.location_name,
          location_address: event.location_address,
          location_instructions_cs: event.location_instructions_cs,
          location_instructions_en: event.location_instructions_en,
          map_links: event.map_links,
          starts_at: startsAt,
          ends_at: endsAt,
          capacity: event.capacity,
          cover_image_url: event.cover_image_url,
          status: 'draft',
          visibility: event.visibility,
          private_token: event.visibility === 'private_link' ? newPrivateToken() : null,
          is_featured: false,
          co_organizers: event.co_organizers,
          // Nastavení registrací se kopíruje, ale registrace zůstanou vypnuté a bez termínů (CUST-001).
          registration_enabled: false,
          registration_opens_at: null,
          registration_closes_at: null,
          price_czk: event.price_czk,
          price_member_czk: event.price_member_czk,
          payment_iban: event.payment_iban,
          payment_vs_prefix: event.payment_vs_prefix,
          waitlist_enabled: event.waitlist_enabled,
          custom_fields: event.custom_fields,
          registration_retention_days: event.registration_retention_days,
          registration_rules: event.registration_rules,
          online_url: event.online_url,
          outdoor: event.outdoor,
          feedback_enabled: event.feedback_enabled,
          series_id: seriesId,
          created_by: ctx.user.id,
        })
        .select('id, slug')
        .single();
      if (insertError) throw insertError;
      created.push(row);
      if (checklist?.length) {
        const { error: copyError } = await supabase
          .from('event_checklist_items')
          .insert(checklist.map((item) => ({ ...item, event_id: row.id, is_done: false })));
        if (copyError) throw copyError;
      }
    }

    await logAdminAction(ctx, {
      action: 'event.duplicated',
      targetType: 'event',
      targetId: id,
      newValue: { copies: created.map((c) => c.slug), interval_days },
    });
    const { data: items, error: listError } = await supabase.from('events').select(EVENT_ADMIN_COLUMNS).in('id', created.map((c) => c.id));
    if (listError) throw listError;
    return NextResponse.json({ items: items ?? [] }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/duplicate');
  }
}
