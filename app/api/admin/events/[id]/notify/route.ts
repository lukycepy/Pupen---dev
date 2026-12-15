import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission } from '@/lib/auth';
import { readJson, uuidSchema } from '@/lib/admin-content-server';
import { inBatches } from '@/lib/cron';
import { mailMode } from '@/lib/mailer';
import { rateLimit } from '@/lib/rate-limit';
import { EVENT_NOTICE_AUDIENCES, EVENT_NOTICE_LIMITS } from '@/lib/registrations';
import { loadTicketEvent, sendEventNotice } from '@/lib/registrations-server';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z
  .object({
    kind: z.enum(['custom', 'changed', 'cancelled']),
    audience: z.enum(EVENT_NOTICE_AUDIENCES),
    subject_cs: z.string().trim().max(EVENT_NOTICE_LIMITS.subject),
    subject_en: z.string().trim().max(EVENT_NOTICE_LIMITS.subject),
    body_cs: z.string().trim().max(EVENT_NOTICE_LIMITS.body),
    body_en: z.string().trim().max(EVENT_NOTICE_LIMITS.body),
  })
  .strict()
  .refine((b) => b.kind !== 'custom' || (b.subject_cs.length > 0 && b.body_cs.length > 0));

/**
 * Hromadná zpráva účastníkům akce (EVT-029) a oznámení o přesunu / zrušení (EVT-049).
 * Každý účastník dostane samostatný e-mail (bez kopie ostatních adres), odesílá se po dávkách (10 / s).
 * Oprávnění events/edit, limit 5 rozesílek za hodinu na správce, audit bez textu zprávy a bez adres (jen počty).
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireModulePermission(req, 'events', 'edit');
    const { id } = await params;
    if (!uuidSchema.safeParse(id).success) return jsonError('not_found', 404);
    if (!rateLimit(`events-notify:${ctx.user.id}`, 5, 3600_000).ok) return jsonError('rate_limited', 429);
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid_input', 400);
    if (mailMode() === 'none') return jsonError('mail_not_configured', 503);
    const body = parsed.data;

    const event = await loadTicketEvent(id);
    if (!event || event.deleted_at) return jsonError('not_found', 404);

    const statuses = body.audience === 'confirmed' ? ['confirmed', 'pending_payment'] : body.audience === 'waitlist' ? ['waitlist'] : ['confirmed', 'pending_payment', 'waitlist'];
    const { data, error } = await getServerSupabase()
      .from('event_registrations')
      .select('full_name, email, lang, ticket_token, status')
      .eq('event_id', id)
      .in('status', statuses)
      .is('anonymized_at', null)
      .limit(5000);
    if (error) throw error;
    const regs = data ?? [];

    let sent = 0;
    await inBatches(regs, 10, 1000, async (r) => {
      if (await sendEventNotice(body.kind, r as Parameters<typeof sendEventNotice>[1], event, body)) sent += 1;
    });

    await logAdminAction(ctx, {
      action: 'event_registration.notice_sent',
      targetType: 'event',
      targetId: id,
      details: { kind: body.kind, audience: body.audience, recipients: regs.length, sent },
    });
    return NextResponse.json({ ok: true, recipients: regs.length, sent }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    return authErrorResponse(error, 'admin/events/[id]/notify');
  }
}
